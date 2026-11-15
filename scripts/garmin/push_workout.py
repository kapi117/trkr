# /// script
# requires-python = ">=3.12"
# dependencies = ["garminconnect[workout]==0.3.19", "curl_cffi"]
# ///
"""Create a structured run in Garmin Connect and send it to the watch (saved session, no password).

    uv run scripts/garmin/push_workout.py norwegian-4x4
    uv run scripts/garmin/push_workout.py norwegian-4x4 --date 2026-10-20   # also put it on the calendar
"""

import argparse
import sys

from trkr_garmin import Trkr, _save_if_changed


def norwegian_4x4(max_hr: int):
    from garminconnect.workout import (
        CustomHeartRateTarget,
        RunningWorkout,
        WorkoutSegment,
        create_cooldown_step,
        create_recovery_step,
        create_repeat_group,
        create_targeted_interval_step,
        create_warmup_step,
    )

    lo, hi = round(max_hr * 0.85), round(max_hr * 0.95)
    steps = [
        create_warmup_step(600.0, 1),
        create_repeat_group(
            4,
            [
                create_targeted_interval_step(240.0, 3, CustomHeartRateTarget(lower_limit=lo, upper_limit=hi)),
                create_recovery_step(180.0, 4),
            ],
            2,
            skip_last_rest_step=False,
        ),
        create_cooldown_step(300.0, 5),
    ]
    return RunningWorkout(
        workoutName="Norwegian 4x4",
        estimatedDurationInSecs=600 + 4 * 420 + 300,
        description=(
            f"10 min easy warm-up, then 4 x 4 min hard at {lo}-{hi} bpm (85-95% of max {max_hr}), "
            "each followed by 3 min easy jog, then 5 min cool-down. Hard means you can say a few words, not sentences. "
            "Heart rate lags: aim to reach the zone by minute 2 of each interval."
        ),
        workoutSegments=[
            WorkoutSegment(segmentOrder=1, sportType={"sportTypeId": 1, "sportTypeKey": "running"}, workoutSteps=steps)
        ],
    )


def bike_4x4(max_hr: int):
    """Same 4x4 stimulus on an indoor bike. Bike max HR runs ~5 bpm under running max, so the zone sits a bit lower."""
    from garminconnect.workout import (
        CustomHeartRateTarget,
        CyclingWorkout,
        WorkoutSegment,
        create_cooldown_step,
        create_recovery_step,
        create_repeat_group,
        create_targeted_interval_step,
        create_warmup_step,
    )

    bike_max = max_hr - 5
    lo, hi = round(bike_max * 0.85), round(bike_max * 0.95)
    steps = [
        create_warmup_step(600.0, 1),
        create_repeat_group(
            4,
            [
                create_targeted_interval_step(240.0, 3, CustomHeartRateTarget(lower_limit=lo, upper_limit=hi)),
                create_recovery_step(180.0, 4),
            ],
            2,
            skip_last_rest_step=False,
        ),
        create_cooldown_step(300.0, 5),
    ]
    return CyclingWorkout(
        workoutName="Bike 4x4",
        estimatedDurationInSecs=600 + 4 * 420 + 300,
        description=(
            f"10 min easy spin (last 2 min build), then 4 x 4 min hard at {lo}-{hi} bpm, 3 min very easy spin between, "
            "5 min cool-down. Seated, 85-95 rpm. Set resistance so you hit the zone by minute 2 and can just hold it; "
            "if HR overshoots, drop resistance, not cadence."
        ),
        workoutSegments=[
            WorkoutSegment(segmentOrder=1, sportType={"sportTypeId": 2, "sportTypeKey": "cycling"}, workoutSteps=steps)
        ],
    )


PRESETS = {"norwegian-4x4": norwegian_4x4, "bike-4x4": bike_4x4}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("preset", choices=sorted(PRESETS))
    ap.add_argument("--date", help="also schedule it on this day (YYYY-MM-DD)")
    args = ap.parse_args()

    from garminconnect import Garmin

    trkr = Trkr()
    tokens = trkr.call("garmin_get_tokens").get("tokens")
    if not tokens:
        print("No Garmin tokens stored. Run: uv run scripts/garmin/login.py")
        return 1
    g = Garmin()
    g.login(tokens)
    try:
        zones = g.connectapi("/biometric-service/heartRateZones")
        max_hr = next((z["maxHeartRateUsed"] for z in zones if z.get("sport") == "DEFAULT"), None) or zones[0]["maxHeartRateUsed"]
        workout = PRESETS[args.preset](int(max_hr))

        # Replace an earlier copy instead of piling up duplicates
        for w in g.get_workouts(0, 100):
            if w.get("workoutName") == workout.workoutName:
                g.delete_workout(w["workoutId"])

        upload = g.upload_cycling_workout if args.preset.startswith("bike") else g.upload_running_workout
        created = upload(workout)
        wid = created["workoutId"]
        print(f"created {workout.workoutName} (id {wid}), max HR {max_hr}")
        # The watch he wore most recently (the new one once it is paired), not simply the first listed
        last = g.get_device_last_used() or {}
        devices = {d["deviceId"]: d for d in g.get_devices()}
        target = last.get("userDeviceId") or next(iter(devices), None)
        if target:
            g.push_workout_to_device(wid, target)
            print(f"sent to {devices.get(target, {}).get('productDisplayName') or last.get('lastUsedDeviceName') or target}")
        if args.date:
            g.schedule_workout(wid, args.date)
            print(f"scheduled for {args.date}")
    finally:
        _save_if_changed(trkr, g, tokens, print)
    return 0


if __name__ == "__main__":
    sys.exit(main())
