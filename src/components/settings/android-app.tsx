"use client";

import { BatteryCharging, Bell, Download, HeartPulse, Navigation, RefreshCw, Smartphone } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button, Card, Chip } from "@/components/ui";
import { callTool } from "@/lib/api-client";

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
  // Added in 0.2.0; absent on older builds.
  activityGranted?: boolean;
  backgroundLocationGranted?: boolean;
  detecting?: boolean;
  queuedSegments?: number;
  lastSegment?: { type: string; end: string | null } | null;
  batteryUnrestricted?: boolean;
  // Added in 0.3.0; absent on older builds.
  updateAvailable?: { versionName: string; notes: string } | null;
  canInstallPackages?: boolean;
  updating?: boolean;
  updateError?: string | null;
  notificationsGranted?: boolean;
};

type Bridge = {
  setToken(token: string): void;
  status(): string;
  syncNow(): void;
  openHealthPermissions(): void;
  openActivityPermissions?(): void;
  openBatterySettings?(): void;
  checkForUpdate?(): void;
  installUpdate?(): void;
  openNotificationPermission?(): void;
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

const SEGMENT_NAME: Record<string, string> = { walk: "Walk", run: "Run", ride: "Ride", vehicle: "Vehicle" };

function Line({ ok, label, value }: { ok: boolean; label: string; value: string }) {
  return (
    <li className="flex items-center justify-between gap-3 border-b border-hairline py-2 last:border-b-0">
      <span>{label}</span>
      <span className={ok ? "font-bold" : "text-ink-muted"}>{value}</span>
    </li>
  );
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
  const [notifyDetected, setNotifyDetected] = useState<boolean | null>(null);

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

  // Look for a newer build once when Settings opens, and read the server-side notification setting.
  useEffect(() => {
    if (!inApp) return;
    window.TrkrAndroid?.checkForUpdate?.();
    let cancelled = false;
    callTool<{ notifyDetected?: boolean }>("get_app_settings", {})
      .then((s) => {
        if (!cancelled) setNotifyDetected(Boolean(s.notifyDetected));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [inApp]);

  async function toggleNotify() {
    const next = !notifyDetected;
    setNotifyDetected(next);
    try {
      await callTool("save_app_settings", { notifyDetected: next });
      if (next && status && status.notificationsGranted === false) window.TrkrAndroid?.openNotificationPermission?.();
      setNote(null);
    } catch (e) {
      setNotifyDetected(!next);
      setNote(e instanceof Error ? e.message : "Could not save the setting.");
    }
  }

  function update() {
    window.TrkrAndroid?.installUpdate?.();
    setNote("Downloading the update. Android may ask you to confirm.");
    window.setTimeout(refresh, 600);
  }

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

  function enableDetection() {
    window.TrkrAndroid?.openActivityPermissions?.();
    setNote(null);
    window.setTimeout(refresh, 1500);
  }

  function battery() {
    window.TrkrAndroid?.openBatterySettings?.();
    setNote(null);
    window.setTimeout(refresh, 1500);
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
              {window.TrkrAndroid?.installUpdate ? (
                <ul className="flex flex-col">
                  <Line
                    ok={!status.updateAvailable}
                    label="Update"
                    value={status.updateAvailable ? `${status.updateAvailable.versionName} available` : "Up to date"}
                  />
                </ul>
              ) : null}
              {status.updateAvailable ? (
                <div className="flex flex-col gap-2">
                  {status.updateAvailable.notes ? (
                    <p className="text-sm text-ink-muted">{status.updateAvailable.notes}</p>
                  ) : null}
                  {status.canInstallPackages === false ? (
                    <p className="text-sm text-ink-muted">
                      Android needs your OK once: Update opens the setting, allow it, then tap Update again.
                    </p>
                  ) : null}
                  {status.updateError ? <p className="text-sm text-ink-muted">{status.updateError}</p> : null}
                  <div>
                    <Button onClick={update} disabled={status.updating}>
                      <Download className="size-5" aria-hidden />
                      {status.updating ? "Updating" : `Update to ${status.updateAvailable.versionName}`}
                    </Button>
                  </div>
                </div>
              ) : null}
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
          <div className="flex flex-col gap-4 border-t-2 border-hairline pt-5">
            <div>
              <h3 className="font-display text-xl font-bold tracking-tight">Detection</h3>
              <p className="mt-1 max-w-prose text-ink-muted">
                The phone notices walks, runs and rides on its own and adds them as activities. Set Home and Office in
                Places to tag commutes.
              </p>
            </div>
            {status && window.TrkrAndroid?.openActivityPermissions ? (
              <ul className="flex flex-col">
                <Line
                  ok={Boolean(status.activityGranted)}
                  label="Physical activity"
                  value={status.activityGranted ? "Allowed" : "Not allowed"}
                />
                <Line
                  ok={Boolean(status.backgroundLocationGranted)}
                  label="Location all the time"
                  value={status.backgroundLocationGranted ? "Allowed" : "Not allowed"}
                />
                <Line
                  ok={Boolean(status.batteryUnrestricted)}
                  label="Battery unrestricted"
                  value={status.batteryUnrestricted ? "Yes" : "No"}
                />
                <Line ok={Boolean(status.detecting)} label="Detecting" value={status.detecting ? "On" : "Off"} />
                <Line
                  ok={(status.queuedSegments ?? 0) === 0}
                  label="Waiting to upload"
                  value={`${status.queuedSegments ?? 0} ${status.queuedSegments === 1 ? "segment" : "segments"}`}
                />
                <Line
                  ok={Boolean(status.lastSegment)}
                  label="Last detected"
                  value={
                    status.lastSegment
                      ? `${SEGMENT_NAME[status.lastSegment.type] ?? status.lastSegment.type}${
                          status.lastSegment.end ? `, ${ago(status.lastSegment.end)}` : ""
                        }`
                      : "Nothing yet"
                  }
                />
              </ul>
            ) : status ? (
              <p className="text-ink-muted">This app version has no activity detection. Install the latest trkr.apk.</p>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <Button
                variant={status?.detecting && status?.backgroundLocationGranted ? "secondary" : "primary"}
                onClick={enableDetection}
              >
                <Navigation className="size-5" aria-hidden />
                Enable detection
              </Button>
              <Button variant={status?.batteryUnrestricted ? "secondary" : "primary"} onClick={battery}>
                <BatteryCharging className="size-5" aria-hidden />
                Battery: allow background
              </Button>
            </div>
            {status && window.TrkrAndroid?.openNotificationPermission ? (
              <ul className="flex flex-col">
                <Line
                  ok={Boolean(status.notificationsGranted)}
                  label="Notification permission"
                  value={status.notificationsGranted ? "Allowed" : "Not allowed"}
                />
              </ul>
            ) : null}
            {window.TrkrAndroid?.openNotificationPermission ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant={notifyDetected ? "secondary" : "primary"}
                  onClick={toggleNotify}
                  disabled={notifyDetected === null}
                  role="switch"
                  aria-checked={Boolean(notifyDetected)}
                >
                  <Bell className="size-5" aria-hidden />
                  Notifications for detected activity: {notifyDetected === null ? "..." : notifyDetected ? "On" : "Off"}
                </Button>
                {status && !status.notificationsGranted ? (
                  <Button variant="secondary" onClick={() => window.TrkrAndroid?.openNotificationPermission?.()}>
                    Allow notifications
                  </Button>
                ) : null}
              </div>
            ) : null}
            <p className="text-sm text-ink-muted">
              On OnePlus and Oppo phones, allowing background battery use keeps detection running with the screen off.
            </p>
          </div>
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
