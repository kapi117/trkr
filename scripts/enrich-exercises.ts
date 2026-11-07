/* eslint-disable @typescript-eslint/no-explicit-any -- wger API payloads are untyped JSON */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { db, pg, schema } from "../src/db";

// Fills exercises.video_url, exercises.image_url and exercises.media_credit from the
// public wger.de API (https://wger.de/api/v2/, media is CC-BY-SA or similar, so the
// credit is stored and shown next to the media).
//
// Scope: curated exercises (purpose set) plus any exercise with no images. Pass --all
// to cover the whole library. Matching is by exact normalised name (or a wger alias, or
// the small MANUAL map below). A wrong picture is worse than none, so no fuzzy matching.
//
// Re-runnable: rows with no match are left untouched, rows are only written when the
// values change. The wger catalogue is cached in data/exercises/wger-exerciseinfo.json.
//
//   pnpm tsx --env-file=.env.development.local scripts/enrich-exercises.ts
//   pnpm tsx --env-file=.env.development.local scripts/enrich-exercises.ts --dry
//   flags: --dry (print only), --refresh (refetch wger), --all (whole library)

const API = "https://wger.de/api/v2";
const ENGLISH = 2;
const CACHE = join(process.cwd(), "data/exercises/wger-exerciseinfo.json");
// Videos are 1080p phone clips, many of them HEVC .MOV files of 30 to 400 MB. Only
// small H.264 clips are usable on mobile data, so anything else is skipped.
const MAX_VIDEO_BYTES = 20 * 1024 * 1024;

const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry");
const REFRESH = args.has("--refresh");
const ALL = args.has("--all");

type License = { short: string; url: string | null };
type WgerImage = { url: string; isMain: boolean; ai: boolean; license: string; author: string };
type WgerVideo = {
  url: string;
  isMain: boolean;
  size: number;
  codec: string;
  license: string;
  author: string;
};
type WgerExercise = {
  id: number;
  name: string;
  aliases: string[];
  license: string;
  author: string;
  images: WgerImage[];
  videos: WgerVideo[];
};

const LICENSES: Record<number, License> = {
  1: { short: "CC-BY-SA 3", url: "https://creativecommons.org/licenses/by-sa/3.0/" },
  2: { short: "CC-BY-SA 4", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
  3: { short: "CC0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
  4: { short: "CC-BY 4", url: "https://creativecommons.org/licenses/by/4.0/" },
  5: { short: "ODbL", url: "https://opendatacommons.org/licenses/odbl/" },
};
const licName = (id: number | null | undefined) => (id ? (LICENSES[id]?.short ?? `license ${id}`) : "CC-BY-SA");

// Our slug to the exact wger exercise name, for the few where the names differ but the
// movement is the same. Add entries only after looking at the wger page.
const MANUAL: Record<string, string> = {
  "barbell-bench-press-medium-grip": "Bench Press",
  "dumbbell-bench-press": "Benchpress Dumbbells",
  "dips-triceps-version": "Dips",
  "incline-dumbbell-press": "Incline Bench Press - Dumbbell",
  "barbell-incline-bench-press-medium-grip": "Incline Bench Press - Barbell",
  // Custom exercises from guidance.json
  "chest-supported-machine-row": "Seated Row (Machine)",
  "cable-lateral-raise": "Cable Lateral Raises (Single Arm)",
  "bulgarian-split-squat": "Bulgarian Squat with Dumbbells",
  "assisted-pull-up-machine": "Pull Ups on Machine",
  "assisted-dip-machine": "Triceps Dips (Assisted)",
  "single-leg-romanian-deadlift": "Single Leg RDL",
  "machine-pullover": "Pullover Machine",
  "glute-kickback-machine": "Glute Kickback (Machine)",
  "cable-y-raise": "Cross-Body Cable Y-Raise",
};

const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string): Promise<any> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "trkr-enrich/1.0 (personal app)" } });
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      await sleep(1500 * attempt);
      continue;
    }
    throw new Error(`${res.status} ${url}`);
  }
  throw new Error(`Gave up on ${url}`);
}

