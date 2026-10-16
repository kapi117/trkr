"""Shared Garmin -> trkr sync code.

Used by scripts/garmin/login.py, scripts/garmin/sync.py (local, uv) and
api/garmin/sync.py (Vercel cron). Standard library only, except `garminconnect`
which is imported lazily so the mapping code can be tested on its own.

Unofficial API, against Garmin ToS, may break. See docs/GARMIN.md.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

ENV_FILE = Path(os.environ.get("TRKR_ENV_FILE", "~/.config/trkr/env")).expanduser()

DEFAULT_COMMUTE = {
    "enabled": True,
    "weekdays": [1, 2, 3, 4, 5],  # 1 = Monday ... 7 = Sunday
    "windows": [{"from": "06:00", "to": "10:00"}, {"from": "16:00", "to": "20:00"}],
    "maxMinutes": 60,
    "types": ["ride"],
}


# ---------- Config and HTTP ----------


def load_env_file(path: Path = ENV_FILE) -> dict[str, str]:
    out: dict[str, str] = {}
    try:
        for line in path.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if line.startswith("export "):
                k = k[len("export ") :]
            out[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return out


def get_setting(name: str, default: str | None = None) -> str | None:
    return os.environ.get(name) or load_env_file().get(name) or default


def trkr_url() -> str:
    url = get_setting("TRKR_URL")
    if not url and os.environ.get("VERCEL_PROJECT_PRODUCTION_URL"):
        url = "https://" + os.environ["VERCEL_PROJECT_PRODUCTION_URL"]
    if not url:
        raise SystemExit("TRKR_URL is not set (env var or ~/.config/trkr/env)")
    return url.rstrip("/")


class TrkrError(Exception):
    pass


class Trkr:
    """Minimal client for POST /api/v1/tools/{name}."""

    def __init__(self, base_url: str | None = None, token: str | None = None):
        self.base_url = (base_url or trkr_url()).rstrip("/")
        self.token = token or get_setting("TRKR_API_TOKEN")
        if not self.token:
            raise SystemExit("TRKR_API_TOKEN is not set (env var or ~/.config/trkr/env)")

    def call(self, tool: str, body: dict[str, Any] | None = None, retries: int = 2) -> Any:
        req = urllib.request.Request(
            f"{self.base_url}/api/v1/tools/{tool}",
            data=json.dumps(body or {}).encode(),
            method="POST",
            headers={
                "authorization": f"Bearer {self.token}",
                "content-type": "application/json",
                "user-agent": "trkr-garmin/1",
            },
        )
        last: Exception | None = None
        for attempt in range(retries + 1):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    return json.loads(r.read())["data"]
            except urllib.error.HTTPError as e:
                detail = e.read().decode(errors="replace")[:500]
                last = TrkrError(f"{tool}: HTTP {e.code} {detail}")
                if e.code < 500:
                    break
            except (urllib.error.URLError, TimeoutError) as e:
                last = TrkrError(f"{tool}: {e}")
            time.sleep(1.5 * (attempt + 1))
        raise last or TrkrError(tool)


# ---------- Mapping: Garmin payloads -> trkr rows ----------

# Ordered: first match wins. Matches against Garmin activityType.typeKey.
TYPE_RULES: list[tuple[tuple[str, ...], str]] = [
    (("bouldering", "climbing", "mountaineering"), "climb"),
    (("run", "treadmill", "jog"), "run"),
    (("cycling", "biking", "bike", "ride", "cyclocross", "bmx"), "ride"),
    (("strength", "weight_training", "weightlifting", "hiit", "crossfit", "functional"), "strength"),
    (("hiking",), "hike"),
    (("walking", "walk"), "walk"),
    (("swim",), "swim"),
    (("yoga",), "yoga"),
    (("pilates", "stretch", "flexibility", "breathwork", "mobility", "meditation"), "mobility"),
    (
        ("tennis", "padel", "squash", "badminton", "pickleball", "soccer", "football", "basketball",
         "volleyball", "golf", "table_tennis", "ultimate", "rugby", "hockey", "cricket", "baseball", "skiing", "snowboard"),
        "sport",
    ),
]


def map_type(type_key: str | None) -> str:
    key = (type_key or "").lower()
    for needles, mapped in TYPE_RULES:
        if any(n in key for n in needles):
            return mapped
    return "other"


def _num(v: Any) -> float | None:
    if isinstance(v, bool) or v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f == f else None


def _parse_dt(s: Any) -> datetime | None:
    if not isinstance(s, str) or not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00").replace(" ", "T", 1))
    except ValueError:
        return None


def _ms_to_iso(ms: Any) -> str | None:
    n = _num(ms)
    if n is None or n <= 0:
        return None
    return datetime.fromtimestamp(n / 1000, tz=timezone.utc).isoformat()


def _hhmm(s: str) -> int:
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def is_commute(mapped_type: str, type_key: str, local_start: datetime | None, duration_s: float | None, cfg: dict[str, Any]) -> bool:
    """Weekday ride that starts inside a commute window and is short. Configurable."""
    c = {**DEFAULT_COMMUTE, **(cfg or {})}
    if not c.get("enabled") or local_start is None or duration_s is None:
        return False
    if mapped_type not in c["types"]:
        return False
    if any(w in (type_key or "").lower() for w in ("indoor", "virtual", "trainer", "spin")):
        return False
    if local_start.isoweekday() not in c["weekdays"]:
        return False
    if duration_s >= float(c["maxMinutes"]) * 60:
        return False
    minutes = local_start.hour * 60 + local_start.minute
    return any(_hhmm(w["from"]) <= minutes < _hhmm(w["to"]) for w in c["windows"])


def map_activity(a: dict[str, Any], cfg: dict[str, Any] | None = None) -> dict[str, Any] | None:
    aid = a.get("activityId")
    gmt = _parse_dt(a.get("startTimeGMT"))
    if aid is None or gmt is None:
        return None
    if gmt.tzinfo is None:
        gmt = gmt.replace(tzinfo=timezone.utc)
    type_key = (a.get("activityType") or {}).get("typeKey")
    mapped = map_type(type_key)
    duration = _num(a.get("duration"))
    row: dict[str, Any] = {
        "externalId": str(aid),
        "type": mapped,
        "title": a.get("activityName"),
        "startedAt": gmt.isoformat(),
        "durationS": duration,
        "distanceM": _num(a.get("distance")),
        "elevationGainM": _num(a.get("elevationGain")),
        "avgHr": _num(a.get("averageHR")),
        "maxHr": _num(a.get("maxHR")),
        "calories": _num(a.get("calories")),
        "isCommute": is_commute(mapped, type_key or "", _parse_dt(a.get("startTimeLocal")), duration, (cfg or {}).get("commute", {})),
        "raw": a,
    }
    return {k: v for k, v in row.items() if v is not None}


def slim(raw: dict[str, Any], max_list: int = 50) -> dict[str, Any]:
    """Drop big time-series arrays (minute-level movement, HR, ...) from a raw payload."""
    return {k: v for k, v in raw.items() if not (isinstance(v, list) and len(v) > max_list)}


def map_sleep(data: dict[str, Any] | None) -> dict[str, Any] | None:
    dto = (data or {}).get("dailySleepDTO") or {}
    total = _num(dto.get("sleepTimeSeconds"))
    day = dto.get("calendarDate")
    if not total or not day:
        return None
    scores = dto.get("sleepScores") or {}
    row = {
        "date": day,
        "bedtime": _ms_to_iso(dto.get("sleepStartTimestampGMT")),
        "wakeTime": _ms_to_iso(dto.get("sleepEndTimestampGMT")),
        "durationS": total,
        "deepS": _num(dto.get("deepSleepSeconds")),
        "lightS": _num(dto.get("lightSleepSeconds")),
        "remS": _num(dto.get("remSleepSeconds")),
        "awakeS": _num(dto.get("awakeSleepSeconds")),
        "score": _num((scores.get("overall") or {}).get("value")),
        "avgHrv": _num(data.get("avgOvernightHrv")),
        "restingHr": _num(data.get("restingHeartRate")),
        "respiration": _num(dto.get("averageRespirationValue")),
        "raw": slim(data),
    }
    return {k: v for k, v in row.items() if v is not None}


def _noon(day: str, tz: ZoneInfo) -> str:
    y, m, d = (int(x) for x in day.split("-"))
    return datetime(y, m, d, 12, 0, tzinfo=tz).isoformat()


def _metric(kind: str, day: str, value: Any, unit: str | None, tz: ZoneInfo, raw: Any = None, suffix: str | None = None) -> dict[str, Any] | None:
    v = _num(value)
    if v is None:
        return None
    row: dict[str, Any] = {
        "externalId": f"garmin:{kind}:{suffix or day}",
        "kind": kind,
        "value": v,
        "recordedAt": _noon(day, tz),
    }
    if unit:
        row["unit"] = unit
    if raw is not None:
        row["raw"] = raw
    return row


def map_daily_metrics(day: str, summary: dict[str, Any] | None, hrv: dict[str, Any] | None, max_metrics: Any, tz: ZoneInfo) -> list[dict[str, Any]]:
    """Daily metrics for one calendar day from the user summary, HRV and VO2 max payloads."""
    out: list[dict[str, Any] | None] = []
    s = summary or {}
    out.append(_metric("resting_hr", day, s.get("restingHeartRate"), "bpm", tz))
    out.append(_metric("steps", day, s.get("totalSteps"), "steps", tz))
    stress = _num(s.get("averageStressLevel"))
    if stress is not None and stress >= 0:  # Garmin uses -1/-2 for "no data"
        out.append(_metric("stress", day, stress, "score", tz))
    bb = _num(s.get("bodyBatteryHighestValue"))
    if bb is not None:
        out.append(
            _metric(
                "body_battery", day, bb, "score", tz,
                raw={k: s.get(k) for k in ("bodyBatteryHighestValue", "bodyBatteryLowestValue", "bodyBatteryMostRecentValue", "bodyBatteryChargedValue", "bodyBatteryDrainedValue") if k in s},
            )
        )
    hs = (hrv or {}).get("hrvSummary") or {}
    out.append(_metric("hrv", day, hs.get("lastNightAvg"), "ms", tz, raw=hs or None))
    entries = max_metrics if isinstance(max_metrics, list) else ([max_metrics] if isinstance(max_metrics, dict) else [])
    for e in entries:
        g = (e or {}).get("generic") or {}
        v = g.get("vo2MaxPreciseValue") if g.get("vo2MaxPreciseValue") is not None else g.get("vo2MaxValue")
        # Only on the day Garmin recorded the value, so unchanged days don't add rows
        if v is not None and (g.get("calendarDate") or day) == day:
            out.append(_metric("vo2max", day, v, "ml/kg/min", tz, raw=e))
            break
    return [m for m in out if m]


def map_weights(data: dict[str, Any] | None, tz: ZoneInfo) -> list[dict[str, Any]]:
    """Weigh-ins (Garmin stores grams) from get_weigh_ins()."""
    d = data or {}
    entries: list[dict[str, Any]] = []
    for day in d.get("dailyWeightSummaries") or []:
        entries.extend(day.get("allWeightMetrics") or ([day["latestWeight"]] if day.get("latestWeight") else []))
    entries.extend(d.get("dateWeightList") or [])
    out, seen = [], set()
    for e in entries:
        grams = _num(e.get("weight"))
        ts = e.get("timestampGMT") or e.get("date")
        if not grams or ts is None:
            continue
        pk = e.get("samplePk") or ts
        if pk in seen:
            continue
        seen.add(pk)
        out.append(
            {
                "externalId": f"garmin:weight:{pk}",
                "kind": "weight",
                "value": round(grams / 1000, 2),
                "unit": "kg",
                "recordedAt": _ms_to_iso(ts) or _noon(str(e.get("calendarDate")), tz),
                "raw": e,
            }
        )
    return out


# ---------- Fixture-backed fake client (offline testing, no Garmin login) ----------


class FixtureGarmin:
    """Mimics the subset of garminconnect.Garmin used by the sync, from JSON files.

    Date-keyed files (sleep.json, hrv.json, stats.json, max_metrics.json) map
    'YYYY-MM-DD' to a payload. activities.json and weigh_ins.json are raw payloads.
    """

    def __init__(self, directory: str):
        self.dir = Path(directory)

    def _load(self, name: str, default: Any = None) -> Any:
        p = self.dir / name
        return json.loads(p.read_text()) if p.exists() else default

    def get_activities_by_date(self, start: str, end: str | None = None, **_: Any) -> list[dict[str, Any]]:
        return [
            a for a in self._load("activities.json", [])
            if start <= str(a.get("startTimeLocal", ""))[:10] <= (end or start)
        ]

    def get_sleep_data(self, d: str) -> Any:
        return self._load("sleep.json", {}).get(d)

    def get_hrv_data(self, d: str) -> Any:
        return self._load("hrv.json", {}).get(d)

    def get_user_summary(self, d: str) -> Any:
        return self._load("stats.json", {}).get(d)

    def get_max_metrics(self, d: str) -> Any:
        return self._load("max_metrics.json", {}).get(d)

    def get_weigh_ins(self, start: str, end: str) -> Any:
        return self._load("weigh_ins.json", {})


# ---------- Pull ----------


@dataclass
class Pulled:
    activities: list[dict[str, Any]] = field(default_factory=list)
    sleep: list[dict[str, Any]] = field(default_factory=list)
    metrics: list[dict[str, Any]] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    calls: int = 0


class FatalGarminError(Exception):
    """Stop the whole run (rate limited, auth expired mid-run)."""


def local_tz() -> ZoneInfo:
    return ZoneInfo(get_setting("TRKR_TZ", "Europe/London") or "Europe/London")


def pull(g: Any, days: int, cfg: dict[str, Any], tz: ZoneInfo, log=print) -> Pulled:
    """Fetch the last `days` local days (today included) and map them to trkr rows."""
    from_exc = _garmin_exceptions()
    p = Pulled()
    today = date.fromisoformat(os.environ["TRKR_TODAY"]) if os.environ.get("TRKR_TODAY") else datetime.now(tz).date()
    day_list = [(today - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
    start, end = day_list[0], day_list[-1]

    def attempt(label: str, fn):
        p.calls += 1
        try:
            return fn()
        except from_exc["auth"]:
            raise
        except from_exc["rate"] as e:
            raise FatalGarminError(f"rate limited by Garmin ({label}): {e}") from e
        except Exception as e:  # one failing endpoint must not sink the run
            p.errors.append(f"{label}: {type(e).__name__}: {str(e)[:200]}")
            log(f"  warn {label}: {type(e).__name__}: {str(e)[:120]}")
            return None

    acts = attempt("activities", lambda: g.get_activities_by_date(start, end))
    for a in acts or []:
        m = map_activity(a, cfg)
        if m:
            p.activities.append(m)

    for d in day_list:
        sl = map_sleep(attempt(f"sleep {d}", lambda: g.get_sleep_data(d)))
        if sl:
            p.sleep.append(sl)
        summary = attempt(f"summary {d}", lambda: g.get_user_summary(d))
        hrv = attempt(f"hrv {d}", lambda: g.get_hrv_data(d))
        vo2 = attempt(f"vo2max {d}", lambda: g.get_max_metrics(d))
        p.metrics.extend(map_daily_metrics(d, summary, hrv, vo2, tz))

    p.metrics.extend(map_weights(attempt("weight", lambda: g.get_weigh_ins(start, end)), tz))
    # A sleep payload for 'today' can repeat the previous call's date; keep one per date
    p.sleep = list({s["date"]: s for s in p.sleep}.values())
    return p


def _garmin_exceptions() -> dict[str, Any]:
    try:
        from garminconnect import GarminConnectAuthenticationError, GarminConnectTooManyRequestsError

        return {"auth": GarminConnectAuthenticationError, "rate": GarminConnectTooManyRequestsError}
    except ImportError:  # fixtures mode without the library installed

        class _Never(Exception):
            pass

        return {"auth": _Never, "rate": _Never}


# ---------- Orchestration ----------


def chunks(items: list[Any], n: int):
    for i in range(0, len(items), n):
        yield items[i : i + n]


@dataclass
class SyncResult:
    status: str  # ok | partial | error | reauth_required
    error: str | None = None
    summary: dict[str, Any] = field(default_factory=dict)


def run_sync(days: int = 3, dry_run: bool = False, fixtures: str | None = None, verbose: bool = False, record: bool = True, log=print) -> SyncResult:
    tz = local_tz()
    trkr = None
    cfg: dict[str, Any] = {}
    tokens: str | None = None

    try:
        trkr = Trkr()
        stored = trkr.call("garmin_get_tokens")
        tokens, cfg = stored.get("tokens"), stored.get("config") or {}
    except (TrkrError, SystemExit) as e:
        if not (dry_run and fixtures):
            msg = f"cannot reach trkr: {e}"
            log(msg)
            return SyncResult("error", msg)
        log(f"note: trkr unreachable ({e}); using default config")

    def finish(r: SyncResult) -> SyncResult:
        if record and not dry_run and not fixtures and trkr:
            try:
                trkr.call("garmin_record_sync", {"status": r.status, **({"error": r.error} if r.error else {})})
            except TrkrError as e:
                log(f"could not record sync status: {e}")
        return r

    if fixtures:
        g: Any = FixtureGarmin(fixtures)
        started_tokens = None
    else:
        if not tokens:
            return finish(SyncResult("reauth_required", "No Garmin tokens stored. Run: uv run scripts/garmin/login.py"))
        from garminconnect import (
            Garmin,
            GarminConnectAuthenticationError,
            GarminConnectConnectionError,
            GarminConnectTooManyRequestsError,
        )

        g = Garmin()
        try:
            g.login(tokens)  # inline token JSON: resumes the session, no password
        except GarminConnectAuthenticationError as e:
            return finish(SyncResult("reauth_required", f"Garmin rejected or blocked the saved session ({str(e)[:200]}). Run login.py again."))
        except GarminConnectTooManyRequestsError as e:
            return finish(SyncResult("error", f"Garmin rate limited the login: {e}"))
        except GarminConnectConnectionError as e:
            return finish(SyncResult("error", f"Garmin login failed (possibly blocked from this network): {str(e)[:300]}"))
        started_tokens = tokens
        started_tokens = _save_if_changed(trkr, g, started_tokens, log)

    try:
        pulled = pull(g, days, cfg, tz, log=log)
    except FatalGarminError as e:
        _save_if_changed(trkr, g, started_tokens, log) if not fixtures else None
        return finish(SyncResult("error", str(e)))
    except Exception as e:
        if type(e).__name__ == "GarminConnectAuthenticationError":
            return finish(SyncResult("reauth_required", f"Garmin auth failed during sync: {str(e)[:200]}. Run login.py again."))
        return finish(SyncResult("error", f"{type(e).__name__}: {str(e)[:300]}"))

    if not fixtures:
        _save_if_changed(trkr, g, started_tokens, log)

    summary = {
        "days": days,
        "activities": len(pulled.activities),
        "sleep": len(pulled.sleep),
        "metrics": len(pulled.metrics),
        "apiCalls": pulled.calls,
        "warnings": pulled.errors,
    }

    if dry_run:
        log("dry run: nothing pushed")
        if verbose:
            for name, rows in (("activities", pulled.activities), ("sleep", pulled.sleep), ("metrics", pulled.metrics)):
                log(f"--- {name} ---")
                for r in rows:
                    log(json.dumps({k: v for k, v in r.items() if k != "raw"}, default=str))
        return SyncResult("ok", None, {**summary, "dryRun": True, "rows": {"activities": pulled.activities, "sleep": pulled.sleep, "metrics": pulled.metrics}})

    assert trkr is not None
    results: dict[str, Any] = {}
    try:
        for name, tool, key, rows, size in (
            ("activities", "garmin_upsert_activities", "activities", pulled.activities, 25),
            ("sleep", "garmin_upsert_sleep", "nights", pulled.sleep, 50),
            ("metrics", "garmin_upsert_metrics", "metrics", pulled.metrics, 200),
        ):
            agg = {"received": 0, "inserted": 0, "updated": 0}
            for part in chunks(rows, size):
                r = trkr.call(tool, {key: part})
                for k in agg:
                    agg[k] += r.get(k, 0)
            results[name] = agg
    except TrkrError as e:
        return finish(SyncResult("error", f"push to trkr failed: {e}", {**summary, "pushed": results}))

    summary["pushed"] = results
    if pulled.errors:
        return finish(SyncResult("partial", "; ".join(pulled.errors)[:1500], summary))
    return finish(SyncResult("ok", None, summary))


def _save_if_changed(trkr: Trkr | None, g: Any, before: str | None, log) -> str | None:
    """Garmin rotates refresh tokens. Persist whenever the blob changed."""
    try:
        now = g.client.dumps()
    except Exception:
        return before
    if trkr and now != before:
        try:
            trkr.call("garmin_save_tokens", {"tokens": now})
            log("refreshed Garmin tokens saved")
            return now
        except TrkrError as e:
            log(f"WARNING could not save refreshed tokens: {e}")
    return before


def cli(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(description="Sync Garmin Connect data into trkr")
    ap.add_argument("--days", type=int, default=3, help="how many days back, today included (default 3; use 30-365 to backfill)")
    ap.add_argument("--dry-run", action="store_true", help="pull and map, but push nothing and record nothing")
    ap.add_argument("--fixtures", metavar="DIR", help="read Garmin payloads from JSON files instead of logging in (testing)")
    ap.add_argument("-v", "--verbose", action="store_true", help="print mapped rows in a dry run")
    args = ap.parse_args(argv)
    if args.days < 1 or args.days > 400:
        ap.error("--days must be between 1 and 400")

    print(f"{datetime.now().isoformat(timespec='seconds')} garmin sync, {args.days} day(s){' (dry run)' if args.dry_run else ''}")
    res = run_sync(args.days, dry_run=args.dry_run, fixtures=args.fixtures, verbose=args.verbose)
    printable = {k: v for k, v in res.summary.items() if k != "rows"}
    print(f"status={res.status}" + (f" error={res.error}" if res.error else ""))
    print(json.dumps(printable, default=str))
    return 0 if res.status in ("ok", "partial") else 1


if __name__ == "__main__":
    sys.exit(cli())
