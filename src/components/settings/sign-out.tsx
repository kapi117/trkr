"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function out() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error();
      window.location.assign("/login");
    } catch {
      setError("Could not sign out. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="secondary" onClick={out} loading={busy}>
        <LogOut className="size-5" aria-hidden />
        Sign out
      </Button>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
