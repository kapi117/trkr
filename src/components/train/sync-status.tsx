"use client";

import { Check, CloudOff, RefreshCw } from "lucide-react";
import { getOutbox, useOnline, useOutbox } from "@/lib/offline/sync";

const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;

/** One quiet line under the session header: synced, syncing, or saved on this phone. */
export function SyncStatus() {
  const { pending, syncing, blocked, rejected } = useOutbox();
  const online = useOnline();
  const offline = !online || blocked === "network";

  let icon = <Check className="size-4" aria-hidden />;
  let text: React.ReactNode = "Synced";
  if (blocked === "auth") {
    icon = <CloudOff className="size-4" aria-hidden />;
    text = (
      <>
        {changes(pending)} saved on this phone.{" "}
        <a
          href={`/login?next=${encodeURIComponent(typeof location === "undefined" ? "/train" : location.pathname)}`}
          className="font-bold text-ink underline underline-offset-4"
        >
          Sign in again
        </a>{" "}
        to sync.
      </>
    );
  } else if (pending && offline) {
    icon = <CloudOff className="size-4" aria-hidden />;
    text = `Offline, ${changes(pending)} saved on this phone`;
  } else if (pending) {
    icon = <RefreshCw className={syncing ? "size-4 motion-safe:animate-spin" : "size-4"} aria-hidden />;
    text = `Syncing ${changes(pending)}`;
  } else if (offline) {
    icon = <CloudOff className="size-4" aria-hidden />;
    text = "Offline. Sets you log are saved on this phone";
  }

  return (
    <div className="flex flex-col gap-1 text-sm text-ink-muted">
      <p role="status" className="flex items-center gap-1.5">
        {icon}
        <span>{text}</span>
      </p>
      {rejected.length ? (
        <p className="text-ink">
          {rejected.length === 1 ? "1 change was not accepted" : `${rejected.length} changes were not accepted`}:{" "}
          {rejected[rejected.length - 1].message}{" "}
          <button type="button" className="min-h-8 font-bold underline underline-offset-4" onClick={() => getOutbox().dismissRejected()}>
            OK
          </button>
        </p>
      ) : null}
    </div>
  );
}
