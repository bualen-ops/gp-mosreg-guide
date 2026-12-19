#!/usr/bin/env python3
"""AlenFit: local dashboard for one Garmin Connect account.

The Personal API key is read from the environment or from alenfit/.env.
It is never printed and never sent to the browser.

Example .env:
    GARMIN_API_KEY=GCDC_...

Run:
    python3 server.py
    open http://127.0.0.1:8787
"""

from __future__ import annotations

import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zoneinfo import ZoneInfo

BASE_URL = "https://personal.connectapi.garmin.com"
TOKEN_URL = (
    BASE_URL
    + "/personalapitoken-service/personal-api/personal-api-key/token"
)
ROOT = Path(__file__).resolve().parent
ENV_PATH = ROOT / ".env"
HOST = "127.0.0.1"
PORT = 8787
DEFAULT_TZ = "Europe/Moscow"

_token = {"value": "", "fetched_at": 0.0}


def load_env_file() -> None:
    if not ENV_PATH.exists():
        return
    for raw in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        name = name.strip()
        value = value.strip().strip('"').strip("'")
        if name and name not in os.environ:
            os.environ[name] = value


def api_key() -> str:
    return os.environ.get("GARMIN_API_KEY", "").strip()


def save_api_key(key: str) -> None:
    os.environ["GARMIN_API_KEY"] = key
    ENV_PATH.write_text(f"GARMIN_API_KEY={key}\n", encoding="utf-8")
    try:
        ENV_PATH.chmod(0o600)
    except OSError:
        pass
    _token["value"] = ""
    _token["fetched_at"] = 0.0


def request(url: str, headers: dict, method: str = "GET") -> tuple[int, str]:
    req = urllib.request.Request(url, headers=headers, method=method)
    context = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, context=context, timeout=30) as response:
            body = response.read().decode("utf-8", errors="replace")
            return response.status, body
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", errors="replace")
        return error.code, body


def access_token(force: bool = False) -> str:
    key = api_key()
    if not key:
        raise RuntimeError("missing_key")
    fresh = time.time() - _token["fetched_at"] < 23 * 3600
    if _token["value"] and fresh and not force:
        return _token["value"]
    status, body = request(TOKEN_URL, {"Authorization": f"ApiKey {key}"}, "POST")
    if status != 200 or not body.strip():
        raise RuntimeError(f"token_failed:{status}")
    _token["value"] = body.strip()
    _token["fetched_at"] = time.time()
    return _token["value"]


def garmin_get(path: str) -> object:
    token = access_token()
    status, body = request(
        BASE_URL + path,
        {"Authorization": f"Bearer {token}", "Accept": "application/json"},
    )
    if status == 401:
        token = access_token(force=True)
        status, body = request(
            BASE_URL + path,
            {"Authorization": f"Bearer {token}", "Accept": "application/json"},
        )
    if status == 204 or not body.strip():
        return None
    if status != 200:
        raise RuntimeError(f"garmin_{status}:{path}")
    return json.loads(body)


def as_list(payload: object, *keys: str) -> list:
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in keys:
            value = payload.get(key)
            if isinstance(value, list):
                return value
        for value in payload.values():
            if isinstance(value, list):
                return value
    return []


def pick(row: dict, *keys: str):
    for key in keys:
        value = row.get(key)
        if value not in (None, ""):
            return value
    return None


def num(value) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.replace(",", "."))
        except ValueError:
            return None
    if isinstance(value, dict):
        return num(pick(value, "value", "amount"))
    return None


def hours_from_seconds(value) -> float | None:
    seconds = num(value)
    if seconds is None:
        return None
    return round(seconds / 3600, 2)


def day_row(summary: dict, sleep: dict | None) -> dict:
    sleep = sleep or {}
    score = pick(sleep, "sleepScore", "overallSleepScore")
    if isinstance(score, dict):
        score = pick(score, "value", "overall")
        if isinstance(score, dict):
            score = pick(score, "value")
    scores = sleep.get("sleepScores")
    if score is None and isinstance(scores, dict):
        overall = scores.get("overall")
        score = overall.get("value") if isinstance(overall, dict) else overall
    charged = num(pick(summary, "bodyBatteryChargedValue"))
    drained = num(pick(summary, "bodyBatteryDrainedValue"))
    battery = num(
        pick(
            summary,
            "bodyBatteryMostRecentValue",
            "bodyBatteryHighestValue",
        )
    )
    if battery is None and charged is not None and drained is not None:
        battery = max(0, charged - drained)
    return {
        "date": pick(summary, "calendarDate", "date"),
        "steps": num(pick(summary, "totalSteps")),
        "stepGoal": num(pick(summary, "dailyStepGoal")),
        "calories": num(
            pick(summary, "activeKilocalories", "totalKilocalories")
        ),
        "restingHr": num(pick(summary, "restingHeartRate")),
        "minHr": num(pick(summary, "minHeartRate")),
        "maxHr": num(pick(summary, "maxHeartRate")),
        "stress": num(pick(summary, "averageStressLevel")),
        "bodyBattery": battery,
        "distanceKm": round((num(pick(summary, "totalDistanceMeters")) or 0) / 1000, 2)
        if pick(summary, "totalDistanceMeters") is not None
        else None,
        "sleepHours": hours_from_seconds(
            pick(sleep, "sleepTimeSeconds", "totalSleepSeconds")
        ),
        "sleepScore": num(score),
        "deepHours": hours_from_seconds(pick(sleep, "deepSleepSeconds")),
        "remHours": hours_from_seconds(pick(sleep, "remSleepSeconds")),
        "lightHours": hours_from_seconds(pick(sleep, "lightSleepSeconds")),
    }


