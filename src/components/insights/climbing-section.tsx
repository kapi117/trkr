import { Mountain } from "lucide-react";
import { Card, EmptyState, Stat } from "@/components/ui";
import { formatDuration } from "@/components/log/format";

type Send = { grade: string; system: string; flash?: boolean } | null;

export type ClimbingData = {
  range: { from: string; to: string };
  sessions: number;
  totalMinutes: number;
  climbsLogged: number;
  sends: number;
  flashes: number;
  hardestSend: { boulder: Send; roped: Send };
  pyramid: {
    boulder: { grade: string; system: string; sends: number }[];
    roped: { grade: string; system: string; sends: number }[];
  };
};

function Pyramid({ title, rows }: { title: string; rows: ClimbingData["pyramid"]["boulder"] }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.sends));
  return (
    <div>
      <h3 className="label-caps mb-3">{title}</h3>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={`${r.system}-${r.grade}`} className="flex items-center gap-3">
            <span className="w-14 shrink-0 font-display font-extrabold">{r.grade}</span>
            <span className="h-6 min-w-0 flex-1">
              <span
                className="block h-full rounded-sm border-2 border-line bg-climb"
                style={{ width: `${Math.max(8, (r.sends / max) * 100)}%` }}
              />
            </span>
            <span className="w-14 shrink-0 text-right text-sm tabular-nums text-ink-muted">
              {r.sends} {r.sends === 1 ? "send" : "sends"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ClimbingSection({ data }: { data: ClimbingData }) {
  const hard = data.hardestSend;
  return (
    <section aria-labelledby="climb-h">
      <h2 id="climb-h" className="font-display text-2xl font-extrabold tracking-tight">
        Climbing
      </h2>
      <p className="mt-1 text-ink-muted">The last 30 days, sends only. Flashes are sends on the first try.</p>
      {data.sessions === 0 ? (
        <EmptyState
          className="mt-4"
          kind="climb"
          title="No climbing in the last 30 days"
          description="Tell the assistant about a session with grades, like two V4s and a V5 attempt, and the pyramid fills in."
        />
      ) : (
        <Card className="mt-4 flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
            <Stat label="Sessions" kind="climb" value={data.sessions} />
            <Stat label="Time" value={formatDuration(data.totalMinutes * 60) || "0m"} />
            <Stat label="Sends" value={data.sends} unit={`of ${data.climbsLogged}`} />
            <Stat label="Flashes" value={data.flashes} />
          </div>
          {hard.boulder || hard.roped ? (
            <p className="flex flex-wrap items-center gap-2 border-t-2 border-hairline pt-4 font-medium">
              <Mountain className="size-5" aria-hidden />
              Hardest send:
              {hard.boulder ? <strong>{hard.boulder.grade} boulder{hard.boulder.flash ? " (flash)" : ""}</strong> : null}
              {hard.roped ? <strong>{hard.roped.grade} roped{hard.roped.flash ? " (flash)" : ""}</strong> : null}
            </p>
          ) : null}
          <div className="flex flex-col gap-6 border-t-2 border-hairline pt-6">
            <Pyramid title="Boulder sends by grade" rows={data.pyramid.boulder} />
            <Pyramid title="Roped sends by grade" rows={data.pyramid.roped} />
            {!data.pyramid.boulder.length && !data.pyramid.roped.length ? (
              <p className="text-ink-muted">No sends logged yet in this period.</p>
            ) : null}
          </div>
        </Card>
      )}
    </section>
  );
}
