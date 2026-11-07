import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inArray, sql } from "drizzle-orm";
import { db, pg, schema } from "../src/db";
import { MIN_WALK_CADENCE } from "../src/lib/tools/movement";

// Finds phone-detected "walks" that were really pottering (the phone stayed in WALKING for an
// hour or more with a few hundred steps), the same rule movement_ingest now applies at the door.
// Also finds phone walks that duplicate another phone walk over the same stretch.
//
// Dry run by default: prints the rows and writes a JSON backup. --apply deletes them after
// writing the backup, so they can be re-inserted from the file if needed.
//
//   pnpm tsx --env-file=.env.local scripts/cleanup-phone-walks.ts            (prod, dry run)
//   pnpm tsx --env-file=.env.local scripts/cleanup-phone-walks.ts --apply

const APPLY = process.argv.includes("--apply");
const BACKUP_DIR = join(process.cwd(), "backups");

async function main() {
  const rows = await db.execute<{ id: string; started_at: string; minutes: number; steps: number | null; cadence: number | null; reason: string }>(sql`
    with w as (
      select id, started_at, ended_at, duration_s, raw,
        (raw->>'steps')::float as steps,
        nullif((raw->>'distanceM')::float, 0) as dist
      from activities
      where source = 'phone' and type = 'walk' and duration_s > 0
    ),
    pottering as (
      select id, 'low cadence' as reason from w
      where (steps is not null and steps / (duration_s / 60.0) < ${MIN_WALK_CADENCE})
         or (steps is null and dist is not null and dist / 1000 / (duration_s / 3600.0) < 1.5)
    ),
    real as (select * from w where id not in (select id from pottering)),
    dupes as (
      -- of two overlapping real walks, the one with fewer steps
      select a.id, 'duplicate of another phone walk' as reason
      from real a join real b on a.id <> b.id
        and a.started_at < coalesce(b.ended_at, b.started_at) and b.started_at < coalesce(a.ended_at, a.started_at)
        and (coalesce(a.steps, 0) < coalesce(b.steps, 0) or (coalesce(a.steps, 0) = coalesce(b.steps, 0) and a.id > b.id))
    ),
    bad as (select id, min(reason) as reason from (select * from pottering union all select * from dupes) x group by id)
    select w.id, w.started_at, round(w.duration_s / 60.0) as minutes, w.steps,
      round((w.steps / (w.duration_s / 60.0))::numeric, 1) as cadence, bad.reason
    from w join bad using (id) order by w.started_at`);
  const list = [...rows];
  const hours = list.reduce((s, r) => s + Number(r.minutes), 0) / 60;
  for (const r of list) console.log(`${new Date(r.started_at).toISOString().slice(0, 16)}  ${String(r.minutes).padStart(4)} min  ${String(r.steps ?? "-").padStart(5)} steps  ${String(r.cadence ?? "-").padStart(5)}/min  ${r.reason}`);
  console.log(`\n${list.length} phone walks, ${hours.toFixed(1)} h.`);
  if (!list.length) return;

  const full = await db.select().from(schema.activities).where(inArray(schema.activities.id, list.map((r) => r.id)));
  mkdirSync(BACKUP_DIR, { recursive: true });
  const file = join(BACKUP_DIR, `phone-walks-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(full, null, 2));
  console.log(`Backup: ${file}`);

  if (!APPLY) {
    console.log("Dry run. Pass --apply to delete them.");
    return;
  }
  const deleted = await db.delete(schema.activities).where(inArray(schema.activities.id, list.map((r) => r.id))).returning({ id: schema.activities.id });
  console.log(`Deleted ${deleted.length}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pg.end());
