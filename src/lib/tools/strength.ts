import { z } from "zod";
import { and, asc, desc, eq, gte, ilike, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, isoDateTime, sourceInput, uuid, ToolError, type ToolContext } from "./registry";
import { addDays, localDate, parseWhen, startOfLocalDay, startOfWeek } from "@/lib/time";
import { refreshGarmin } from "@/lib/garmin-refresh";
import {
  compactExercise,
  createExercise as createLibraryExercise,
  exerciseUsage,
  exercisesByIds,
  exercisesBySlugs,
  findExercise,
  findExerciseByName,
  searchLibrary,
  setHidden,
  thumbOf,
  type Exercise,
} from "@/lib/strength/exercises";
import { bestSetOf, epley1RM, incrementFor, suggestNext, volumeOf } from "@/lib/strength/progression";
import { recentSessions } from "@/lib/strength/history";
import { muscleVolume } from "@/lib/strength/muscles";
import { estimateMinutes, generateWorkout, isTimed, type TemplateItem } from "@/lib/strength/generate";
import { normalizeSupersets } from "@/lib/strength/superset";
import { rankAlternatives, patternsOf, equipmentKey } from "@/lib/strength/alternatives";
import {
  GENERAL_WARMUP_DRILLS,
  buildGeneralWarmup,
  rampKind,
  rampSets,
  warmupFocusForGenerator,
  warmupFocusOf,
  type GeneralWarmup,
  type WarmupFocus,
  type WarmupSet,
} from "@/lib/strength/warmup";

const sourceFor = (src: z.infer<typeof sourceInput>, ctx: ToolContext) =>
  src ?? (ctx.channel === "app" ? "manual" : "agent");

const exerciseRef = z
  .string()
  .min(1)
  .describe("Exercise uuid, slug (e.g. barbell-squat) or name. Use search_exercises to find one.");

async function requireExercise(ref: string, minScore = 70) {
  const ex = await findExercise(ref, minScore);
  if (!ex) throw new ToolError(`Exercise not found: ${ref}. Use search_exercises, or create_exercise to add it.`, 404);
  return ex;
}

// ---------- Exercise library ----------

export const searchExercises = defineTool({
  name: "search_exercises",
  description:
    "Search the exercise library (about 900 exercises, curated ones have a 'purpose' explaining why they matter). Text query matches name, common names and gym shorthand ('pec deck', 'rdl', 'lat pulldown', 'db row'), muscles, equipment and tags, and tolerates typos; filters narrow further. Tags include longevity, climbing, grip, posture, hinge, squat, lunge, push, pull, carry, core, calves, mobility, shoulder-health, running. Hidden exercises (hide_exercise) are left out unless includeHidden or hiddenOnly. Returns compact rows; use get_exercise for full instructions. With no input it lists the curated staples.",
  readOnly: true,
  input: z.object({
    query: z.string().optional().describe("Free text, e.g. 'pull up', 'hamstring', 'grip', 'pec deck'"),
    muscle: z
      .string()
      .optional()
      .describe("Primary or secondary muscle, e.g. lats, quadriceps, hamstrings, glutes, forearms, abdominals"),
    equipment: z.string().optional().describe("e.g. barbell, dumbbell, kettlebells, cable, machine, bands, body only, pull-up bar"),
    tag: z.string().optional().describe("e.g. longevity, climbing, grip, posture, hinge, squat, push, pull, carry, core"),
    curatedOnly: z.boolean().optional().describe("Only exercises with trkr guidance (purpose and cues)"),
    includeHidden: z.boolean().optional().describe("Also return exercises the user hid"),
    hiddenOnly: z.boolean().optional().describe("Only the exercises the user hid, e.g. to show them again"),
    limit: z.number().int().min(1).max(100).default(20),
  }),
  async run(i) {
    return (await searchLibrary(i)).map(compactExercise);
  },
});

export const hideExercise = defineTool({
  name: "hide_exercise",
  description:
    "Hide a library exercise the user never wants suggested (hidden: true), or show it again (hidden: false). Hidden exercises drop out of search, alternatives and generate_workout, but logged sets, history and templates that use them are kept. Prefer this over delete_exercise.",
  input: z.object({ exercise: exerciseRef, hidden: z.boolean().default(true) }),
  async run({ exercise, hidden }) {
    const ex = await requireExercise(exercise);
    const row = await setHidden(ex.id, hidden);
    return compactExercise(row);
  },
});

export const deleteExercise = defineTool({
  name: "delete_exercise",
  description:
    "Permanently delete a custom exercise the user created, only when it has no logged sets and no template uses it. Library (dataset) exercises and exercises with history cannot be deleted: use hide_exercise instead, which never loses history.",
  input: z.object({ exercise: exerciseRef }),
  async run({ exercise }) {
    const ex = await requireExercise(exercise);
    if (!ex.isCustom) throw new ToolError(`${ex.name} is part of the library, so it can only be hidden (hide_exercise).`, 409);
    const use = await exerciseUsage(ex.id);
    if (use.sets > 0) throw new ToolError(`${ex.name} has ${use.sets} logged sets, so it can only be hidden. History is never deleted.`, 409);
    if (use.templates.length)
      throw new ToolError(`${ex.name} is in ${use.templates.map((t) => t.name).join(", ")}. Remove it there first, or hide it.`, 409);
    await db.delete(schema.exercises).where(eq(schema.exercises.id, ex.id));
    return { deleted: true, id: ex.id, name: ex.name };
  },
});

export const getExercise = defineTool({
  name: "get_exercise",
  description:
    "Get one exercise in full: instructions, purpose (why it matters), form cues, setup, feel (how to tell it is working), tags, images, plus your last session with it. Accepts a uuid, slug or name.",
  readOnly: true,
  input: z.object({ exercise: exerciseRef }),
  async run({ exercise }) {
    const ex = await requireExercise(exercise);
    const [last] = await recentSessions(ex.id, 1);
    return { ...ex, lastSession: last ?? null };
  },
});

