"use client";

import { useState, type FormEvent } from "react";
import { Button, Chip, Input, Textarea } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { ACTIVITY_TYPES, type Activity, type Metric, type Note, type SleepRow } from "@/components/today/types";
import { DeleteButton, FormError, SelectField } from "./fields";
import { capitalize, formatDuration, fromLocalInput, humanize, num, round1, toLocalInput } from "./format";
import { useAsync } from "./use-async";

const typeOptions = ACTIVITY_TYPES.map((t) => ({ value: t, label: capitalize(t) }));
const DISTANCE_TYPES = ["run", "ride", "walk", "hike", "swim"];

export type ActivityDefaults = { type?: string; title?: string; durationMin?: number };

export function ActivityForm({
  activity,
  defaults,
  tz,
  onDone,
}: {
  activity?: Activity;
  defaults?: ActivityDefaults;
  tz: string;
  onDone: () => void;
}) {
  const [type, setType] = useState<string>(activity?.type ?? defaults?.type ?? "strength");
  const [title, setTitle] = useState(activity?.title ?? defaults?.title ?? "");
  const [when, setWhen] = useState(() => toLocalInput(activity?.startedAt ?? new Date(), tz));
  const [minutes, setMinutes] = useState(
    activity?.durationS ? String(Math.round(activity.durationS / 60)) : defaults?.durationMin ? String(defaults.durationMin) : "",
  );
  const [km, setKm] = useState(activity?.distanceM ? String(round1(activity.distanceM / 1000)) : "");
  const [rpe, setRpe] = useState(activity?.rpe != null ? String(activity.rpe) : "");
  const [commute, setCommute] = useState(activity?.isCommute ?? false);
  const [notes, setNotes] = useState(activity?.notes ?? "");
  const { busy, error, run } = useAsync();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const payload = {
      type,
      title: title.trim() || undefined,
      startedAt: fromLocalInput(when, tz),
      durationMin: num(minutes),
      distanceKm: num(km),
      rpe: num(rpe),
      isCommute: commute,
      notes: notes.trim() || undefined,
    };
    const ok = await run(() =>
      activity ? callTool("update_activity", { id: activity.id, ...payload }) : callTool("log_activity", payload),
    );
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <SelectField label="Type" value={type} onChange={setType} options={typeOptions} />
      <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Upper body strength" />
      <Input label="Started" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Minutes" inputMode="decimal" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        {DISTANCE_TYPES.includes(type) ? (
          <Input label="Distance (km)" inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} />
        ) : (
          <Input label="Effort (1 to 10)" inputMode="decimal" value={rpe} onChange={(e) => setRpe(e.target.value)} />
        )}
      </div>
      {DISTANCE_TYPES.includes(type) ? (
        <div className="grid grid-cols-2 gap-3">
          <Input label="Effort (1 to 10)" inputMode="decimal" value={rpe} onChange={(e) => setRpe(e.target.value)} />
          <div className="flex items-end">
            <Chip selected={commute} onClick={() => setCommute((c) => !c)} className="w-full justify-center">
              Commute
            </Chip>
          </div>
        </div>
      ) : null}
      <Textarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button type="submit" size="lg" loading={busy}>
          {activity ? "Save activity" : "Add activity"}
        </Button>
        {activity ? (
          <DeleteButton
            busy={busy}
            onConfirm={async () => {
              if (await run(() => callTool("delete_activity", { id: activity.id }))) onDone();
            }}
          />
        ) : null}
      </div>
    </form>
  );
}

const QUALITY = ["1", "2", "3", "4", "5"];

export function SleepForm({
  sleep,
  today,
  onDone,
}: {
  sleep?: SleepRow;
  today: string;
  onDone: () => void;
}) {
  const [date, setDate] = useState(sleep?.date ?? today);
  const [hours, setHours] = useState(sleep?.durationS ? String(round1(sleep.durationS / 3600)) : "");
  const [quality, setQuality] = useState(sleep?.quality != null ? String(sleep.quality) : "");
  const [notes, setNotes] = useState(sleep?.notes ?? "");
  const { busy, error, run, setError } = useAsync();
  const readOnly = sleep?.source === "garmin";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const h = num(hours);
    if (h == null && !quality && !notes.trim()) {
      setError("Add hours, a quality rating or a note.");
      return;
    }
    const ok = await run(() =>
      callTool("log_sleep", {
        date,
        durationHours: h,
        quality: quality ? Number(quality) : undefined,
        notes: notes.trim() || undefined,
        source: sleep?.source,
      }),
    );
    if (ok) onDone();
  }

  if (sleep && readOnly) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-ink-muted">
          Synced from Garmin: {formatDuration(sleep.durationS)}
          {sleep.score != null ? `, score ${sleep.score}` : ""}. Garmin nights are overwritten on each sync, so they are
          not editable here.
        </p>
        <FormError message={error} />
        <DeleteButton
          busy={busy}
          onConfirm={async () => {
            if (await run(() => callTool("delete_sleep", { id: sleep.id }))) onDone();
          }}
        />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Input
        label="Woke up on"
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        disabled={!!sleep}
        required
      />
      <Input label="Hours slept" inputMode="decimal" placeholder="7.5" value={hours} onChange={(e) => setHours(e.target.value)} />
      <div className="flex flex-col gap-2">
        <p className="label-caps">How rested (1 to 5)</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Sleep quality">
          {QUALITY.map((q) => (
            <Chip key={q} selected={quality === q} onClick={() => setQuality(quality === q ? "" : q)} className="min-w-12 justify-center">
              {q}
            </Chip>
          ))}
        </div>
      </div>
      <Textarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button type="submit" size="lg" loading={busy}>
          {sleep ? "Save sleep" : "Add sleep"}
        </Button>
        {sleep ? (
          <DeleteButton
            busy={busy}
            onConfirm={async () => {
              if (await run(() => callTool("delete_sleep", { id: sleep.id }))) onDone();
            }}
          />
        ) : null}
      </div>
    </form>
  );
}