async function fetchWger(): Promise<WgerExercise[]> {
  const out: WgerExercise[] = [];
  let url: string | null = `${API}/exerciseinfo/?language=${ENGLISH}&limit=100&format=json`;
  while (url) {
    const page: any = await getJson(url);
    for (const r of page.results) {
      const en = r.translations.find((t: any) => t.language === ENGLISH);
      if (!en) continue;
      out.push({
        id: r.id,
        name: en.name,
        aliases: (en.aliases ?? []).map((a: any) => (typeof a === "string" ? a : a.alias)).filter(Boolean),
        license: r.license?.short_name ?? "CC-BY-SA 4",
        author: r.license_author ?? "",
        images: (r.images ?? []).map((i: any) => ({
          url: i.image,
          isMain: !!i.is_main,
          ai: !!i.is_ai_generated,
          license: licName(i.license),
          author: i.license_author ?? "",
        })),
        videos: (r.videos ?? []).map((v: any) => ({
          url: v.video,
          isMain: !!v.is_main,
          size: v.size ?? 0,
          codec: v.codec ?? "",
          license: licName(v.license),
          author: v.license_author ?? "",
        })),
      });
    }
    url = page.next ? String(page.next).replace(/^http:/, "https:") : null;
    process.stdout.write(`\rFetched ${out.length} wger exercises`);
    await sleep(350);
  }
  process.stdout.write("\n");
  return out;
}

async function loadWger() {
  if (!REFRESH && existsSync(CACHE)) return JSON.parse(readFileSync(CACHE, "utf8")) as WgerExercise[];
  const data = await fetchWger();
  writeFileSync(CACHE, JSON.stringify(data));
  return data;
}

function creditFor(parts: { license: string; author: string }[]) {
  const seen = new Set<string>();
  const text: string[] = [];
  for (const p of parts) {
    const k = `${p.author}|${p.license}`;
    if (seen.has(k)) continue;
    seen.add(k);
    text.push(`${p.author || "wger contributors"} (${p.license})`);
  }
  return `wger.de, ${text.join(", ")}`;
}

async function main() {
  const wger = await loadWger();
  const byKey = new Map<string, WgerExercise[]>();
  const add = (k: string, w: WgerExercise) => {
    if (!k) return;
    const list = byKey.get(k) ?? [];
    if (!list.includes(w)) list.push(w);
    byKey.set(k, list);
  };
  for (const w of wger) {
    add(compact(w.name), w);
    for (const a of w.aliases) add(compact(a), w);
  }

  const rows = await db
    .select()
    .from(schema.exercises)
    .where(ALL ? undefined : sql`${schema.exercises.purpose} is not null or cardinality(${schema.exercises.images}) = 0`);

  let matched = 0;
  let withVideo = 0;
  let withImage = 0;
  let written = 0;
  const unmatched: string[] = [];

  for (const ex of rows) {
    const manual = MANUAL[ex.slug];
    const candidates = manual ? (byKey.get(compact(manual)) ?? []) : (byKey.get(compact(ex.name)) ?? []);
    // Prefer the candidate with the most useful media when several share a name
    const w = [...candidates].sort((a, b) => b.videos.length + b.images.length - (a.videos.length + a.images.length))[0];
    if (!w) {
      unmatched.push(ex.name);
      continue;
    }
    matched++;

    const credit: { license: string; author: string }[] = [];

    const video = w.videos
      .filter((v) => /264|avc/i.test(v.codec) && v.size > 0 && v.size <= MAX_VIDEO_BYTES)
      .sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.size - b.size)[0];
    let videoUrl = ex.videoUrl;
    if (video) {
      videoUrl = video.url;
      credit.push({ license: video.license, author: video.author || w.author });
      withVideo++;
    }

    // Images only fill gaps: free-exercise-db photos stay the primary images
    let imageUrl = ex.imageUrl;
    if (ex.images.length === 0) {
      const img = [...w.images].sort((a, b) => Number(a.ai) - Number(b.ai) || Number(b.isMain) - Number(a.isMain))[0];
      if (img) {
        imageUrl = img.url;
        credit.push({ license: img.license, author: img.author || w.author });
        withImage++;
      }
    }

    if (videoUrl === ex.videoUrl && imageUrl === ex.imageUrl) continue;
    const mediaCredit = creditFor(credit);
    console.log(`${ex.name}: ${videoUrl && videoUrl !== ex.videoUrl ? "video " : ""}${imageUrl && imageUrl !== ex.imageUrl ? "image " : ""}(${mediaCredit})`);
    if (DRY) continue;
    await db
      .update(schema.exercises)
      .set({ videoUrl, imageUrl, mediaCredit })
      .where(eq(schema.exercises.id, ex.id));
    written++;
  }

  console.log(
    `\n${rows.length} exercises in scope, ${matched} matched in wger (${wger.length} wger exercises), ${withVideo} with a usable video, ${withImage} gap-filling images, ${DRY ? "0 (dry run)" : written} rows written.`,
  );
  const needMedia = unmatched.filter((n) => rows.find((r) => r.name === n && r.images.length === 0));
  if (needMedia.length) console.log(`No wger match and no image: ${needMedia.join(", ")}`);
  if (process.env.VERBOSE) console.log(`Unmatched: ${unmatched.join(", ")}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pg.end());