export const createExercise = defineTool({
  name: "create_exercise",
  description:
    "Add a custom exercise to the library. If an exercise with the same name already exists it is returned instead (created=false). Check search_exercises first.",
  input: z.object({
    name: z.string().min(2),
    equipment: z.string().optional().describe("barbell, dumbbell, kettlebells, cable, machine, bands, body only, pull-up bar..."),
    primaryMuscles: z.array(z.string()).default([]),
    secondaryMuscles: z.array(z.string()).default([]),
    mechanic: z.enum(["compound", "isolation"]).optional(),
    force: z.enum(["push", "pull", "static"]).optional(),
    category: z.string().optional().describe("strength, stretching, plyometrics, cardio..."),
    purpose: z.string().optional().describe("One or two plain sentences: what it is for and why it matters"),
    cues: z.array(z.string()).default([]),
    setup: z.array(z.string()).default([]).describe("Machine or station setup: seat height, pads, handles, start position"),
    feel: z.string().optional().describe("How to tell it is working: where you should feel it, and the usual sign it is going wrong"),
    tags: z.array(z.string()).default([]),
    instructions: z.array(z.string()).default([]),
  }),
  async run(i) {
    const { exercise, created } = await createLibraryExercise({
      ...i,
      category: i.category ?? "strength",
    });
    return { created, exercise };
  },
});

// ---------- Templates ----------

const templateItem = z.object({
  exerciseId: z.string().min(1).describe("Exercise uuid or slug"),
  sets: z.number().int().min(1).max(20),
  reps: z.number().int().min(1).max(200).describe("Target reps (lower end if repsMax is set). Use 1 for timed holds and carries."),
  repsMax: z.number().int().min(1).max(200).optional().describe("Top of the rep range, for double progression"),
  weightKg: z.number().nonnegative().optional().describe("Starting load in kg"),
  restS: z.number().int().nonnegative().optional().describe("Rest between sets in seconds (for a superset: the rest after the last exercise of each round)"),
  notes: z.string().optional(),
  superset: z
    .string()
    .max(8)
    .optional()
    .describe("Superset group id, e.g. 'A'. Give consecutive items the same id to do them back to back with rest only after the last one of each round."),
});

/** Turn item refs (uuid or slug) into stored items with uuids. */
async function normalizeItems(items: z.infer<typeof templateItem>[]) {
  const out: TemplateItem[] = [];
  for (const it of items) {
    const ex = await requireExercise(it.exerciseId, 90);
    out.push({ ...it, exerciseId: ex.id });
  }
  return normalizeSupersets(out);
}

/** The general warm-up for a focus (easy cardio, plus any drills resolved from the library). */
async function generalWarmupFor(focus: WarmupFocus): Promise<GeneralWarmup> {
  const bySlug = await exercisesBySlugs(GENERAL_WARMUP_DRILLS[focus].map((d) => d.slug));
  return buildGeneralWarmup(focus, bySlug);
}

async function resolveTemplateItems(items: TemplateItem[]) {
  const byId = await exercisesByIds(items.map((i) => i.exerciseId));
  return items.map((it) => {
    const e = byId.get(it.exerciseId);
    return {
      ...it,
      name: e?.name ?? "(deleted exercise)",
      slug: e?.slug ?? null,
      equipment: e?.equipment ?? null,
      primaryMuscles: e?.primaryMuscles ?? [],
      secondaryMuscles: e?.secondaryMuscles ?? [],
      purpose: e?.purpose ?? null,
      cues: e?.cues ?? [],
      setup: e?.setup ?? [],
      feel: e?.feel ?? null,
      image: e ? thumbOf(e) : null,
      images: e?.images ?? [],
      imageUrl: e?.imageUrl ?? null,
      videoUrl: e?.videoUrl ?? null,
      mediaCredit: e?.mediaCredit ?? null,
      timed: e ? isTimed(e) : false,
    };
  });
}

export const listWorkoutTemplates = defineTool({
  name: "list_workout_templates",
  description: "List saved workout templates (newest first) with exercise names. Archived ones are hidden unless includeArchived is set.",
  readOnly: true,
  input: z.object({ includeArchived: z.boolean().optional() }),
  async run({ includeArchived }) {
    const rows = await db
      .select()
      .from(schema.workoutTemplates)
      .where(includeArchived ? undefined : eq(schema.workoutTemplates.archived, false))
      .orderBy(desc(schema.workoutTemplates.updatedAt));
    const items = rows.flatMap((r) => r.items as TemplateItem[]);
    const byId = await exercisesByIds(items.map((i) => i.exerciseId));
    return rows.map((r) => {
      const its = r.items as TemplateItem[];
      return {
        id: r.id,
        name: r.name,
        goal: r.goal,
        description: r.description,
        estMinutes: r.estMinutes,
        archived: r.archived,
        itemCount: its.length,
        exercises: its.map((i) => byId.get(i.exerciseId)?.name ?? "(deleted exercise)"),
        updatedAt: r.updatedAt,
      };
    });
  },
});

export const getWorkoutTemplate = defineTool({
  name: "get_workout_template",
  description:
    "Get one workout template with its items resolved to exercise names, purpose, cues and images, plus the general warm-up (5 min of easy cardio).",
  readOnly: true,
  input: z.object({ id: uuid }),
  async run({ id }) {
    const t = await db.query.workoutTemplates.findFirst({ where: eq(schema.workoutTemplates.id, id) });
    if (!t) throw new ToolError("Template not found", 404);
    const items = await resolveTemplateItems(t.items as TemplateItem[]);
    const byId = await exercisesByIds((t.items as TemplateItem[]).map((i) => i.exerciseId));
    const focus = warmupFocusOf((t.items as TemplateItem[]).flatMap((i) => byId.get(i.exerciseId) ?? []));
    return { ...t, items, warmup: await generalWarmupFor(focus) };
  },
});

