from __future__ import annotations

import csv
import io
import json
import os
import re
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "tsa.json")
PAGE = "https://www.tsa.gov/travel/passenger-volumes"
YEAR_PAGE = "https://www.tsa.gov/travel/passenger-volumes/{y}"
MIRROR = "https://datahub.io/core/us-airport-checkpoint-numbers/_r/-/data/checkpoint-numbers.csv"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
KEEP_DAYS = 3 * 366

ROW = re.compile(r"<tr[^>]*>(.*?)</tr>", re.S | re.I)
CELL = re.compile(r"<t[dh][^>]*>(.*?)</t[dh]>", re.S | re.I)
TAG = re.compile(r"<[^>]+>")


def _get(url, timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,text/csv,*/*", "Accept-Language": "en-US,en;q=0.9"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def parse_html(text):
    out = {}
    for row in ROW.findall(text or ""):
        cells = [TAG.sub("", c).replace("&nbsp;", " ").strip() for c in CELL.findall(row)]
        if len(cells) < 2:
            continue
        m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", cells[0])
        if not m:
            continue
        n = re.sub(r"[^\d]", "", cells[1])
        if not n:
            continue
        try:
            d = datetime(int(m.group(3)), int(m.group(1)), int(m.group(2))).date().isoformat()
        except ValueError:
            continue
        out[d] = int(n)
    return out


def parse_csv(text):
    out = {}
    for r in csv.DictReader(io.StringIO(text or "")):
        d, n = str(r.get("date") or "").strip(), str(r.get("screened") or "").strip()
        if re.match(r"^\d{4}-\d\d-\d\d$", d) and n.isdigit():
            out[d] = int(n)
    return out


def build(now=None, path=OUT, fetch=_get, max_age_h=4):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    days = {d: n for d, n in old.get("days") or []}
    src, got = old.get("via") or "", {}
    try:
        got = parse_html(fetch(PAGE))
        if len(days) < 400:
            for y in (now.year - 1, now.year - 2):
                got.update({d: n for d, n in parse_html(fetch(YEAR_PAGE.format(y=y))).items() if d not in got})
        src = "tsa.gov"
    except Exception as e:
        print(f"  ! TSA site: {type(e).__name__}: {e}"[:160])
        got = {}
    if len(got) < 7:
        try:
            got = parse_csv(fetch(MIRROR))
            src = "datahub.io (TSA)"
        except Exception as e:
            print(f"  ! TSA mirror: {type(e).__name__}: {e}"[:160])
            got = {}
    if len(got) < 7:
        return 0
    days.update(got)
    cut = (now.date() - timedelta(days=KEEP_DAYS)).isoformat()
    rows = sorted([d, n] for d, n in days.items() if d >= cut and n > 0)
    data = {"updated": now.isoformat(), "source": "TSA checkpoint travel numbers", "via": src, "days": rows}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(got)
