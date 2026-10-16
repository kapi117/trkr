"use client";

import { Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, Card, Chip, EmptyState, Input, Textarea } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { DeleteButton, FormError, FormSheet } from "@/components/log/fields";
import { num } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";

export type Supplement = {
  id: string;
  name: string;
  dose: number | null;
  unit: string | null;
  timing: string | null;
  reason: string | null;
  evidence: string | null;
  active: boolean;
  notes: string | null;
};

export function Supplements({ initial }: { initial: Supplement[] }) {
  const [items, setItems] = useState(initial);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Supplement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function reload() {
    try {
      setItems(await callTool<Supplement[]>("list_supplements", { activeOnly: false }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not refresh supplements.");
    }
  }

  async function toggle(s: Supplement) {
    setBusyId(s.id);
    setError(null);
    try {
      await callTool("save_supplement", { id: s.id, active: !s.active });
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update that supplement.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-labelledby="supp-h">
      <div className="flex items-center justify-between gap-3">
        <h2 id="supp-h" className="font-display text-2xl font-extrabold tracking-tight">
          Supplements
        </h2>
        <Button
          variant="secondary"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus className="size-5" aria-hidden />
          Add
        </Button>
      </div>
      <p className="mt-1 text-ink-muted">Your stack and why each item is in it. Stopping one keeps its history.</p>
      {error ? (
        <p role="alert" className="mt-2 font-medium text-danger">
          {error}
        </p>
      ) : null}
      {items.length === 0 ? (
        <EmptyState className="mt-4" title="No supplements" description="Add what you take, with the reason, or ask the assistant to set up the stack." />
      ) : (
        <Card className="mt-4 divide-y divide-hairline py-1">
          {items.map((s) => (
            <div key={s.id} className="flex flex-col gap-2 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-lg font-bold leading-6">{s.name}</p>
                  <p className="text-sm text-ink-muted">
                    {[s.dose != null ? `${s.dose}${s.unit ? ` ${s.unit}` : ""}` : "", s.timing].filter(Boolean).join(" · ") || "No dose set"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Chip selected={s.active} onClick={() => void toggle(s)}>
                    {busyId === s.id ? "Saving" : s.active ? "Active" : "Stopped"}
                  </Chip>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${s.name}`}
                    onClick={() => {
                      setEditing(s);
                      setOpen(true);
                    }}
                  >
                    <Pencil className="size-5" aria-hidden />
                  </Button>
                </div>
              </div>
              {s.reason ? <p>{s.reason}</p> : null}
              {s.evidence ? (
                <details>
                  <summary className="inline-flex min-h-12 cursor-pointer items-center text-sm font-bold underline underline-offset-4">
                    Evidence
                  </summary>
                  <p className="max-w-prose text-sm text-ink-muted">{s.evidence}</p>
                </details>
              ) : null}
            </div>
          ))}
        </Card>
      )}
      <FormSheet open={open} onClose={() => setOpen(false)} title={editing ? "Edit supplement" : "Add supplement"}>
        <SupplementForm
          item={editing ?? undefined}
          onDone={() => {
            setOpen(false);
            void reload();
          }}
        />
      </FormSheet>
    </section>
  );
}

function SupplementForm({ item, onDone }: { item?: Supplement; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [dose, setDose] = useState(item?.dose != null ? String(item.dose) : "");
  const [unit, setUnit] = useState(item?.unit ?? "");
  const [timing, setTiming] = useState(item?.timing ?? "");
  const [reason, setReason] = useState(item?.reason ?? "");
  const [evidence, setEvidence] = useState(item?.evidence ?? "");
  const { busy, error, run, setError } = useAsync();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Give the supplement a name.");
      return;
    }
    const ok = await run(() =>
      callTool("save_supplement", {
        id: item?.id,
        name: name.trim(),
        dose: num(dose),
        unit: unit.trim() || undefined,
        timing: timing.trim() || undefined,
        reason: reason.trim() || undefined,
        evidence: evidence.trim() || undefined,
      }),
    );
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Vitamin B12" required />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Dose" inputMode="decimal" value={dose} onChange={(e) => setDose(e.target.value)} />
        <Input label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="mcg" autoCapitalize="none" />
      </div>
      <Input label="When" value={timing} onChange={(e) => setTiming(e.target.value)} placeholder="Morning with breakfast" />
      <Textarea label="Why" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      <Textarea label="Evidence" rows={3} value={evidence} onChange={(e) => setEvidence(e.target.value)} />
      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button type="submit" size="lg" loading={busy}>
          Save supplement
        </Button>
        {item ? (
          <DeleteButton
            busy={busy}
            label="Delete for good"
            onConfirm={async () => {
              if (await run(() => callTool("delete_supplement", { id: item.id }))) onDone();
            }}
          />
        ) : null}
      </div>
    </form>
  );
}