export const saveWorkoutTemplate = defineTool({
  name: "save_workout_template",
  description:
    "Create or update a workout template. Pass id to update (omitted fields are kept; items, if given, replace the old list). Items are [{exerciseId (uuid or slug), sets, reps, repsMax?, weightKg?, restS?, notes?, superset?}]. For a superset (e.g. chest press + seated row back to back), put the items next to each other with the same superset id, such as 'A'. estMinutes is computed if omitted. The output of generate_workout can be passed straight in as the 'template'.",
  input: z.object({
    id: uuid.optional().describe("Existing template id to update; omit to create"),
    name: z.string().min(1).optional().describe("Required when creating"),
    goal: z.string().optional().describe("strength, hypertrophy, longevity, climbing_support..."),
    description: z.string().optional(),
    estMinutes: z.number().int().positive().optional(),
    items: z.array(templateItem).optional(),
    source: sourceInput,
  }),
  async run(i, ctx) {
    const items = i.items ? await normalizeItems(i.items) : undefined;
    const estimate = async (its: TemplateItem[]) =>
      estimateMinutes(its, await exercisesByIds(its.map((x) => x.exerciseId)));

    if (!i.id) {
      if (!i.name) throw new ToolError("name is required when creating a template", 422);
      const [row] = await db
        .insert(schema.workoutTemplates)
        .values({
          name: i.name,
          goal: i.goal,
          description: i.description,
          estMinutes: i.estMinutes ?? (items?.length ? await estimate(items) : null),
          items: items ?? [],
          source: sourceFor(i.source, ctx),
        })
        .returning();
      return { ...row, items: await resolveTemplateItems(items ?? []) };
    }

    const patch: Partial<typeof schema.workoutTemplates.$inferInsert> = { updatedAt: new Date() };
    if (i.name !== undefined) patch.name = i.name;
    if (i.goal !== undefined) patch.goal = i.goal;
    if (i.description !== undefined) patch.description = i.description;
    if (items) {
      patch.items = items;
      patch.estMinutes = i.estMinutes ?? (await estimate(items));
    } else if (i.estMinutes !== undefined) patch.estMinutes = i.estMinutes;
    const [row] = await db
      .update(schema.workoutTemplates)
      .set(patch)
      .where(eq(schema.workoutTemplates.id, i.id))
      .returning();
    if (!row) throw new ToolError("Template not found", 404);
    return { ...row, items: await resolveTemplateItems(row.items as TemplateItem[]) };
  },
});

export const deleteWorkoutTemplate = defineTool({
  name: "delete_workout_template",
  description: "Archive a workout template. It is hidden from list_workout_templates but past workouts keep their link.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const [row] = await db
      .update(schema.workoutTemplates)
      .set({ archived: true, updatedAt: new Date() })
      .where(eq(schema.workoutTemplates.id, id))
      .returning({ id: schema.workoutTemplates.id });
    if (!row) throw new ToolError("Template not found", 404);
    return { archived: id };
  },
});

// ---------- Live workout ----------

const setFields = {
  reps: z.number().int().min(0).max(1000).optional(),
  weightKg: z.number().nonnegative().optional().describe("Load in kg. Omit for bodyweight."),
  durationS: z.number().int().positive().optional().describe("Seconds, for holds, hangs and carries"),
  distanceM: z.number().nonnegative().optional().describe("Metres, for carries"),
  rpe: z.number().min(1).max(10).optional().describe("Effort 1-10 (10 = no reps left)"),
  isWarmup: z.boolean().optional().describe("Warm-up sets are excluded from volume and best-set maths"),
  notes: z.string().optional(),
};

const setRow = (s: typeof schema.sets.$inferSelect) => ({
  id: s.id,
  exerciseId: s.exerciseId,
  setIndex: s.setIndex,
  reps: s.reps,
  weightKg: s.weightKg,
  durationS: s.durationS,
  distanceM: s.distanceM,
  rpe: s.rpe,
  isWarmup: s.isWarmup,
  completed: s.completed,
  notes: s.notes,
});

/** Last-time values and a double-progression target for one exercise. */
async function lastTime(ex: Exercise, range?: { repsMin?: number; repsMax?: number }) {
  const [last] = await recentSessions(ex.id, 1);
  if (!last) return { last: null, suggested: null };
  return {
    last: { date: last.date, sets: last.sets, bestSet: last.bestSet },
    suggested: suggestNext(last.sets, { ...range, incrementKg: incrementFor(ex.primaryMuscles, ex.mechanic) }),
  };
}

export const startWorkout = defineTool({
  name: "start_workout",
  description:
    "Start a live strength session (creates an in_progress strength activity). Optionally pass templateId to preload its exercises. Returns the activity, plus 'items': each exercise with its target (from the template, or the session's own list after swap_session_exercise), last-time sets and a suggested next load (double progression), purpose, cues, images, optional video, and 'warmups' ([{weightKg, reps}] ramp-up sets for the first two compound barbell or heavy dumbbell lifts: empty bar x 10 then about 50, 70 and 85% of the working weight; log them with isWarmup true). Also 'warmup': 5 minutes of easy cardio before the first set. If a strength session is already in progress (started in the last 12 h) it is resumed with its logged sets instead, unless forceNew is true. Then call log_set per set and finish_workout when done.",
  input: z.object({
    templateId: uuid.optional(),
    title: z.string().optional(),
    startedAt: isoDateTime.optional(),
    forceNew: z.boolean().optional().describe("Start a new session even if one is already in progress"),
    source: sourceInput,
  }),
  async run(i, ctx) {
    const template = i.templateId
      ? await db.query.workoutTemplates.findFirst({ where: eq(schema.workoutTemplates.id, i.templateId) })
      : null;
    if (i.templateId && !template) throw new ToolError("Template not found", 404);

    let activity: typeof schema.activities.$inferSelect | undefined;
    let resumed = false;
    if (!i.forceNew) {
      activity = await db.query.activities.findFirst({
        where: and(
          eq(schema.activities.type, "strength"),
          eq(schema.activities.status, "in_progress"),
          gte(schema.activities.startedAt, new Date(Date.now() - 12 * 3600 * 1000)),
        ),
        orderBy: desc(schema.activities.startedAt),
      });
      resumed = !!activity;
    }
    if (!activity) {
      [activity] = await db
        .insert(schema.activities)
        .values({
          type: "strength",
          title: i.title ?? template?.name ?? "Strength",
          startedAt: parseWhen(i.startedAt),
          status: "in_progress",
          templateId: template?.id,
          source: sourceFor(i.source, ctx),
        })
        .returning();
    }

    // The session's own list (after a swap) wins over the template's
    const tplId = activity.templateId ?? template?.id;
    const tpl = template?.id === tplId ? template : tplId ? await db.query.workoutTemplates.findFirst({ where: eq(schema.workoutTemplates.id, tplId) }) : null;
    const base = (activity.sessionItems as TemplateItem[] | null) ?? ((tpl?.items ?? []) as TemplateItem[]);

    return {
      activity: { ...activity, raw: undefined },
      resumed,
      template: tpl ? { id: tpl.id, name: tpl.name, goal: tpl.goal, estMinutes: tpl.estMinutes } : null,
      items: await buildSessionItems(activity.id, base),
      warmup: await generalWarmupFor(
        warmupFocusOf(
          [...(await exercisesByIds(base.map((b) => b.exerciseId))).values()],
        ),
      ),
    };
  },
});

