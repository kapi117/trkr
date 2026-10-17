"use client";

import { Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { FormError, FormSheet, SelectField } from "@/components/log/fields";
import { num } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import type { TargetPeriod, Tracker, TrackerField, TrackerKind } from "./types";

const KINDS: { value: TrackerKind; label: string; hint: string }[] = [
  { value: "count", label: "Count", hint: "Tally taps, like glasses of water." },
  { value: "duration", label: "Duration", hint: "Minutes spent, like reading." },
  { value: "scale", label: "Scale", hint: "Rate each time, like a headache from 1 to 10." },
  { value: "boolean", label: "Done or not", hint: "Did it, like stretching." },
  { value: "number", label: "Number", hint: "Any value with a unit, like weight." },
  { value: "text", label: "Note only", hint: "Just a note each time." },
];

const FIELD_TYPES = [
  { value: "number", label: "Number" },
  { value: "scale", label: "Scale" },
  { value: "choice", label: "Choice" },
  { value: "text", label: "Text" },
];

const PERIODS = [
  { value: "day", label: "per day" },
  { value: "week", label: "per week" },
  { value: "month", label: "per month" },
];

type FieldDraft = { id: number; key: string; label: string; type: TrackerField["type"]; max: string; options: string };

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

let draftId = 0;
const toDraft = (f: TrackerField): FieldDraft => ({
  id: ++draftId,
  key: f.key,
  label: f.label,
  type: f.type,
  max: f.max != null ? String(f.max) : "",
  options: (f.options ?? []).join(", "),
});

function Form({ tracker, onDone }: { tracker?: Tracker; onDone: (saved?: Tracker, archived?: boolean) => void }) {
  const [name, setName] = useState(tracker?.name ?? "");
  const [kind, setKind] = useState<TrackerKind>(tracker?.kind ?? "count");
  const [unit, setUnit] = useState(tracker?.unit ?? "");
  const [scaleMax, setScaleMax] = useState(String(tracker?.scaleMax ?? 10));
  const [target, setTarget] = useState(tracker?.target != null ? String(tracker.target) : "");
  const [period, setPeriod] = useState<TargetPeriod>(tracker?.targetPeriod ?? "week");
  const [fields, setFields] = useState<FieldDraft[]>(() => (tracker?.fields ?? []).map(toDraft));
  const [armed, setArmed] = useState(false);
  const { busy, error, run, setError } = useAsync();

  const hasUnit = kind === "count" || kind === "number";
  const hasTarget = kind !== "scale" && kind !== "text";
  const patch = (id: number, p: Partial<FieldDraft>) => setFields((fs) => fs.map((f) => (f.id === id ? { ...f, ...p } : f)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Give the tracker a name.");
      return;
    }
    const used = new Set<string>();
    const outFields: TrackerField[] = [];
    for (const d of fields) {
      const label = d.label.trim();
      if (!label) continue;
      let key = d.key || slug(label) || "field";
      while (used.has(key)) key += "_2";
      used.add(key);
      const f: TrackerField = { key, label, type: d.type };
      if (d.type === "scale") {
        f.min = 1;
        f.max = Math.min(10, Math.max(2, num(d.max) ?? 5));
      }
      if (d.type === "choice") {
        f.options = d.options
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean);
        if (f.options.length < 2) {
          setError(`Give "${label}" at least two choices, separated by commas.`);
          return;
        }
      }
      outFields.push(f);
    }
    const t = hasTarget ? num(target) : undefined;
    let saved: Tracker | undefined;
    const ok = await run(async () => {
      saved = await callTool<Tracker>("save_tracker", {
        key: tracker?.key,
        name: name.trim(),
        description: tracker?.description ?? undefined,
        kind,
        unit: hasUnit ? unit.trim() || undefined : undefined,
        scaleMax: kind === "scale" ? Math.min(10, Math.max(2, Math.round(num(scaleMax) ?? 10))) : undefined,
        fields: outFields,
        target: t && t > 0 ? t : undefined,
        targetPeriod: t && t > 0 ? period : undefined,
        icon: tracker?.icon ?? undefined,
      });
    });
    if (ok) onDone(saved);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Reading" autoComplete="off" />
      <SelectField
        label="Kind"
        value={kind}
        onChange={(v) => setKind(v as TrackerKind)}
        options={KINDS}
        disabled={Boolean(tracker)}
        hint={tracker ? "The kind is fixed once you have entries." : KINDS.find((k) => k.value === kind)?.hint}
      />
      {hasUnit ? (
        <Input label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder={kind === "count" ? "glasses" : "kg"} autoComplete="off" />
      ) : null}
      {kind === "scale" ? (
        <Input label="Scale goes up to" inputMode="numeric" value={scaleMax} onChange={(e) => setScaleMax(e.target.value)} hint="Between 2 and 10." />
      ) : null}
      {hasTarget ? (
        <div className="grid grid-cols-2 items-start gap-3">
          <Input label="Target (optional)" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={kind === "duration" ? "150" : "7"} />
          <SelectField label="Period" value={period} onChange={(v) => setPeriod(v as TargetPeriod)} options={PERIODS} />
        </div>
      ) : null}

      <div className="flex flex-col gap-3 border-t-2 border-hairline pt-5">
        <div>
          <p className="label-caps text-ink">Extra fields</p>
          <p className="text-sm text-ink-muted">Optional details to record each time, like a Bristol type.</p>
        </div>
        {fields.map((f) => (
          <div key={f.id} className="flex flex-col gap-3 border-b border-hairline pb-4">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Input label="Field name" value={f.label} onChange={(e) => patch(f.id, { label: e.target.value })} autoComplete="off" />
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${f.label || "field"}`}
                onClick={() => setFields((fs) => fs.filter((x) => x.id !== f.id))}
              >
                <X className="size-5" aria-hidden />
              </Button>
            </div>
            <SelectField label="Type" value={f.type} onChange={(v) => patch(f.id, { type: v as FieldDraft["type"] })} options={FIELD_TYPES} />
            {f.type === "scale" ? (
              <Input label="Goes up to" inputMode="numeric" value={f.max} placeholder="5" onChange={(e) => patch(f.id, { max: e.target.value })} />
            ) : null}
            {f.type === "choice" ? (
              <Input label="Choices" value={f.options} placeholder="Morning, Evening" onChange={(e) => patch(f.id, { options: e.target.value })} hint="Separate with commas." />
            ) : null}
          </div>
        ))}
        <div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setFields((fs) => [...fs, { id: ++draftId, key: "", label: "", type: "scale", max: "5", options: "" }])}
          >
            <Plus className="size-4" aria-hidden />
            Add field
          </Button>
        </div>
      </div>

      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Button type="submit" size="lg" loading={busy}>
          {tracker ? "Save tracker" : "Create tracker"}
        </Button>
        {tracker ? (
          armed ? (
            <div className="flex items-center gap-2">
              <Button
                variant="danger"
                loading={busy}
                onClick={async () => {
                  if (await run(() => callTool("archive_tracker", { tracker: tracker.key }))) onDone(undefined, true);
                }}
              >
                Confirm archive
              </Button>
              <Button variant="ghost" onClick={() => setArmed(false)} disabled={busy}>
                Keep
              </Button>
            </div>
          ) : (
            <Button variant="ghost" onClick={() => setArmed(true)} disabled={busy}>
              Archive
            </Button>
          )
        ) : null}
      </div>
      {tracker ? <p className="-mt-2 text-sm text-ink-muted">Archiving hides the tracker and keeps its entries. Ask the assistant to bring it back.</p> : null}
    </form>
  );
}

/** Create (no `tracker`) or edit a tracker. */
export function TrackerSheet({
  open,
  onClose,
  tracker,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  tracker?: Tracker;
  onSaved: (saved?: Tracker, archived?: boolean) => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose} title={tracker ? "Edit tracker" : "New tracker"}>
      <Form
        tracker={tracker}
        onDone={(saved, archived) => {
          onSaved(saved, archived);
          onClose();
        }}
      />
    </FormSheet>
  );
}
