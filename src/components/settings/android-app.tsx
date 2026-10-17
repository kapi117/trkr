"use client";

import { Download, HeartPulse, RefreshCw, Smartphone } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button, Card, Chip } from "@/components/ui";

type BridgeStatus = {
  connected: boolean;
  hcAvailable: boolean;
  permissionsGranted: boolean;
  backgroundGranted: boolean;
  historyGranted: boolean;
  lastSyncAt: string | null;
  lastResult: string | null;
  syncing?: boolean;
  version: string;
};

type Bridge = {
  setToken(token: string): void;
  status(): string;
  syncNow(): void;
  openHealthPermissions(): void;
};

declare global {
  interface Window {
    TrkrAndroid?: Bridge;
  }
}

const POLL_MS = 4000;

function readStatus(): BridgeStatus | null {
  try {
    const raw = window.TrkrAndroid?.status();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BridgeStatus>;
    return typeof parsed.version === "string" ? (parsed as BridgeStatus) : null;
  } catch {
    return null;
  }
}

function ago(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function AndroidApp({ apiToken }: { apiToken?: string }) {
  // null on the server and during hydration, so the first client render matches the server.
  const inApp = useSyncExternalStore(
    () => () => {},
    () => Boolean(window.TrkrAndroid),
    () => null,
  );
  const mode = inApp === null ? "checking" : inApp ? "app" : "browser";
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (!window.TrkrAndroid) return;
    setStatus(readStatus());
  }, []);

  useEffect(() => {
    if (!inApp) return;
    const first = window.setTimeout(refresh, 0);
    const id = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [inApp, refresh]);

  function connect() {
    if (!apiToken) {
      setNote("This server has no TRKR_API_TOKEN set, so there is nothing to give the phone.");
      return;
    }
    window.TrkrAndroid?.setToken(apiToken);
    setNote("Phone connected. Allow Health Connect next, then sync.");
    window.setTimeout(refresh, 300);
  }

  function permissions() {
    window.TrkrAndroid?.openHealthPermissions();
    setNote(null);
  }

  function sync() {
    window.TrkrAndroid?.syncNow();
    setNote("Sync started.");
    window.setTimeout(refresh, 600);
  }

  return (
    <section aria-labelledby="android-h">
      <h2 id="android-h" className="font-display text-2xl font-extrabold tracking-tight">
        Android app
      </h2>
      <p className="mt-1 max-w-prose text-ink-muted">
        The same trkr in a native shell that also reads Health Connect in the background, so Garmin, Caliber and Samsung
        Health data arrives without opening anything.
      </p>

      {mode === "checking" ? null : mode === "app" ? (
        <Card className="mt-4 flex flex-col gap-5">
          {status ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Chip selected={status.connected}>{status.connected ? "Connected" : "Not connected"}</Chip>
                <Chip selected={status.permissionsGranted}>
                  {!status.hcAvailable
                    ? "Health Connect unavailable"
                    : status.permissionsGranted
                      ? "Health Connect allowed"
                      : "Health Connect needs permission"}
                </Chip>
                <Chip selected={status.backgroundGranted}>
                  {status.backgroundGranted ? "Background on" : "Background off"}
                </Chip>
                <Chip selected={status.historyGranted}>{status.historyGranted ? "History on" : "History off"}</Chip>
              </div>
              <div className="flex flex-col gap-1">
                <p className="text-ink-muted">
                  {status.syncing
                    ? "Syncing now."
                    : status.lastSyncAt
                      ? `Last sync ${ago(status.lastSyncAt)}.`
                      : "No sync yet."}
                </p>
                {status.lastResult ? <p className="text-sm text-ink-muted">{status.lastResult}</p> : null}
                <p className="text-sm text-ink-muted">App version {status.version}</p>
              </div>
            </>
          ) : (
            <p className="text-ink-muted">Reading app status.</p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button variant={status?.connected ? "secondary" : "primary"} onClick={connect}>
              <Smartphone className="size-5" aria-hidden />
              Connect this phone
            </Button>
            <Button variant="secondary" onClick={permissions}>
              <HeartPulse className="size-5" aria-hidden />
              Health Connect permissions
            </Button>
            <Button variant="secondary" onClick={sync} disabled={!status?.connected}>
              <RefreshCw className="size-5" aria-hidden />
              Sync now
            </Button>
          </div>
          <p className="min-h-5 text-sm text-ink-muted" aria-live="polite">
            {note}
          </p>
        </Card>
      ) : (
        <Card className="mt-4 flex flex-col gap-5">
          <ol className="flex flex-col gap-3 pl-5 marker:font-bold">
            <li className="list-decimal">Download the app below. If Chrome blocks it, allow Chrome to install unknown apps.</li>
            <li className="list-decimal">Open the downloaded file and tap Install.</li>
            <li className="list-decimal">
              Open trkr, sign in, come back to this Settings page inside the app and tap Connect this phone.
            </li>
          </ol>
          <div>
            <a
              href="/trkr.apk"
              download
              className="nb-press inline-flex min-h-12 items-center justify-center gap-2 rounded-pill border-2 border-line bg-strength px-5 font-display text-base leading-none font-bold whitespace-nowrap text-on-accent shadow-nb select-none hover:bg-[color-mix(in_oklab,var(--strength),white_30%)]"
            >
              <Download className="size-5" aria-hidden />
              Download trkr.apk
            </a>
          </div>
        </Card>
      )}
    </section>
  );
}
