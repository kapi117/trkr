"use client";

import { ArrowLeft, ScanBarcode, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Chip, Input } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { num } from "@/components/log/format";
import type { MealItem } from "@/components/today/types";
import { macroLine } from "./macros";

/** One search_foods hit: nutrition per 100 g plus a typical portion. */
export type FoodHit = {
  key: string;
  source: "custom" | "generic" | "off";
  barcode: string | null;
  name: string;
  brand: string | null;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  servingG: number | null;
  servingLabel: string | null;
  dozen: Record<string, number>;
  saved: boolean;
  useCount: number;
};

/** A meal item picked from the database; `food` is the key log_meal resolves. */
export type PickedItem = MealItem & { food: string };

const r1 = (n: number) => Math.round(n * 10) / 10;

export function scaleHit(h: FoodHit, grams: number): PickedItem {
  const k = grams / 100;
  const s = (v: number | null) => (v == null ? undefined : r1(v * k));
  const dozen: Record<string, number> = {};
  for (const [key, v] of Object.entries(h.dozen ?? {})) if (v > 0) dozen[key] = Math.round(v * k * 100) / 100;
  return {
    food: h.key,
    name: h.brand ? `${h.name} (${h.brand})` : h.name,
    quantity: r1(grams),
    unit: "g",
    calories: h.kcal == null ? undefined : Math.round(h.kcal * k),
    proteinG: s(h.proteinG),
    carbsG: s(h.carbsG),
    fatG: s(h.fatG),
    fiberG: s(h.fiberG),
    dozen,
  };
}

