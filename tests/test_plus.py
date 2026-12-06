import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import bigmac  # noqa: E402
import energy  # noqa: E402
import reserves  # noqa: E402

NOW = datetime(2026, 12, 6, 12, tzinfo=timezone.utc)

BIGMAC_CSV = "date,iso_a3,currency_code,name,local_price,dollar_ex,dollar_price,USD_raw,EUR_raw,GBP_raw,JPY_raw,CNY_raw,GDP_bigmac,adj_price,USD_adjusted,EUR_adjusted,GBP_adjusted,JPY_adjusted,CNY_adjusted\n"
for d, k in (("2026-01-01", 0.9), ("2026-07-01", 1.0)):
    BIGMAC_CSV += f"{d},USA,USD,United States,6.0,1,6.0,0,0.1,0.1,0.5,0.6,80000,6.0,0,0,0,0,0\n"
    BIGMAC_CSV += f"{d},CHE,CHF,Switzerland,6.8,0.8,{8.5 * k},{0.41 * k},0.5,0.5,1,1,90000,8,0.2,0,0,0,0\n"
    BIGMAC_CSV += f"{d},JPN,JPY,Japan,480,150,3.2,{-0.47 * k},-0.4,-0.4,0,0.1,40000,4.5,-0.3,0,0,0,0\n"
    for i in range(20):
        BIGMAC_CSV += f"{d},X{i:02d},XX{i},Country {i},{10 + i},{2 + i / 10},{4 + i / 10},{-0.2 + i / 100},,,,,,,{'' if i % 2 else -0.1},,,,\n"


class BigMac(unittest.TestCase):
    def test_parse_latest_edition_sorted_by_valuation(self):
        d = bigmac.parse(BIGMAC_CSV)
        self.assertEqual(d["date"], "2026-07-01")
        self.assertEqual(d["prev"], "2026-01-01")
        self.assertEqual(d["rows"][0]["c"], "CHE")
        ch = d["rows"][0]
        self.assertEqual(ch["raw"], 41.0)
        self.assertEqual(ch["praw"], 36.9)
        self.assertEqual(ch["adj"], 20.0)
        jp = next(r for r in d["rows"] if r["c"] == "JPN")
        self.assertEqual(jp["raw"], -47.0)
        self.assertEqual(len(d["rows"]), 23)
        self.assertIsNone(next(r for r in d["rows"] if r["c"] == "X01")["adj"])

    def test_build_writes_and_waits(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "bigmac.json")
            self.assertEqual(bigmac.build(NOW, path=path, fetch=lambda u: BIGMAC_CSV), 23)
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            self.assertEqual(d["date"], "2026-07-01")
            self.assertEqual(bigmac.build(NOW + timedelta(hours=2), path=path, fetch=lambda u: BIGMAC_CSV), 0)
            self.assertEqual(bigmac.build(NOW + timedelta(days=2), path=path, fetch=lambda u: "date\n"), 0)


def wb_countries():
    rows = [{"id": "USA", "iso2Code": "US", "name": "United States", "region": {"id": "NAC", "value": "North America"}},
            {"id": "CHN", "iso2Code": "CN", "name": "China", "region": {"id": "EAS", "value": "East Asia & Pacific "}},
            {"id": "WLD", "iso2Code": "1W", "name": "World", "region": {"id": "NA", "value": "Aggregates"}}]
    rows += [{"id": f"C{i:02d}", "iso2Code": f"Z{i % 10}", "name": f"Country {i}", "region": {"id": "ECS", "value": "Europe & Central Asia"}} for i in range(120)]
    return [{"page": 1, "pages": 1, "per_page": 400, "total": len(rows)}, rows]


def wb_values(ind):
    rows = [{"indicator": {"id": ind}, "countryiso3code": "WLD", "date": "2025", "value": 1e13},
            {"indicator": {"id": ind}, "countryiso3code": "CHN", "date": "2025", "value": {"FI.RES.TOTL.CD": 3.5e12, "FI.RES.XGLD.CD": 3.3e12, "FI.RES.TOTL.MO": 13.4}[ind]},
            {"indicator": {"id": ind}, "countryiso3code": "USA", "date": "2024", "value": {"FI.RES.TOTL.CD": 9e11, "FI.RES.XGLD.CD": 2.4e11, "FI.RES.TOTL.MO": 2.6}[ind]}]
    rows += [{"indicator": {"id": ind}, "countryiso3code": f"C{i:02d}", "date": "2025", "value": (i + 1) * 1e9 if ind != "FI.RES.TOTL.MO" else 3.0} for i in range(120)]
    rows.append({"indicator": {"id": ind}, "countryiso3code": "C05", "date": "2025", "value": None})
    return [{"page": 1}, rows]