/**
 * The exercises of a live session: the planned list, then any logged ad hoc, each with
 * target, last-time sets, a suggested load, logged sets and ramp-up sets.
 */
async function buildSessionItems(activityId: string, base: TemplateItem[]) {
  const loggedSets = await db
    .select()
    .from(schema.sets)
    .where(eq(schema.sets.activityId, activityId))
    .orderBy(asc(schema.sets.createdAt), asc(schema.sets.setIndex));

  const ids = [...new Set([...base.map((t) => t.exerciseId), ...loggedSets.map((s) => s.exerciseId)])];
  const byId = await exercisesByIds(ids);

  const built = await Promise.all(
    ids.map(async (id) => {
      const ex = byId.get(id);
      const target = base.find((t) => t.exerciseId === id) ?? null;
      if (!ex) return null;
      const hist = await lastTime(ex, target ? { repsMin: target.reps, repsMax: target.repsMax ?? target.reps } : undefined);
      // With no history, fall back to the template's own starting weight
      const suggested =
        hist.suggested ??
        (target
          ? { weightKg: target.weightKg ?? null, reps: target.reps, durationS: null, sets: target.sets, note: "No history yet. Start light and note the load." }
          : null);
      const workingKg = suggested?.weightKg ?? hist.last?.bestSet?.weightKg ?? target?.weightKg ?? null;
      return {
        exerciseId: ex.id,
        slug: ex.slug,
        name: ex.name,
        equipment: ex.equipment,
        primaryMuscles: ex.primaryMuscles,
        secondaryMuscles: ex.secondaryMuscles,
        purpose: ex.purpose,
        cues: ex.cues,
        setup: ex.setup,
        feel: ex.feel,
        image: thumbOf(ex),
        images: ex.images,
        imageUrl: ex.imageUrl,
        videoUrl: ex.videoUrl,
        mediaCredit: ex.mediaCredit,
        target,
        last: hist.last,
        suggested,
        sets: loggedSets.filter((s) => s.exerciseId === id).map(setRow),
        warmups: [] as WarmupSet[],
        _ramp: workingKg ? rampKind(ex) : null,
        _workingKg: workingKg,
      };
    }),
  );

  // Ramp-up sets for the first two compound lifts with a known working weight
  let rampable = 0;
  const items = [];
  for (const it of built) {
    if (!it) continue;
    const { _ramp, _workingKg, ...rest } = it;
    let warmups: WarmupSet[] = [];
    if (_ramp && _workingKg && rampable < 2) {
      warmups = rampSets(_ramp, _workingKg);
      if (warmups.length) rampable++;
    }
    items.push({ ...rest, warmups });
  }
  return items;
}

async function requireActivity(id: string) {
  const a = await db.query.activities.findFirst({ where: eq(schema.activities.id, id) });
  if (!a) throw new ToolError("Activity not found", 404);
  if (a.type !== "strength") throw new ToolError("Activity is not a strength session", 422);
  return a;
}

export const logSet = defineTool({
  name: "log_set",
  description:
    "Log one set in a strength session. Needs reps, durationS (holds, hangs) or distanceM (carries). setIndex is assigned automatically per exercise in the session. exercise accepts a uuid, slug or name. Optional id (a client-generated uuid) makes the call idempotent: sending the same id again returns the existing set instead of adding another. Returns the set, the matched exercise and the estimated 1RM (Epley) for the set.",
  input: z.object({
    id: uuid.optional().describe("Client-generated set id. Retrying with the same id never duplicates the set."),
    activityId: uuid.describe("The in_progress activity from start_workout"),
    exerciseId: exerciseRef,
    ...setFields,
  }),
  async run({ id, activityId, exerciseId, ...f }) {
    // A retried call whose first response was lost: the set is already there
    const existing = id ? await db.query.sets.findFirst({ where: eq(schema.sets.id, id) }) : undefined;
    if (existing && existing.activityId !== activityId) throw new ToolError("That set id belongs to another session", 409);
    const ex = existing ? await requireExercise(existing.exerciseId) : await requireExercise(exerciseId);
    let row = existing;
    if (!row) {
      await requireActivity(activityId);
      if (f.reps == null && f.durationS == null && f.distanceM == null) {
        throw new ToolError("Provide reps, durationS or distanceM", 422);
      }
      const [{ n }] = await db
        .select({ n: sql<number>`coalesce(max(${schema.sets.setIndex}), 0)::int` })
        .from(schema.sets)
        .where(and(eq(schema.sets.activityId, activityId), eq(schema.sets.exerciseId, ex.id)));
      [row] = await db
        .insert(schema.sets)
        .values({ ...(id ? { id } : {}), activityId, exerciseId: ex.id, setIndex: n + 1, ...f })
        .onConflictDoNothing({ target: schema.sets.id })
        .returning();
      // Two copies of the same retry raced: the other one inserted it
      row ??= await db.query.sets.findFirst({ where: eq(schema.sets.id, id!) });
      if (!row) throw new ToolError("Could not save the set", 500);
    }
    return {
      set: setRow(row),
      exercise: { id: ex.id, slug: ex.slug, name: ex.name },
      estimated1RM: row.reps && row.weightKg && !row.isWarmup ? Math.round(epley1RM(row.weightKg, row.reps) * 10) / 10 : null,
    };
  },
});

