"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";

/** A value you paste elsewhere: shown in full, one 48px copy button. */
export function CopyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="label-caps">{label}</p>
      <div className="flex items-stretch gap-2">
        <code className="min-w-0 flex-1 rounded-md border-2 border-line bg-sunken px-3 py-3 font-mono text-sm break-all">{value}</code>
        <Button variant="secondary" size="icon" onClick={copy} aria-label={`Copy ${label}`}>
          {copied ? <Check className="size-5" aria-hidden /> : <Copy className="size-5" aria-hidden />}
        </Button>
      </div>
      <p className="min-h-5 text-sm text-ink-muted" aria-live="polite">
        {copied ? "Copied." : failed ? "Copy failed. Select the text and copy it by hand." : hint}
      </p>
    </div>
  );
}