const SOURCE_LABEL: Record<FoodHit["source"], string> = { custom: "Yours", generic: "Whole food", off: "Product" };

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;
const detectorCtor = () => (typeof window !== "undefined" ? (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector : undefined);

/**
 * Search the user's foods, whole foods and Open Food Facts; pick one, set the amount, add it.
 * Barcodes: type the digits, or scan where the browser supports it.
 */
export function FoodSearch({ onAdd, onClose }: { onAdd: (item: PickedItem) => void; onClose?: () => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<FoodHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [picked, setPicked] = useState<FoodHit | null>(null);
  const [scanning, setScanning] = useState(false);
  // Rendered only after a tap opens the sheet, so the browser check is safe here
  const [canScan] = useState(() => !!detectorCtor() && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia);
  const seq = useRef(0);

  // The most used foods before anything is typed, then debounced search
  useEffect(() => {
    const q = query.trim();
    const mine = ++seq.current;
    const t = setTimeout(
      async () => {
        setLoading(true);
        setError(null);
        try {
          const args = /^\d{8,14}$/.test(q) ? { barcode: q } : { query: q, limit: 20 };
          const res = await callTool<{ hits: FoodHit[]; productsError: string | null }>("search_foods", args);
          if (mine !== seq.current) return;
          setHits(res.hits);
          setNote(res.productsError);
        } catch (e) {
          if (mine === seq.current) setError(e instanceof Error ? e.message : "Search failed.");
        } finally {
          if (mine === seq.current) setLoading(false);
        }
      },
      q ? 450 : 0,
    );
    return () => clearTimeout(t);
  }, [query]);

  if (picked) {
    return (
      <AmountStep
        hit={picked}
        onBack={() => setPicked(null)}
        onAdd={(item) => {
          onAdd(item);
          setPicked(null);
          setQuery("");
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end gap-2">
        <div className="relative min-w-0 flex-1">
          <Input
            label="Search foods"
            hideLabel
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="Oats, chickpeas, Oatly, or a barcode"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-11"
          />
          <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-muted" aria-hidden />
        </div>
        {canScan ? (
          <Button variant="secondary" size="icon" aria-label="Scan a barcode" onClick={() => setScanning(true)}>
            <ScanBarcode className="size-6" aria-hidden />
          </Button>
        ) : null}
        {onClose ? (
          <Button variant="ghost" size="icon" aria-label="Close food search" onClick={onClose}>
            <X className="size-6" aria-hidden />
          </Button>
        ) : null}
      </div>

      {scanning ? (
        <Scanner
          onCode={(code) => {
            setScanning(false);
            setQuery(code);
          }}
          onCancel={() => setScanning(false)}
        />
      ) : null}

      <p className="text-sm text-ink-muted" aria-live="polite">
        {loading ? "Searching..." : !query.trim() ? (hits.length ? "Your most used foods" : "Type a food or a barcode.") : hits.length ? null : "Nothing found. Try fewer words, or ask the assistant to save it as your own food."}
      </p>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
      {note ? <p className="text-sm text-ink-muted">Products unavailable right now: {note}</p> : null}

      <ul className="flex max-h-[50vh] flex-col divide-y divide-hairline overflow-y-auto border-y-2 border-line">
        {hits.map((h) => (
          <li key={h.key}>
            <button
              type="button"
              onClick={() => setPicked(h)}
              className="flex min-h-14 w-full items-center gap-3 py-2.5 text-left transition-colors duration-150 hover:bg-sunken active:bg-sunken"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{h.name}</span>
                <span className="block truncate text-sm text-ink-muted">
                  {[h.brand, h.kcal != null ? `${Math.round(h.kcal)} kcal/100 g` : null, h.proteinG != null ? `${r1(h.proteinG)} g protein` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Chip className="min-h-6 shrink-0 px-2 text-xs" selected={h.saved}>
                {h.saved ? "Yours" : SOURCE_LABEL[h.source]}
              </Chip>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-ink-muted">Products from Open Food Facts (open data, ODbL). Values are per 100 g.</p>
    </div>
  );
}

function AmountStep({ hit, onBack, onAdd }: { hit: FoodHit; onBack: () => void; onAdd: (item: PickedItem) => void }) {
  const [grams, setGrams] = useState(String(hit.servingG ?? 100));
  const g = num(grams) ?? 0;
  const item = scaleHit(hit, g);
  const presets = [
    hit.servingG ? { label: `${hit.servingLabel ?? "1 portion"} (${r1(hit.servingG)} g)`, g: hit.servingG } : null,
    hit.servingG ? { label: `2 portions (${r1(hit.servingG * 2)} g)`, g: hit.servingG * 2 } : null,
    { label: "100 g", g: 100 },
  ].filter((p): p is { label: string; g: number } => !!p);
  const servings = Object.entries(item.dozen ?? {})
    .map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`)
    .join(", ");

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className="flex min-h-10 items-center gap-2 self-start font-bold underline-offset-4 hover:underline">
        <ArrowLeft className="size-5" aria-hidden />
        Back to results
      </button>
      <div>
        <p className="font-display text-xl font-extrabold leading-tight">{hit.name}</p>
        {hit.brand ? <p className="text-ink-muted">{hit.brand}</p> : null}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Amount">
        {presets.map((p) => (
          <Chip key={p.label} selected={Math.abs(g - p.g) < 0.05} onClick={() => setGrams(String(r1(p.g)))}>
            {p.label}
          </Chip>
        ))}
      </div>
      <Input label="Amount (g)" inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} />
      <p className="text-sm">
        <span className="font-bold">{macroLine(item) || "No nutrition data for this food"}</span>
        {servings ? <span className="block text-ink-muted">Daily Dozen: {servings}</span> : null}
      </p>
      <Button size="lg" disabled={g <= 0} onClick={() => onAdd(item)}>
        Add to meal
      </Button>
    </div>
  );
}

function Scanner({ onCode, onCancel }: { onCode: (code: string) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const found = useRef(onCode);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    found.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const Ctor = detectorCtor();
    (async () => {
      try {
        if (!Ctor) throw new Error("Scanning is not supported here. Type the barcode digits instead.");
        const detector = new Ctor({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const codes = await detector.detect(video.current);
            if (codes[0]?.rawValue) return found.current(codes[0].rawValue);
          } catch {
            /* keep trying on the next frame */
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not open the camera.");
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="flex flex-col gap-2 rounded-md border-2 border-line bg-surface p-3">
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : (
        <video ref={video} muted playsInline className="aspect-video w-full rounded-sm bg-ink object-cover" aria-label="Camera view for scanning a barcode" />
      )}
      <Button variant="secondary" size="sm" onClick={onCancel} className="self-start">
        Cancel scan
      </Button>
    </div>
  );
}