export const updateSet = defineTool({
  name: "update_set",
  description: "Edit a logged set (reps, weight, duration, rpe, warm-up flag, notes, completed).",
  input: z.object({ id: uuid, ...z.object(setFields).shape, completed: z.boolean().optional() }),
  async run({ id, ...patch }) {
    if (!Object.keys(patch).length) throw new ToolError("Nothing to update", 422);
    const [row] = await db.update(schema.sets).set(patch).where(eq(schema.sets.id, id)).returning();
    if (!row) throw new ToolError("Set not found", 404);
    return setRow(row);
  },
});

export const deleteSet = defineTool({
  name: "delete_set",
  description: "Delete a logged set.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.sets).where(eq(schema.sets.id, id)).returning({ id: schema.sets.id });
    if (!rows.length) throw new ToolError("Set not found", 404);
    return { deleted: id };
  },
});

async function sessionSummary(activityId: string) {
  const rows = await db
    .select({ set: schema.sets, name: schema.exercises.name })
    .from(schema.sets)
    .innerJoin(schema.exercises, eq(schema.sets.exerciseId, schema.exercises.id))
    .where(eq(schema.sets.activityId, activityId))
    .orderBy(asc(schema.sets.createdAt), asc(schema.sets.setIndex));
  const byEx = new Map<string, { name: string; sets: typeof schema.sets.$inferSelect[] }>();
  for (const r of rows) {
    const g = byEx.get(r.set.exerciseId) ?? { name: r.name, sets: [] };
    g.sets.push(r.set);
    byEx.set(r.set.exerciseId, g);
  }
  const exercises = [...byEx.entries()].map(([exerciseId, g]) => ({
    exerciseId,
    name: g.name,
    workingSets: g.sets.filter((s) => !s.isWarmup).length,
    volumeKg: volumeOf(g.sets),
    bestSet: bestSetOf(g.sets),
  }));
  return {
    exercises,
    totalSets: rows.filter((r) => !r.set.isWarmup).length,
    totalVolumeKg: exercises.reduce((a, e) => a + e.volumeKg, 0),
  };
}

export const finishWorkout = defineTool({
  name: "finish_workout",
  description:
    "Finish a live strength session: marks it completed, sets endedAt (default now) and duration from the start time. Optional session rpe (1-10) and notes. Returns the activity and a summary (sets, volume, best set per exercise).",
  input: z.object({
    activityId: uuid,
    rpe: z.number().min(1).max(10).optional().describe("Session effort 1-10"),
    notes: z.string().optional(),
    endedAt: isoDateTime.optional(),
    durationMin: z.number().positive().optional().describe("Override the duration if you finished late"),
  }),
  async run(i) {
    const a = await requireActivity(i.activityId);
    const endedAt = parseWhen(i.endedAt);
    const durationS = i.durationMin
      ? Math.round(i.durationMin * 60)
      : Math.max(0, Math.round((endedAt.getTime() - a.startedAt.getTime()) / 1000));
    const [row] = await db
      .update(schema.activities)
      .set({
        status: "completed",
        endedAt: i.durationMin ? new Date(a.startedAt.getTime() + durationS * 1000) : endedAt,
        durationS,
        rpe: i.rpe ?? a.rpe,
        notes: i.notes ?? a.notes,
        updatedAt: new Date(),
      })
      .where(eq(schema.activities.id, a.id))
      .returning();
    // Merge with a watch recording if one already synced, and send the sets to Garmin
    await refreshGarmin({ force: true });
    return { activity: { ...row, raw: undefined }, summary: await sessionSummary(a.id) };
  },
});

// ---------- Swap and alternatives ----------

export const exerciseAlternatives = defineTool({
  name: "exercise_alternatives",
  description:
    "Suggest up to 8 substitutes for an exercise: same movement pattern (squat, hinge, lunge, push, pull, carry, core) and overlapping primary muscles, so a swap trains the same thing. Different equipment comes first (barbell to dumbbells, machine, bodyweight...), curated exercises rank higher, and each row has a short 'reason' like 'Same hinge, dumbbells'. Accepts a uuid, slug or name. Use swap_session_exercise to apply one in a live session.",
  readOnly: true,
  input: z.object({
    exercise: exerciseRef,
    limit: z.number().int().min(1).max(30).default(8),
  }),
  async run({ exercise, limit }) {
    const target = await requireExercise(exercise);
    const e = schema.exercises;
    const muscleArray = (ms: string[]) =>
      sql`array[${sql.join(
        ms.map((m) => sql`${m}`),
        sql`, `,
      )}]::text[]`;
    // Candidates that train our primary muscles, or that share the secondary ones
    const overlap = target.primaryMuscles.length
      ? or(
          sql`${e.primaryMuscles} && ${muscleArray([...target.primaryMuscles, ...target.secondaryMuscles])}`,
          sql`${e.secondaryMuscles} && ${muscleArray(target.primaryMuscles)}`,
        )
      : undefined;
    const library = await db.select().from(e).where(and(eq(e.hidden, false), overlap));
    const ranked = rankAlternatives(target, library, limit);
    return {
      exercise: {
        id: target.id,
        slug: target.slug,
        name: target.name,
        equipment: target.equipment,
        patterns: [...patternsOf(target)],
        equipmentKey: equipmentKey(target),
      },
      alternatives: ranked.map((a) => ({
        ...compactExercise(a.exercise),
        reason: a.reason,
        pattern: a.pattern,
        sameEquipment: a.sameEquipment,
      })),
    };
  },
});

/**
 * A live session's exercise list: its own list (after a swap or removal) or the template's,
 * plus ad hoc exercises added in the app and anything with logged sets, in screen order.
 */
