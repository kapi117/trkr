import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { AndroidApp } from "@/components/settings/android-app";
import { CopyField } from "@/components/settings/copy-field";
import { Places } from "@/components/settings/places";
import { SignOutButton } from "@/components/settings/sign-out";
import { Todoist } from "@/components/settings/todoist";
import { Supplements, type Supplement } from "@/components/settings/supplements";
import { NutritionTargetsSettings } from "@/components/settings/nutrition";
import type { NutritionTargets } from "@/components/food/macros";
import { serverTool } from "@/components/today/server";
import { Button, Card, Chip, PageHeader, Skeleton } from "@/components/ui";
import { ThemeSettings } from "@/components/settings/theme";
import { TZ } from "@/lib/time";

export const metadata: Metadata = { title: "Settings" };

type GarminStatus = {
  connected: boolean;
  lastSyncAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  counts: { activities: number; sleep: number; metrics: number };
};

const fmtWhen = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));

function ago(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="font-display text-2xl font-extrabold tracking-tight">
      {children}
    </h2>
  );
}

async function SettingsData() {
  const [garmin, supplements, nutrition, h] = await Promise.all([
    serverTool<GarminStatus>("garmin_status", {}),
    serverTool<Supplement[]>("list_supplements", { activeOnly: false }),
    serverTool<NutritionTargets>("get_nutrition_targets", {}),
    headers(),
  ]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.|\[::1\])/.test(host) ? "http" : "https");
  const origin = `${proto}://${host}`;
  const secret = process.env.TRKR_MCP_PATH_SECRET;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());

  return (
    <div className="flex flex-col gap-12">
      <section aria-labelledby="garmin-h">
        <H2 id="garmin-h">Garmin</H2>
        <Card className="mt-4 flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-3">
            <Chip selected={garmin.connected}>{garmin.connected ? "Connected" : "Not connected"}</Chip>
            {garmin.lastSyncAt ? (
              <p className="text-ink-muted">
                Last sync {fmtWhen(garmin.lastSyncAt)} ({ago(garmin.lastSyncAt)})
                {garmin.lastStatus ? `, ${garmin.lastStatus}` : ""}
              </p>
            ) : (
              <p className="text-ink-muted">No sync yet.</p>
            )}
          </div>
          {garmin.lastError ? (
            <p role="alert" className="font-medium text-danger">
              Last error: {garmin.lastError}
            </p>
          ) : null}
          <p className="text-ink-muted">
            {garmin.counts.activities} activities, {garmin.counts.sleep} nights and {garmin.counts.metrics} measurements
            from Garmin so far.
          </p>
          <div className="border-t-2 border-hairline pt-5">
            <CopyField
              label="Morning command"
              value="uv run scripts/garmin/login.py"
              hint="Run it from the repo on your laptop when Garmin stops syncing. It signs in and stores a fresh session; sync then runs by itself."
            />
          </div>
        </Card>
      </section>

      <section aria-labelledby="agent-h">
        <H2 id="agent-h">Agent access</H2>
        <p className="mt-1 max-w-prose text-ink-muted">
          Every screen uses the same tools an agent can call. Authenticate scripts and agents with the header{" "}
          <code className="font-mono text-sm">Authorization: Bearer $TRKR_API_TOKEN</code>.
        </p>
        <Card className="mt-4 flex flex-col gap-6">
          <CopyField label="REST base URL" value={`${origin}/api/v1/tools`} hint="POST /api/v1/tools/{name} with a JSON body." />
          <CopyField label="OpenAPI" value={`${origin}/api/v1/openapi.json`} />
          <CopyField label="MCP URL (header auth)" value={`${origin}/api/mcp`} hint="For agents that can send an Authorization header." />
          {secret ? (
            <CopyField
              label="Claude app connector URL"
              value={`${origin}/api/mcp/${secret}`}
              hint="Paste into the custom connector in the Claude app. The secret is part of the path, so keep this page to yourself."
            />
          ) : (
            <div className="flex flex-col gap-2">
              <p className="label-caps">Claude app connector URL</p>
              <p className="text-ink-muted">
                Set <code className="font-mono text-sm">TRKR_MCP_PATH_SECRET</code> to get a connector URL of the form{" "}
                <code className="font-mono text-sm break-all">{origin}/api/mcp/&lt;TRKR_MCP_PATH_SECRET&gt;</code>.
              </p>
            </div>
          )}
        </Card>
      </section>

      <NutritionTargetsSettings initial={nutrition} />

      <Supplements initial={supplements} />

      <Todoist />

      <Places />

      <AndroidApp apiToken={process.env.TRKR_API_TOKEN} />

      <section aria-labelledby="tz-h">
        <H2 id="tz-h">Timezone</H2>
        <p className="mt-2 text-ink-muted">
          Days start and end in <strong className="text-ink">{TZ}</strong>, where it is {now} now. Set TRKR_TZ to change it.
        </p>
      </section>

      <section aria-labelledby="session-h">
        <H2 id="session-h">Session</H2>
        <div className="mt-4">
          <SignOutButton />
        </div>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Settings" />
      <Button href="/track" variant="secondary" className="mb-6 w-full justify-between">
        Trackers and reminders
        <span aria-hidden>→</span>
      </Button>
      <div className="mb-6">
        <ThemeSettings />
      </div>
      <Suspense
        fallback={
          <div className="flex flex-col gap-4">
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-48" />
            <Skeleton className="h-64" />
          </div>
        }
      >
        <SettingsData />
      </Suspense>
    </>
  );
}