def wb_fetch(url):
    if "/country?" in url:
        return wb_countries()
    for ind in reserves.IND.values():
        if "/indicator/" + ind in url:
            return wb_values(ind)
    raise AssertionError(url)


class Reserves(unittest.TestCase):
    def test_build_countries_only_with_gold_share(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "reserves.json")
            n = reserves.build(NOW, path=path, fetch=wb_fetch)
            self.assertEqual(n, 122)
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            self.assertEqual(d["rows"][0]["c"], "CHN")
            self.assertEqual(d["rows"][0]["tot"], 3500.0)
            self.assertEqual(d["rows"][0]["gold"], 200.0)
            self.assertEqual(d["rows"][0]["reg"], "East Asia & Pacific")
            us = next(r for r in d["rows"] if r["c"] == "USA")
            self.assertEqual((us["y"], us["gold"], us["mo"]), ("2024", 660.0, 2.6))
            self.assertFalse(any(r["c"] == "WLD" for r in d["rows"]))
            self.assertEqual(reserves.build(NOW + timedelta(hours=5), path=path, fetch=wb_fetch), 0)


def eia_fetch(calls):
    def fetch(url):
        calls.append(url)
        ids = [v for k, v in __import__("urllib.parse").parse.parse_qsl(url.split("?", 1)[1]) if k == "facets[series][]"]
        if "RNGWHHD" in ids:
            raise OSError("down")
        sid = "NW2_EPG0_SWO_R48_BCF" if "NW2_EPG0_SWO_R48_BCF" in ids else ids[0]
        data = [{"period": f"2026-11-{27 - 7 * i:02d}" if 27 - 7 * i > 0 else "2026-10-30", "series": sid, "value": str(400000 - i * 1000)} for i in range(4)]
        data.append({"period": "2026-11-27", "series": "OTHER", "value": "1"})
        data.append({"period": "2026-11-20", "series": sid, "value": "NA"})
        return {"response": {"total": len(data), "data": data}}
    return fetch


class Energy(unittest.TestCase):
    def test_without_key_nothing_happens(self):
        with mock.patch.dict(os.environ, {"EIA_API_KEY": ""}):
            self.assertEqual(energy.build(NOW, path="/nonexistent/x.json", fetch=lambda u: 1 / 0), 0)

    def test_series_newest_first_and_old_kept_when_a_source_fails(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {"EIA_API_KEY": "K"}):
            path = os.path.join(tmp, "energy.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"updated": "2026-01-01T00:00:00+00:00", "series": {"henryhub": {"g": "prices", "u": "usd_mmbtu", "f": "d", "p": [["2026-01-01", 3.1]]}}}, f)
            calls = []
            n = energy.build(NOW, path=path, fetch=eia_fetch(calls))
            self.assertEqual(n, len(energy.SERIES))
            self.assertTrue(all("api_key=K" in c and "sort%5B0%5D%5Bdirection%5D=desc" in c for c in calls))
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            crude = d["series"]["crude"]
            self.assertEqual(crude["p"][0], ["2026-11-27", 400000.0])
            self.assertEqual([p[0] for p in crude["p"]], sorted([p[0] for p in crude["p"]], reverse=True))
            self.assertEqual(d["series"]["henryhub"]["p"], [["2026-01-01", 3.1]])
            self.assertEqual(d["series"]["ngstor"]["u"], "bcf")
            self.assertEqual(energy.build(NOW + timedelta(hours=1), path=path, fetch=eia_fetch([])), 0)


class Wiring(unittest.TestCase):
    def test_bot_runs_the_new_builders_and_publishes_their_files(self):
        import news_bot
        for f in ("docs/bigmac.json", "docs/reserves.json", "docs/energy.json"):
            self.assertIn(f, news_bot.DATA_PATHS)
        with open(os.path.join(os.path.dirname(HERE), "news_bot.py"), encoding="utf-8") as f:
            src = f.read()
        for mod in ("bigmac", "reserves", "energy"):
            self.assertIn(f'("{mod}", ', src)


if __name__ == "__main__":
    unittest.main()