async function sessionList(a: Awaited<ReturnType<typeof requireActivity>>, exerciseOrder?: string[]) {
  const tpl = a.templateId ? await db.query.workoutTemplates.findFirst({ where: eq(schema.workoutTemplates.id, a.templateId) }) : null;
  let list: TemplateItem[] = [...((a.sessionItems as TemplateItem[] | null) ?? ((tpl?.items ?? []) as TemplateItem[]))];

  const logged = await db
    .select({ id: schema.sets.id, exerciseId: schema.sets.exerciseId, isWarmup: schema.sets.isWarmup })
    .from(schema.sets)
    .where(eq(schema.sets.activityId, a.id));
  const wanted = [...new Set([...(exerciseOrder ?? []), ...logged.map((l) => l.exerciseId)])];
  for (const id of wanted) {
    if (!list.some((t) => t.exerciseId === id)) list.push({ exerciseId: id, sets: 3, reps: 8 });
  }
  if (exerciseOrder?.length) {
    const pos = (id: string) => {
      const at = exerciseOrder.indexOf(id);
      return at === -1 ? Number.MAX_SAFE_INTEGER : at;
    };
    list = list.map((t, n) => ({ t, n })).sort((x, y) => pos(x.t.exerciseId) - pos(y.t.exerciseId) || x.n - y.n).map((x) => x.t);
  }
  return { list, logged };
}

export const removeSessionExercise = defineTool({
  name: "remove_session_exercise",
  description:
    "Drop one exercise from a live strength session (for example the machine is taken or the user wants to skip it). Stored on the session only, not the template. If it already has logged sets the call refuses unless deleteSets is true, which also deletes those sets. Pass exerciseOrder (current exercise ids in display order) so ad hoc exercises added in the app are kept. Returns the refreshed 'items' like start_workout.",
  input: z.object({
    activityId: uuid,
    exerciseId: exerciseRef,
    deleteSets: z.boolean().optional().describe("Also delete its logged sets. Only when the user asks for it."),
    exerciseOrder: z.array(uuid).optional().describe("Current exercise ids in display order"),
  }),
  async run(i) {
    const a = await requireActivity(i.activityId);
    if (a.status !== "in_progress") throw new ToolError("Only a workout in progress can drop exercises", 422);
    const ex = await requireExercise(i.exerciseId);
    const { list, logged } = await sessionList(a, i.exerciseOrder?.filter((id) => id !== ex.id));
    const mine = logged.filter((l) => l.exerciseId === ex.id);
    if (mine.length && !i.deleteSets) {
      throw new ToolError(`${ex.name} has ${mine.length} logged ${mine.length === 1 ? "set" : "sets"}. Pass deleteSets to remove them too.`, 409);
    }
    if (mine.length) await db.delete(schema.sets).where(and(eq(schema.sets.activityId, a.id), eq(schema.sets.exerciseId, ex.id)));
    const next = list.filter((t) => t.exerciseId !== ex.id);
    const [row] = await db
      .update(schema.activities)
      .set({ sessionItems: next, updatedAt: new Date() })
      .where(eq(schema.activities.id, a.id))
      .returning();
    return { activity: { ...row, raw: undefined }, removed: { id: ex.id, name: ex.name, setsDeleted: mine.length }, items: await buildSessionItems(a.id, next) };
  },
});

export const swapSessionExercise = defineTool({
  name: "swap_session_exercise",
  description:
    "Replace one exercise in a live strength session with another (pick from exercise_alternatives). The new exercise takes the old one's place with the same sets, reps range and rest; the load is not carried over because the equipment changes. Logged sets are never touched: if the old exercise already has working sets it stays in the session with those sets and the new exercise gets the remaining sets. Stored on the session only (activities.session_items), not the template: to change the template too, call save_workout_template with the new exercise. Pass exerciseOrder (the current exercise ids in display order) so ad hoc exercises added in the app are kept. Returns the refreshed 'items' like start_workout.",
  input: z.object({
    activityId: uuid,
    fromExerciseId: exerciseRef,
    toExerciseId: exerciseRef,
    exerciseOrder: z.array(uuid).optional().describe("Current exercise ids in display order"),
  }),
  async run(i) {
    const a = await requireActivity(i.activityId);
    if (a.status !== "in_progress") throw new ToolError("Only a workout in progress can swap exercises", 422);
    const from = await requireExercise(i.fromExerciseId);
    const to = await requireExercise(i.toExerciseId);
    if (from.id === to.id) throw new ToolError("Pick a different exercise", 422);

    const { list, logged } = await sessionList(a, i.exerciseOrder);

    if (list.some((t) => t.exerciseId === to.id)) throw new ToolError(`${to.name} is already in this workout`, 409);
    let at = list.findIndex((t) => t.exerciseId === from.id);
    if (at === -1) {
      list.push({ exerciseId: from.id, sets: 3, reps: 8 });
      at = list.length - 1;
    }
    const old = list[at];
    const workingLogged = logged.filter((l) => l.exerciseId === from.id && !l.isWarmup).length;
    const next: TemplateItem = {
      sets: old.sets,
      reps: old.reps,
      repsMax: old.repsMax,
      restS: old.restS,
      exerciseId: to.id,
      ...(old.superset ? { superset: old.superset } : {}),
    };
    if (workingLogged > 0) {
      list[at] = { ...old, sets: workingLogged };
      next.sets = Math.max(1, old.sets - workingLogged);
      list.splice(at + 1, 0, next);
    } else {
      list[at] = next;
    }

    const [row] = await db
      .update(schema.activities)
      .set({ sessionItems: list, updatedAt: new Date() })
      .where(eq(schema.activities.id, a.id))
      .returning();
    return { activity: { ...row, raw: undefined }, items: await buildSessionItems(a.id, list) };
  },
});

// ---------- One-shot logging for agents ----------

