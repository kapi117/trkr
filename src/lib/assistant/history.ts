import { pg } from "@/db";
import { TZ } from "@/lib/time";

// What the user did recently, condensed for the assistant so its advice builds on their history
// instead of only today. Each section is a few lines; the whole block stays under ~45 lines.

type Row = Record<string, unknown>;
const n = (v: unknown) => (v == null ? null : Number(v));
const r1 = (v: unknown) => (v == null ? "?" : String(Math.round(Number(v) * 10) / 10));

async function training() {
  // Walks and short phone rides are noise for coaching
  const rows = (await pg`
    select to_char(started_at at time zone ${TZ}, 'Dy DD Mon') d, type, title,
           round(duration_s / 60.0) min, rpe, source, template_id is not null templ
    from activities
    where started_at > now() - interval '14 days' and status = 'completed'
      and type <> 'walk' and not (type = 'ride' and coalesce(duration_s, 0) < 600)
    order by started_at`) as Row[];
  if (!rows.length) return "Training, last 14 days: nothing logged.";
  return `Training, last 14 days (walks and rides under 10 min left out):\n${rows
    .map((a) => `- ${a.d}: ${a.type}${a.title ? ` "${a.title}"` : ""}, ${a.min ?? "?"} min${a.rpe != null ? `, RPE ${a.rpe}` : ", no RPE"}${a.source === "phone" ? ", phone-detected (may be wrong)" : ""}`)
    .join("\n")}`;
}

async function lifts() {
  // Top working set per exercise in the last three strength sessions, with the previous best for comparison
  const rows = (await pg`
    with recent as (
      select id, started_at from activities
      where type = 'strength' and status = 'completed'
      order by started_at desc limit 3
    ), top as (
      select distinct on (s.activity_id, s.exercise_id) s.activity_id, s.exercise_id ex, e.name,
             s.weight_kg kg, s.reps, s.duration_s secs,
             count(*) over (partition by s.activity_id, s.exercise_id) sets
      from sets s join exercises e on e.id = s.exercise_id
      where s.activity_id in (select id from recent) and not s.is_warmup
      order by s.activity_id, s.exercise_id, s.weight_kg desc nulls last, s.reps desc nulls last, s.duration_s desc nulls last
    )
    select to_char(r.started_at at time zone ${TZ}, 'Dy DD Mon') d, t.name, t.sets, t.kg, t.reps, t.secs,
      (select max(s.weight_kg * (1 + s.reps / 30.0)) from sets s join activities a on a.id = s.activity_id
        where s.exercise_id = t.ex and not s.is_warmup and a.started_at < r.started_at and s.reps > 0) prev_e1rm
    from top t join recent r on r.id = t.activity_id
    order by r.started_at desc, t.name`) as Row[];
  if (!rows.length) return null;
  const byDay = new Map<string, string[]>();
  for (const x of rows) {
    const kg = n(x.kg);
    const reps = n(x.reps);
    const e1rm = kg && reps ? kg * (1 + reps / 30) : null;
    const prev = n(x.prev_e1rm);
    const trend = e1rm && prev ? (e1rm > prev * 1.02 ? " up" : e1rm < prev * 0.95 ? " down" : " same") : prev ? "" : " first time";
    const what = kg ? `${kg} kg x ${reps ?? "?"}` : x.secs ? `${x.secs} s` : `${reps ?? "?"} reps`;
    const key = String(x.d);
    byDay.set(key, [...(byDay.get(key) ?? []), `${x.name} ${x.sets}x, top ${what}${trend}`]);
  }
  return `Last strength sessions (top working set; up/down vs the previous best estimated 1RM):\n${[...byDay]
    .map(([d, xs]) => `- ${d}: ${xs.join("; ")}`)
    .join("\n")}`;
}