def activity_row(item: dict) -> dict:
    activity_type = item.get("activityType") or item.get("activityTypeDTO") or {}
    if not isinstance(activity_type, dict):
        activity_type = {}
    distance = num(pick(item, "distance"))
    duration = num(pick(item, "duration", "movingDuration"))
    return {
        "id": pick(item, "activityId"),
        "name": pick(item, "activityName") or "Тренировка",
        "type": pick(activity_type, "typeKey") or "",
        "start": pick(item, "startTimeLocal", "startTimeGMT"),
        "distanceKm": round(distance / 1000, 2) if distance else None,
        "durationMin": round(duration / 60) if duration else None,
        "avgHr": num(pick(item, "averageHR", "avgHr")),
        "calories": num(pick(item, "calories")),
    }


def index_by_date(rows: list, *date_keys: str) -> dict[str, dict]:
    indexed = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        stamp = pick(row, *date_keys)
        if isinstance(stamp, str):
            indexed[stamp[:10]] = row
    return indexed


def build_dashboard(today: date) -> dict:
    start = today - timedelta(days=13)
    start_s = start.isoformat()
    end_s = today.isoformat()
    warnings = []

    def safe(path: str):
        try:
            return garmin_get(path)
        except RuntimeError as error:
            warnings.append(str(error))
            return None

    summaries = as_list(
        safe(
            "/usersummary-service/v2/dailysummaries?"
            + urllib.parse.urlencode({"startDate": start_s, "endDate": end_s})
        ),
        "data",
        "dailySummaries",
    )
    sleeps = as_list(
        safe(
            "/sleep-service/sleep/dailySleepSummariesByDate?"
            + urllib.parse.urlencode({"startDate": start_s, "endDate": end_s})
        ),
        "dailySleepDTOS",
        "sleepSummaries",
    )
    activities = as_list(
        safe(
            "/activitylist-service/activities/search/activities?"
            + urllib.parse.urlencode(
                {"start": 0, "limit": 12, "startDate": start_s, "endDate": end_s}
            )
        ),
        "activities",
    )
    sleep_by_date = index_by_date(sleeps, "calendarDate", "date")
    days = []
    for summary in summaries:
        if not isinstance(summary, dict):
            continue
        stamp = pick(summary, "calendarDate", "date")
        key = stamp[:10] if isinstance(stamp, str) else ""
        days.append(day_row(summary, sleep_by_date.get(key)))
    days.sort(key=lambda row: row["date"] or "")
    today_row = next((row for row in reversed(days) if row["date"] == end_s), None)
    if today_row is None and days:
        today_row = days[-1]
    return {
        "source": "garmin",
        "timezone": DEFAULT_TZ,
        "range": {"start": start_s, "end": end_s},
        "today": today_row,
        "days": days,
        "activities": [activity_row(item) for item in activities if isinstance(item, dict)],
        "warnings": warnings,
        "hasKey": True,
    }


def profile_today() -> tuple[str, date]:
    try:
        settings = garmin_get("/userprofile-service/userprofile/settings")
    except RuntimeError:
        settings = None
    name = DEFAULT_TZ
    if isinstance(settings, dict) and isinstance(settings.get("timeZone"), str):
        name = settings["timeZone"]
    try:
        zone = ZoneInfo(name)
    except Exception:
        name = DEFAULT_TZ
        zone = ZoneInfo(name)
    return name, datetime.now(zone).date()


