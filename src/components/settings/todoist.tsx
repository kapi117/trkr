"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { callTool } from "@/lib/api-client";
import { Button, Card, Chip, Skeleton } from "@/components/ui";

type Status = {
  configured: boolean;
  connected: boolean;
  problem: string | null;
  projectName: string;
  lastSyncAt: string | null;
  lastError: string | null;
};

type Summary = {
  imported: number;
  pushed: number;
  pulledChanges: number;
  pushedChanges: number;
  deletedLocal: number;
  deletedRemote: number;
  moved: number;
};

function ago(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

function describe(s: Summary) {
  const parts = [
    s.imported && `${s.imported} imported`,
    s.pushed && `${s.pushed} sent`,
    s.pulledChanges + s.pushedChanges && `${s.pulledChanges + s.pushedChanges} updated`,
    s.deletedLocal + s.deletedRemote && `${s.deletedLocal + s.deletedRemote} removed`,
    s.moved && `${s.moved} moved`,
  ].filter(Boolean);
  return parts.length ? `Synced: ${parts.join(", ")}.` : "Synced. Already up to date.";
}

/** Day plan mirror: status plus a manual sync for today. */
export function Todoist() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await callTool<Status>("todoist_status", {}));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Todoist status.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void load();
  }, [load]);

  async function sync() {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      setNote(describe(await callTool<Summary>("todoist_sync", {})));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sync failed.");
    } finally {
      setBusy(false);
      void load();
    }
  }

  return (
    <section aria-labelledby="todoist-h">
      <h2 id="todoist-h" className="font-display text-2xl font-extrabold tracking-tight">
        Todoist
      </h2>
      <p className="mt-1 max-w-prose text-ink-muted">
        Your day plan and Todoist tasks due that day stay in step both ways. New plan items go to a Todoist project called{" "}
        {status?.projectName ?? "trkr"}.
      </p>
      <Card className="mt-4 flex flex-col gap-5">
        {!status ? (
          error ? null : <Skeleton className="h-10" />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Chip selected={status.connected}>{status.connected ? "Connected" : "Not connected"}</Chip>
              <p className="text-ink-muted">
                {status.lastSyncAt ? `Last sync ${ago(status.lastSyncAt)}.` : "No sync yet."}
              </p>
            </div>
            {!status.configured ? (
              <p className="text-ink-muted">
                Set <code className="font-mono text-sm">TODOIST_API_TOKEN</code> to your Todoist API token and redeploy.
              </p>
            ) : status.problem ? (
              <p role="alert" className="font-medium text-danger">
                {status.problem}
              </p>
            ) : null}
            {status.lastError ? (
              <p role="alert" className="font-medium text-danger">
                Last error: {status.lastError}
              </p>
            ) : null}
          </>
        )}
        {error ? (
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
        ) : null}
        {note ? <p role="status">{note}</p> : null}
        <div>
          <Button variant="secondary" onClick={sync} loading={busy} disabled={status ? !status.configured : true}>
            <RefreshCw className="size-5" aria-hidden />
            Sync now
          </Button>
        </div>
      </Card>
    </section>
  );
}