async function nutrition() {
  // Local time computed once, so GROUP BY and ORDER BY see the same expression
  const rows = (await pg`
    select to_char(lt, 'DD Mon') d, count(*) filter (where name is distinct from 'dozen') meals,
      sum(calories) kcal, sum(protein_g) p,
      sum(coalesce((dozen->>'greens')::numeric, 0)) greens, sum(coalesce((dozen->>'cruciferous')::numeric, 0)) cruc,
      sum(coalesce((dozen->>'flaxseeds')::numeric, 0)) flax, sum(coalesce((dozen->>'beans')::numeric, 0)) beans,
      sum(coalesce((dozen->>'berries')::numeric, 0)) berries
    from (select *, eaten_at at time zone ${TZ} lt, (now() at time zone ${TZ})::date today from meals
          where eaten_at > now() - interval '8 days') m
    where lt::date < today
    group by lt::date, to_char(lt, 'DD Mon') order by lt::date`) as Row[];
  if (!rows.length) return "Food, last 7 days: nothing logged.";
  const avg = (k: string) => rows.reduce((s, x) => s + (n(x[k]) ?? 0), 0) / rows.length;
  return `Food, last 7 days (${rows.length} days with logs, today excluded): average ${Math.round(avg("kcal"))} kcal, ${Math.round(avg("p"))} g protein; Daily Dozen averages greens ${r1(avg("greens"))}/2, cruciferous ${r1(avg("cruc"))}/1, flax ${r1(avg("flax"))}/1, beans ${r1(avg("beans"))}/3, berries ${r1(avg("berries"))}/1.\nPer day: ${rows
    .map((x) => `${x.d} ${Math.round(n(x.kcal) ?? 0)} kcal ${Math.round(n(x.p) ?? 0)} g`)
    .join(", ")}`;
}

async function body() {
  const rows = (await pg`
    select kind, value, raw from (
      -- One value per kind and day: the watch and the phone can both report resting HR
      select distinct on (kind, d) kind, value, raw, recorded_at
      from (select *, (recorded_at at time zone ${TZ})::date d from metrics
            where recorded_at > now() - interval '8 days'
              and kind in ('hrv', 'resting_hr', 'body_battery', 'training_readiness', 'stress', 'acwr', 'training_load_acute', 'training_load_chronic', 'vo2max', 'skin_temp_dev')) x
      order by kind, d, (source = 'garmin') desc, recorded_at desc
    ) m order by kind, recorded_at`) as Row[];
  if (!rows.length) return null;
  const by = new Map<string, Row[]>();
  for (const x of rows) by.set(String(x.kind), [...(by.get(String(x.kind)) ?? []), x]);
  const series = (k: string, label: string) => {
    const xs = by.get(k);
    return xs?.length ? `${label} ${xs.map((x) => r1(x.value)).join(" > ")}` : null;
  };
  const last = (k: string) => by.get(k)?.at(-1);
  const bb = last("body_battery")?.raw as Row | undefined;
  const parts = [
    series("hrv", "HRV ms"),
    series("resting_hr", "resting HR"),
    series("training_readiness", "Garmin readiness"),
    series("body_battery", "body battery peak"),
    bb?.bodyBatteryMostRecentValue != null ? `body battery now ${bb.bodyBatteryMostRecentValue}` : null,
    series("stress", "avg stress"),
    last("training_load_acute") ? `Garmin acute load ${r1(last("training_load_acute")!.value)}` : null,
    last("training_load_chronic") ? `chronic ${r1(last("training_load_chronic")!.value)}` : null,
    last("acwr") ? `ACWR ${r1(last("acwr")!.value)}` : null,
    last("vo2max") ? `VO2max ${r1(last("vo2max")!.value)}` : null,
  ].filter(Boolean);
  return `Body, last 8 days, oldest first (from the watch): ${parts.join("; ")}.`;
}

async function facts() {
  const rows = (await pg`
    select to_char(at at time zone ${TZ}, 'DD Mon YYYY') d, left(text, 160) t from journal
    where 'fact' = any(tags) order by at desc limit 12`) as Row[];
  return rows.length ? `Facts the user told you (journal, tag fact):\n${rows.map((x) => `- ${x.t} (${x.d})`).join("\n")}` : null;
}

/** Compact recent history. Never throws; a failing section is left out. */
export async function recentHistory() {
  const sections = await Promise.all(
    [training, lifts, nutrition, body, facts].map((f) =>
      f().catch((e) => {
        console.error("[assistant] history", f.name, e instanceof Error ? e.message : e);
        return null;
      }),
    ),
  );
  return sections.filter(Boolean).join("\n\n") || "unavailable";
}