def demo_dashboard() -> dict:
    today = date.today()
    days = []
    steps = [6400, 9100, 12040, 8300, 5400, 15220, 10110, 7600, 8800, 13400, 6900, 11250, 9800, 7340]
    sleep = [6.4, 7.1, 7.8, 6.2, 5.5, 8.1, 7.4, 6.9, 7.2, 6.6, 5.9, 7.6, 7.0, 6.8]
    for offset, (step_count, sleep_hours) in enumerate(zip(steps, sleep)):
        stamp = (today - timedelta(days=13 - offset)).isoformat()
        days.append(
            {
                "date": stamp,
                "steps": step_count,
                "stepGoal": 10000,
                "calories": 320 + step_count // 40,
                "restingHr": 52 + (offset % 4),
                "minHr": 46,
                "maxHr": 148,
                "stress": 22 + (offset % 6) * 3,
                "bodyBattery": 40 + (offset * 3) % 50,
                "distanceKm": round(step_count * 0.00075, 2),
                "sleepHours": sleep_hours,
                "sleepScore": int(sleep_hours * 11),
                "deepHours": round(sleep_hours * 0.22, 2),
                "remHours": round(sleep_hours * 0.23, 2),
                "lightHours": round(sleep_hours * 0.55, 2),
            }
        )
    return {
        "source": "demo",
        "timezone": DEFAULT_TZ,
        "range": {"start": days[0]["date"], "end": days[-1]["date"]},
        "today": days[-1],
        "days": days,
        "activities": [
            {
                "id": 1,
                "name": "Легкий бег",
                "type": "running",
                "start": days[-1]["date"] + " 07:40:00",
                "distanceKm": 5.2,
                "durationMin": 32,
                "avgHr": 142,
                "calories": 380,
            },
            {
                "id": 2,
                "name": "Силовая",
                "type": "strength_training",
                "start": days[-3]["date"] + " 19:10:00",
                "distanceKm": None,
                "durationMin": 46,
                "avgHr": 118,
                "calories": 290,
            },
        ],
        "warnings": [],
        "hasKey": bool(api_key()),
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        print("[alenfit]", fmt % args)

    def send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/dashboard":
            self.handle_dashboard(parsed.query)
            return
        if parsed.path == "/api/status":
            self.send_json(200, {"hasKey": bool(api_key())})
            return
        relative = "index.html" if parsed.path in ("", "/") else parsed.path.lstrip("/")
        target = (ROOT / relative).resolve()
        if ROOT not in target.parents and target != ROOT:
            self.send_error(404)
            return
        if not target.is_file():
            self.send_error(404)
            return
        content_type = {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".js": "text/javascript; charset=utf-8",
        }.get(target.suffix, "application/octet-stream")
        raw = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def handle_dashboard(self, query: str) -> None:
        params = urllib.parse.parse_qs(query)
        if params.get("demo", ["0"])[0] == "1":
            self.send_json(200, demo_dashboard())
            return
        if not api_key():
            self.send_json(200, {"source": "none", "hasKey": False, "error": "missing_key"})
            return
        try:
            zone_name, today = profile_today()
            payload = build_dashboard(today)
            payload["timezone"] = zone_name
            self.send_json(200, payload)
        except RuntimeError as error:
            code = str(error)
            status = 401 if code.startswith("token_failed") else 502
            self.send_json(status, {"source": "garmin", "hasKey": True, "error": code})

    def do_POST(self) -> None:
        if self.path != "/api/key":
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 400:
            self.send_json(400, {"error": "bad_key"})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except json.JSONDecodeError:
            self.send_json(400, {"error": "bad_key"})
            return
        key = str(payload.get("apiKey", "")).strip()
        if not key.startswith("GCDC_") or len(key) < 40 or any(ch.isspace() for ch in key):
            self.send_json(400, {"error": "bad_key"})
            return
        save_api_key(key)
        self.send_json(200, {"hasKey": True})


def self_check() -> None:
    summary = {
        "calendarDate": "2026-12-19",
        "totalSteps": 7340,
        "dailyStepGoal": 10000,
        "activeKilocalories": 410,
        "restingHeartRate": 54,
        "averageStressLevel": 28,
        "bodyBatteryHighestValue": 86,
        "totalDistanceMeters": 5400,
    }
    sleep = {
        "calendarDate": "2026-12-19",
        "sleepTimeSeconds": 24480,
        "deepSleepSeconds": 5400,
        "sleepScores": {"overall": {"value": 78}},
    }
    row = day_row(summary, sleep)
    assert row["steps"] == 7340
    assert row["sleepHours"] == 6.8
    assert row["sleepScore"] == 78
    assert row["distanceKm"] == 5.4
    activity = activity_row(
        {
            "activityId": 9,
            "activityName": "Бег",
            "activityType": {"typeKey": "running"},
            "distance": 5200,
            "duration": 1920,
            "averageHR": 142,
            "startTimeLocal": "2026-12-19 07:40:00",
        }
    )
    assert activity["distanceKm"] == 5.2
    assert activity["durationMin"] == 32
    print("self-check ok")


def main() -> None:
    load_env_file()
    if "--self-check" in sys.argv:
        self_check()
        return
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"AlenFit http://{HOST}:{PORT}")
    print("key:", "set" if api_key() else "missing")
    server.serve_forever()


if __name__ == "__main__":
    main()