const logExercise = z.object({
  name: z.string().min(1).describe("Exercise name as spoken, e.g. 'squat', 'pull-ups', 'romanian deadlift'. Also accepts slug or uuid."),
  sets: z.number().int().min(1).max(30).default(1).describe("Number of identical sets (3 for '3x5')"),
  reps: z.number().int().min(0).max(1000).optional().describe("Reps per set (5 for '3x5')"),
  weightKg: z.number().nonnegative().optional().describe("Load in kg; omit for bodyweight"),
  durationS: z.number().int().positive().optional().describe("Seconds per set for holds and hangs"),
  rpe: z.number().min(1).max(10).optional(),
  notes: z.string().optional(),
  setDetails: z
    .array(
      z.object({
        reps: z.number().int().min(0).max(1000).optional(),
        weightKg: z.number().nonnegative().optional(),
        durationS: z.number().int().positive().optional(),
        rpe: z.number().min(1).max(10).optional(),
        isWarmup: z.boolean().optional(),
      }),
    )
    .optional()
    .describe("Use instead of sets/reps/weightKg when sets differ, e.g. a ramp or drop sets. One entry per set."),
});

export const logWorkout = defineTool({
  name: "log_workout",
  description:
    "Log a whole completed strength session in one call, for talk-to-log. Example: 'did 3x5 squat at 100kg and 3x8 pull-ups' becomes exercises [{name:'squat',sets:3,reps:5,weightKg:100},{name:'pull-ups',sets:3,reps:8}]. Exercise names are fuzzy-matched to the library (aliases like 'bench', 'rdl', 'ohp' work); if nothing matches, a custom exercise is created. The result lists what each name matched so you can confirm. If the user names one of their templates ('did Strength A'), pass it as template (name or id) so the session links to it. Dumbbell weights are per hand. For a live session use start_workout instead.",
  input: z.object({
    exercises: z.array(logExercise).min(1),
    title: z.string().optional(),
    startedAt: isoDateTime.optional().describe("When it started; defaults to now minus durationMin"),
    durationMin: z.number().positive().optional(),
    rpe: z.number().min(1).max(10).optional().describe("Session effort 1-10"),
    notes: z.string().optional(),
    templateId: uuid.optional(),
    template: z.string().optional().describe("Template name (e.g. 'Strength A') or id; resolved to templateId"),
    source: sourceInput,
  }),
  async run(i, ctx) {
    if (!i.templateId && i.template) {
      const q = i.template.trim();
      const [t] = await db
        .select({ id: schema.workoutTemplates.id, name: schema.workoutTemplates.name })
        .from(schema.workoutTemplates)
        .where(
          and(
            eq(schema.workoutTemplates.archived, false),
            /^[0-9a-f-]{36}$/i.test(q) ? eq(schema.workoutTemplates.id, q) : ilike(schema.workoutTemplates.name, `${q}%`),
          ),
        )
        .limit(1);
      if (t) {
        i.templateId = t.id;
        i.title ??= t.name;
      }
    }
    // Resolve (or create) every exercise before writing anything
    const resolved: { ex: Exercise; created: boolean; score: number | null; input: (typeof i.exercises)[number] }[] = [];
    for (const input of i.exercises) {
      const direct = await findExercise(input.name, 101);
      if (direct) {
        resolved.push({ ex: direct, created: false, score: 100, input });
        continue;
      }
      const m = await findExerciseByName(input.name);
      if (m && m.score >= 70) {
        resolved.push({ ex: m.exercise, created: false, score: Math.round(m.score), input });
        continue;
      }
      const title = input.name.trim().replace(/\s+/g, " ");
      const { exercise, created } = await createLibraryExercise({
        name: title.charAt(0).toUpperCase() + title.slice(1),
        category: "strength",
        tags: ["custom"],
      });
      resolved.push({ ex: exercise, created, score: null, input });
    }

    const durationS = i.durationMin ? Math.round(i.durationMin * 60) : null;
    const endedAt = i.startedAt ? null : new Date();
    const startedAt = i.startedAt
      ? parseWhen(i.startedAt)
      : durationS && endedAt
        ? new Date(endedAt.getTime() - durationS * 1000)
        : new Date();

    const result = await db.transaction(async (tx) => {
      const [activity] = await tx
        .insert(schema.activities)
        .values({
          type: "strength",
          title: i.title ?? "Strength",
          startedAt,
          endedAt: durationS ? new Date(startedAt.getTime() + durationS * 1000) : null,
          durationS,
          rpe: i.rpe,
          notes: i.notes,
          status: "completed",
          templateId: i.templateId,
          source: sourceFor(i.source, ctx),
        })
        .returning();

      // Distinct createdAt keeps get_activity ordering stable
      const base = Date.now();
      let tick = 0;
      const counters = new Map<string, number>();
      const values: (typeof schema.sets.$inferInsert)[] = [];
      for (const { ex, input } of resolved) {
        const details = input.setDetails?.length
          ? input.setDetails
          : Array.from({ length: input.sets }, () => ({
              reps: input.reps,
              weightKg: input.weightKg,
              durationS: input.durationS,
              rpe: input.rpe,
              isWarmup: false,
            }));
        for (const d of details) {
          const idx = (counters.get(ex.id) ?? 0) + 1;
          counters.set(ex.id, idx);
          values.push({
            activityId: activity.id,
            exerciseId: ex.id,
            setIndex: idx,
            reps: d.reps,
            weightKg: d.weightKg,
            durationS: d.durationS,
            rpe: d.rpe,
            isWarmup: d.isWarmup ?? false,
            notes: idx === 1 ? input.notes : undefined,
            createdAt: new Date(base + tick++),
          });
        }
      }
      await tx.insert(schema.sets).values(values);
      return { activity, setCount: values.length };
    });

    return {
      activity: { ...result.activity, raw: undefined },
      exercises: resolved.map((r) => ({
        requested: r.input.name,
        matched: { id: r.ex.id, slug: r.ex.slug, name: r.ex.name },
        createdCustom: r.created,
        matchScore: r.score,
        sets: r.input.setDetails?.length ?? r.input.sets,
      })),
      totalSets: result.setCount,
      summary: await sessionSummary(result.activity.id),
    };
  },
});

// ---------- Progress ----------