const KINDS = [
  "weight",
  "resting_hr",
  "hrv",
  "vo2max",
  "grip_kg",
  "mood",
  "energy",
  "focus",
  "steps",
  "b12",
  "vitamin_d",
  "omega3_index",
  "ferritin",
  "apob",
];

export function MetricForm({ metric, tz, onDone }: { metric?: Metric; tz: string; onDone: () => void }) {
  const [kind, setKind] = useState(metric?.kind ?? "weight");
  const [value, setValue] = useState(metric ? String(metric.value) : "");
  const [unit, setUnit] = useState(metric?.unit ?? "");
  const [when, setWhen] = useState(() => toLocalInput(metric?.recordedAt ?? new Date(), tz));
  const [notes, setNotes] = useState(metric?.notes ?? "");
  const { busy, error, run, setError } = useAsync();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = num(value);
    if (v == null) {
      setError("Enter a number for the value.");
      return;
    }
    const ok = await run(() =>
      callTool("log_metric", {
        kind,
        value: v,
        unit: unit.trim() || undefined,
        recordedAt: fromLocalInput(when, tz),
        notes: notes.trim() || undefined,
      }),
    );
    if (ok) onDone();
  }

  if (metric) {
    return (
      <div className="flex flex-col gap-4">
        <p className="font-display text-3xl font-extrabold tabular-nums">
          {metric.value}
          {metric.unit ? <span className="ml-1 text-base font-bold text-ink-muted">{metric.unit}</span> : null}
        </p>
        <p className="text-ink-muted">
          {humanize(metric.kind)}, source {metric.source}. Measurements are not edited in place: delete this one and add
          the corrected value.
        </p>
        <FormError message={error} />
        <DeleteButton
          busy={busy}
          onConfirm={async () => {
            if (await run(() => callTool("delete_metric", { id: metric.id }))) onDone();
          }}
        />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Input
        label="Kind"
        list="metric-kinds"
        value={kind}
        onChange={(e) => setKind(e.target.value)}
        hint="Pick a common one or type your own, e.g. weight or resting_hr."
        autoCapitalize="none"
        required
      />
      <datalist id="metric-kinds">
        {KINDS.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} required />
        <Input label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Auto" autoCapitalize="none" />
      </div>
      <Input label="When" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required />
      <Textarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <FormError message={error} />
      <Button type="submit" size="lg" loading={busy} className="self-start">
        Add metric
      </Button>
    </form>
  );
}

const RATING = [{ value: "", label: "Not set" }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))];

export function NoteForm({ note, tz, onDone }: { note?: Note; tz: string; onDone: () => void }) {
  const [text, setText] = useState(note?.text ?? "");
  const [tags, setTags] = useState("");
  const [mood, setMood] = useState("");
  const [energy, setEnergy] = useState("");
  const [focus, setFocus] = useState("");
  const { busy, error, run, setError } = useAsync();
  void tz;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) {
      setError("Write a note first.");
      return;
    }
    const ok = await run(() =>
      callTool("log_note", {
        text: text.trim(),
        tags: tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        mood: mood ? Number(mood) : undefined,
        energy: energy ? Number(energy) : undefined,
        focus: focus ? Number(focus) : undefined,
      }),
    );
    if (ok) onDone();
  }

  if (note) {
    return (
      <div className="flex flex-col gap-4">
        <p className="whitespace-pre-wrap">{note.text}</p>
        {note.tags.length ? <p className="text-sm text-ink-muted">Tags: {note.tags.join(", ")}</p> : null}
        <p className="text-sm text-ink-muted">
          {[
            note.mood != null ? `Mood ${note.mood}` : null,
            note.energy != null ? `Energy ${note.energy}` : null,
            note.focus != null ? `Focus ${note.focus}` : null,
          ]
            .filter(Boolean)
            .join(" · ") || "No ratings"}
          . Notes are not edited in place: delete and write it again.
        </p>
        <FormError message={error} />
        <DeleteButton
          busy={busy}
          onConfirm={async () => {
            if (await run(() => callTool("delete_note", { id: note.id }))) onDone();
          }}
        />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Textarea
        label="Note"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Slept badly, felt flat in the afternoon"
        required
      />
      <div className="grid grid-cols-3 gap-3">
        <SelectField label="Mood" value={mood} onChange={setMood} options={RATING} />
        <SelectField label="Energy" value={energy} onChange={setEnergy} options={RATING} />
        <SelectField label="Focus" value={focus} onChange={setFocus} options={RATING} />
      </div>
      <Input label="Tags" value={tags} onChange={(e) => setTags(e.target.value)} hint="Comma separated, e.g. sleep, travel" autoCapitalize="none" />
      <FormError message={error} />
      <Button type="submit" size="lg" loading={busy} className="self-start">
        Add note
      </Button>
    </form>
  );
}
