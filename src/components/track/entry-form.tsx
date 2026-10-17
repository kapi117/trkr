"use client";

import { useState, type FormEvent } from "react";
import { Button, Chip, Input, SegmentedControl } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { DeleteButton, FormError } from "@/components/log/fields";
import { fromLocalInput, num, toLocalInput } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import { Stepper } from "@/components/train/stepper";
import { scaleLabel } from "./format";
import { ScaleButtons } from "./scale-buttons";
import type { EntryData, Tracker, TrackerEntry, TrackerField } from "./types";

const str = (v: unknown) => (v == null ? "" : String(v));

function FieldInput({ field, value, onChange }: { field: TrackerField; value: string; onChange: (v: string) => void }) {
  if (field.type === "scale") {
    return (
      <ScaleButtons
        label={field.label}
        min={field.min ?? 1}
        max={field.max ?? 5}
        value={value}
        onChange={onChange}
        labelFor={(n) => scaleLabel(field.key, n)}
      />
    );
  }
  if (field.type === "choice") {
    return (
      <div className="flex flex-col gap-2">
        <p className="label-caps text-ink">{field.label}</p>
        <div className="flex flex-wrap gap-2">
          {(field.options ?? []).map((o) => (
            <Chip key={o} selected={value === o} onClick={() => onChange(value === o ? "" : o)}>
              {o}
            </Chip>
          ))}
        </div>
      </div>
    );
  }
  return (
    <Input
      label={field.label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      inputMode={field.type === "number" ? "decimal" : undefined}
    />
  );
}

/**
 * Log a new entry (no `entry`) or edit one. Extra fields come from the tracker definition.
 * `lastValue` prefills duration and number trackers with the previous entry.
 */
export function EntryForm({
  tracker,
  entry,
  lastValue,
  tz,
  onDone,
}: {
  tracker: Tracker;
  entry?: TrackerEntry;
  lastValue?: number | null;
  tz: string;
  onDone: (saved?: TrackerEntry) => void;
}) {
  const kind = tracker.kind;
  const initialValue = entry
    ? str(entry.value)
    : kind === "duration"
      ? str(lastValue ?? 15)
      : kind === "number"
        ? str(lastValue ?? "")
        : kind === "count" || kind === "boolean"
          ? "1"
          : "";
  const [value, setValue] = useState(initialValue);
  const [data, setData] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(entry?.data ?? {}).map(([k, v]) => [k, str(v)])),
  );
  const [note, setNote] = useState(entry?.note ?? "");
  const [when, setWhen] = useState(() => (entry ? toLocalInput(entry.at, tz) : ""));
  const { busy, error, run, setError } = useAsync();

  const needsValue = kind === "scale";

  function buildData(): EntryData {
    const out: EntryData = {};
    for (const f of tracker.fields) {
      const raw = (data[f.key] ?? "").trim();
      if (!raw) continue;
      if (f.type === "number" || f.type === "scale") {
        const n = num(raw);
        if (n != null) out[f.key] = n;
      } else out[f.key] = raw;
    }
    return out;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (needsValue && num(value) == null) {
      setError("Pick a score first.");
      return;
    }
    const v = kind === "text" ? undefined : num(value);
    let saved: TrackerEntry | undefined;
    const ok = await run(async () => {
      if (entry) {
        await callTool("update_entry", {
          id: entry.id,
          value: v ?? null,
          data: buildData(),
          note: note.trim() || null,
          at: when ? fromLocalInput(when, tz) : undefined,
        });
      } else {
        saved = await callTool<TrackerEntry>("log_entry", {
          tracker: tracker.key,
          value: v,
          data: buildData(),
          note: note.trim() || undefined,
        });
      }
    });
    if (ok) onDone(saved);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      {kind === "count" ? (
        <Stepper label="Amount" value={value} onChange={setValue} step={1} min={0} unit={tracker.unit ?? undefined} />
      ) : null}
      {kind === "duration" ? <Stepper label="Minutes" value={value} onChange={setValue} step={5} min={0} unit="min" /> : null}
      {kind === "number" ? (
        <Stepper label="Value" value={value} onChange={setValue} step={1} min={0} decimal unit={tracker.unit ?? undefined} />
      ) : null}
      {kind === "scale" ? <ScaleButtons label="Score" max={tracker.scaleMax ?? 10} value={value} onChange={setValue} /> : null}
      {kind === "boolean" ? (
        <SegmentedControl
          aria-label="Result"
          value={value === "0" ? "0" : "1"}
          onChange={setValue}
          options={[
            { value: "1", label: "Done" },
            { value: "0", label: "Skipped" },
          ]}
        />
      ) : null}

      {tracker.fields.map((f) => (
        <FieldInput key={f.key} field={f} value={data[f.key] ?? ""} onChange={(v) => setData((d) => ({ ...d, [f.key]: v }))} />
      ))}

      <Input label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      {entry ? <Input label="When" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required /> : null}

      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Button type="submit" size="lg" loading={busy}>
          {entry ? "Save entry" : `Log ${tracker.name.toLowerCase()}`}
        </Button>
        {entry ? (
          <DeleteButton
            busy={busy}
            onConfirm={async () => {
              if (await run(() => callTool("delete_entry", { id: entry.id }))) onDone();
            }}
          />
        ) : null}
      </div>
    </form>
  );
}