export const exerciseHistory = defineTool({
  name: "exercise_history",
  description:
    "History for one exercise: the last N completed sessions with every set, best set and estimated 1RM (Epley, kg) per session, the all-time best estimated 1RM, and a suggested next target using double progression (hit the top of the rep range on every set, then add 2.5 kg, or 5 kg for big lower-body lifts). Pass repsMin/repsMax to set the rep range; otherwise it is inferred from the last session. Accepts a uuid, slug or name.",
  readOnly: true,
  input: z.object({
    exercise: exerciseRef,
    limit: z.number().int().min(1).max(50).default(5).describe("Number of recent sessions"),
    repsMin: z.number().int().min(1).optional(),
    repsMax: z.number().int().min(1).optional(),
  }),
  async run(i) {
    const ex = await requireExercise(i.exercise);
    const sessions = await recentSessions(ex.id, i.limit);
    const [best] = await db
      .select({
        e1rm: sql<number | null>`max(${schema.sets.weightKg} * (1 + ${schema.sets.reps}::real / 30))`,
        maxWeight: sql<number | null>`max(${schema.sets.weightKg})`,
        maxDuration: sql<number | null>`max(${schema.sets.durationS})`,
        sessions: sql<number>`count(distinct ${schema.sets.activityId})::int`,
      })
      .from(schema.sets)
      .innerJoin(schema.activities, eq(schema.sets.activityId, schema.activities.id))
      .where(
        and(
          eq(schema.sets.exerciseId, ex.id),
          eq(schema.sets.isWarmup, false),
          eq(schema.sets.completed, true),
          eq(schema.activities.status, "completed"),
        ),
      );
    const suggested = sessions[0]
      ? suggestNext(sessions[0].sets, {
          repsMin: i.repsMin,
          repsMax: i.repsMax,
          incrementKg: incrementFor(ex.primaryMuscles, ex.mechanic),
        })
      : null;
    return {
      exercise: { id: ex.id, slug: ex.slug, name: ex.name, purpose: ex.purpose },
      totalSessions: best?.sessions ?? 0,
      allTime: {
        estimated1RM: best?.e1rm != null ? Math.round(best.e1rm * 10) / 10 : null,
        maxWeightKg: best?.maxWeight ?? null,
        maxDurationS: best?.maxDuration ?? null,
      },
      sessions,
      suggested,
    };
  },
});

export const generateWorkoutTool = defineTool({
  name: "generate_workout",
  description:
    "Propose a workout for a goal and time budget. Rule-based and deterministic: compound lifts first, then balanced push, pull, hinge, squat, single-leg, carry and core work chosen from the library, with sets, reps and rest per goal, sized to fit 'minutes' (a 5 min warm-up is assumed). Goals: strength (3-5 reps, long rests), hypertrophy (6-15 reps), longevity (balanced, moderate, includes carries and core), climbing_support (pulling, antagonist pushing, shoulder health, grip). Focus: full, upper, lower or pull. equipment lists what is available, e.g. ['barbell','dumbbell','pull-up bar','bands','bodyweight']; omit for a full gym. Timed exercises (carries, holds) use reps=1 per set with a note. Also returns 'warmup': 5 minutes of easy cardio. Does NOT save: pass 'template' to save_workout_template, then start_workout.",
  readOnly: true,
  input: z.object({
    goal: z.enum(["strength", "hypertrophy", "longevity", "climbing_support"]).default("longevity"),
    minutes: z.number().int().min(10).max(180).default(45).describe("Total time available including warm-up"),
    equipment: z.array(z.string()).optional(),
    focus: z.enum(["full", "upper", "lower", "pull"]).default("full"),
  }),
  async run(i) {
    const library = await db
      .select()
      .from(schema.exercises)
      .where(and(sql`${schema.exercises.purpose} is not null`, eq(schema.exercises.hidden, false)));
    const generated = generateWorkout(library, i);
    return { ...generated, warmup: await generalWarmupFor(warmupFocusForGenerator(i.focus)) };
  },
});

export const muscleVolumeTool = defineTool({
  name: "muscle_volume",
  description:
    "Hard (non-warm-up) strength sets per muscle for one Mon-Sun week (default: current week; weekStart may be any date in it): { weekStart, weekEnd, sessions, muscles: [{ muscle, direct, assist, sets }] } with every library muscle listed, zeros included, head to toe. direct counts sets where it is a primary muscle, assist where it is secondary; sets = direct + 0.5 x assist (fractional counting). Strength sessions only: climbing, runs and rides are not counted. Use it to spot muscles a week has missed.",
  readOnly: true,
  input: z.object({ weekStart: isoDate.optional() }),
  async run({ weekStart }) {
    const start = startOfWeek(weekStart ?? localDate());
    const rows = await db
      .select({
        activityId: schema.sets.activityId,
        primaryMuscles: schema.exercises.primaryMuscles,
        secondaryMuscles: schema.exercises.secondaryMuscles,
      })
      .from(schema.sets)
      .innerJoin(schema.activities, eq(schema.sets.activityId, schema.activities.id))
      .innerJoin(schema.exercises, eq(schema.sets.exerciseId, schema.exercises.id))
      .where(
        and(
          eq(schema.activities.type, "strength"),
          gte(schema.activities.startedAt, startOfLocalDay(start)),
          lt(schema.activities.startedAt, startOfLocalDay(addDays(start, 7))),
          eq(schema.sets.isWarmup, false),
          eq(schema.sets.completed, true),
        ),
      );
    return {
      weekStart: start,
      weekEnd: addDays(start, 6),
      sessions: new Set(rows.map((r) => r.activityId)).size,
      muscles: muscleVolume(rows.map((r) => ({ ...r, sets: 1 }))),
    };
  },
});

export default [
  searchExercises,
  getExercise,
  createExercise,
  hideExercise,
  deleteExercise,
  listWorkoutTemplates,
  getWorkoutTemplate,
  saveWorkoutTemplate,
  deleteWorkoutTemplate,
  startWorkout,
  logSet,
  updateSet,
  deleteSet,
  finishWorkout,
  logWorkout,
  exerciseHistory,
  generateWorkoutTool,
  exerciseAlternatives,
  swapSessionExercise,
  removeSessionExercise,
  muscleVolumeTool,
];
