import os
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import gex  # noqa: E402
import options  # noqa: E402

UTC = timezone.utc


def payload(price=7300.0, ts="2026-12-18 20:42:11"):
    def o(code, oi, iv, bid, ask):
        return {"option": code, "open_interest": oi, "volume": 1, "iv": iv, "bid": bid, "ask": ask, "last_trade_price": (bid + ask) / 2}
    opts = []
    for k in (7200, 7250, 7300, 7350, 7400):
        opts += [o(f"SPX261218C0{k}000", 50000, 0.15, 120.0, 121.0), o(f"SPX261218P0{k}000", 60000, 0.16, 118.0, 119.0),
                 o(f"SPXW261218C0{k}000", 3000, 0.12, 9.0, 9.4), o(f"SPXW261218P0{k}000", 3500, 0.13, 8.6, 9.0),
                 o(f"SPXW261221C0{k}000", 2000, 0.14, 40.0, 41.0), o(f"SPXW261221P0{k}000", 2500, 0.15, 39.0, 40.0)]
    return {"timestamp": ts, "data": {"current_price": price, "price_change_percent": 0.4, "options": opts}}


class Calendar(unittest.TestCase):
    def test_nyse_holidays(self):
        self.assertEqual(sorted(gex.nyse_holidays(2026)), [date(2026, 1, 1), date(2026, 1, 19), date(2026, 2, 16), date(2026, 4, 3), date(2026, 5, 25),
                                                           date(2026, 6, 19), date(2026, 7, 3), date(2026, 9, 7), date(2026, 11, 26), date(2026, 12, 25)])
        self.assertEqual(sorted(gex.nyse_holidays(2027)), [date(2027, 1, 1), date(2027, 1, 18), date(2027, 2, 15), date(2027, 3, 26), date(2027, 5, 31),
                                                           date(2027, 6, 18), date(2027, 7, 5), date(2027, 9, 6), date(2027, 11, 25), date(2027, 12, 24)])
        self.assertNotIn(date(2021, 12, 31), gex.nyse_holidays(2021), "no Friday holiday when 1 January is a Saturday")
        self.assertEqual(gex.easter(2026), date(2026, 4, 5))

    def test_session(self):
        self.assertTrue(gex.in_session(datetime(2026, 12, 18, 14, 30, tzinfo=UTC)))
        self.assertTrue(gex.in_session(datetime(2026, 12, 18, 21, 30, tzinfo=UTC)))
        self.assertFalse(gex.in_session(datetime(2026, 12, 18, 14, 29, tzinfo=UTC)), "before the open")
        self.assertFalse(gex.in_session(datetime(2026, 12, 18, 21, 31, tzinfo=UTC)))
        self.assertFalse(gex.in_session(datetime(2026, 11, 26, 18, tzinfo=UTC)), "Thanksgiving")
        self.assertTrue(gex.in_session(datetime(2026, 7, 16, 13, 30, tzinfo=UTC)), "summer time: 9:30 in New York")

    def test_early_closes(self):
        days = [d for y in (2026, 2027, 2028) for d in (date(y, 1, 1) + timedelta(days=i) for i in range(366)) if d.year == y and gex.early_close(d)]
        self.assertEqual(days, [date(2026, 11, 27), date(2026, 12, 24), date(2027, 11, 26), date(2028, 7, 3), date(2028, 11, 24)])
        self.assertTrue(gex.in_session(datetime(2026, 12, 24, 18, 30, tzinfo=UTC)))
        self.assertFalse(gex.in_session(datetime(2026, 12, 24, 18, 31, tzinfo=UTC)), "half an hour after the 13:00 close")
        self.assertEqual(gex.expiry_utc("2026-12-24"), datetime(2026, 12, 24, 18, tzinfo=UTC))
        self.assertEqual(gex.expiry_utc("2026-11-27"), datetime(2026, 11, 27, 18, tzinfo=UTC))

    def test_options_refresh_follows_the_exchange_calendar(self):
        self.assertTrue(options.us_market_open(datetime(2026, 12, 18, 15, tzinfo=UTC)))
        self.assertFalse(options.us_market_open(datetime(2026, 12, 25, 15, tzinfo=UTC)), "Christmas")
        self.assertFalse(options.us_market_open(datetime(2026, 12, 24, 19, tzinfo=UTC)), "after the early close")
        self.assertFalse(options.us_market_open(datetime(2026, 12, 18, 13, 30, tzinfo=UTC)), "before the open")

    def test_expiry_times(self):
        self.assertEqual(gex.expiry_utc("2026-12-18", "SPXW"), datetime(2026, 12, 18, 21, tzinfo=UTC))
        self.assertEqual(gex.expiry_utc("2026-12-18", "SPX"), datetime(2026, 12, 17, 21, tzinfo=UTC), "AM-settled: last trade the day before")
        self.assertEqual(gex.expiry_utc("2026-12-18", "NDX"), datetime(2026, 12, 17, 21, tzinfo=UTC))
        self.assertEqual(gex.expiry_utc("2026-12-18", "NDXP"), datetime(2026, 12, 18, 21, tzinfo=UTC))
        self.assertEqual(gex.expiry_utc("2026-07-17", "SPY"), datetime(2026, 7, 17, 20, tzinfo=UTC), "summer close is 20:00 UTC")
        self.assertEqual(gex.expiry_utc("2026-11-27", "SPX"), datetime(2026, 11, 25, 21, tzinfo=UTC), "skips Thanksgiving")
        self.assertEqual(options.occ_root("SPXW261218C07300000"), "SPXW")
        self.assertEqual(options.occ_root("BRK.B261016P00482500"), "BRK.B")
        self.assertEqual(options.occ_root("junk"), "")


class ExpiryDay(unittest.TestCase):
    def test_settled_monthlies_leave_on_expiry_day(self):
        now = datetime(2026, 12, 18, 18, tzinfo=UTC)
        chain, S = gex.from_cboe(payload(), now)
        self.assertEqual(S, 7300.0)
        self.assertFalse(any(o["am"] for o in chain), "SPX AM monthlies settled at the open")
        self.assertEqual({o["exp"] for o in chain}, {"2026-12-18", "2026-12-21"})
        before = gex.from_cboe(payload(), datetime(2026, 12, 17, 18, tzinfo=UTC))[0]
        self.assertTrue(any(o["am"] for o in before))
        am = next(o for o in before if o["am"])
        pm = next(o for o in before if not o["am"] and o["exp"] == "2026-12-18")
        self.assertLess(am["T"], pm["T"])

    def test_walls_and_straddle_follow_live_contracts(self):
        now = datetime(2026, 12, 18, 18, tzinfo=UTC)
        snap = gex.analyze(gex.from_cboe(payload(), now)[0], 7300.0, now, size=100, r=0.04, band=0.06)
        self.assertEqual(snap["em"]["front"], "2026-12-18")
        self.assertAlmostEqual(snap["em"]["straddle"], 9.2 + 8.8, places=3)
        before = datetime(2026, 12, 17, 18, tzinfo=UTC)
        s2 = gex.analyze(gex.from_cboe(payload(), before)[0], 7300.0, before, size=100, r=0.04, band=0.06)
        self.assertAlmostEqual(s2["em"]["straddle"], 9.2 + 8.8, places=3, msg="the PM contract's prices, not the AM one's")

    def test_summary_skips_settled_and_merges_open_interest(self):
        s = options.summarize(payload(), date(2026, 12, 18), now=datetime(2026, 12, 18, 18, tzinfo=UTC))
        front = s["exp"][0]
        self.assertEqual(front["d"], "2026-12-18")
        self.assertEqual(front["c_oi"], 5 * 3000)
        s = options.summarize(payload(), date(2026, 12, 17), now=datetime(2026, 12, 17, 18, tzinfo=UTC))
        front = s["exp"][0]
        self.assertEqual(front["c_oi"], 5 * (50000 + 3000), "both contracts count towards open interest")
        row = next(r for r in s["chains"][0]["rows"] if r[0] == 7300)
        self.assertEqual(row[1:3], [9.0, 9.4], "quotes of the PM contract")


class History(unittest.TestCase):
    def snap(self, now, px=7300.0):
        return gex.analyze(gex.from_cboe(payload(px), now)[0], px, now, size=100, r=0.04, band=0.06)

    def test_only_session_snapshots_are_kept(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "hist", "SPX.json")
            for now in (datetime(2026, 12, 17, 13, 0, tzinfo=UTC), datetime(2026, 12, 17, 15, 0, tzinfo=UTC), datetime(2026, 12, 17, 22, 30, tzinfo=UTC)):
                gex.write("SPX", self.snap(now), now, "test", out_dir=d)
            h = gex.load(path)
            self.assertEqual([x["t"][:16] for x in h["intra"]], ["2026-12-17T15:00"], "no points before the open or after the close")
            self.assertEqual([x["d"] for x in h["days"]], ["2026-12-17"])
            self.assertEqual(gex.load(os.path.join(d, "SPX.json"))["updated"][:16], "2026-12-17T22:30", "the current file still updates")

    def test_holidays_are_cleaned_from_stored_history(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "hist", "SPX.json")
            gex.dump(path, {"s": "SPX", "intra": [{"t": "2026-11-26T18:00:00+00:00", "day": "2026-11-26"}, {"t": "2026-11-25T13:00:00+00:00", "day": "2026-11-25"},
                                                  {"t": "2026-11-25T16:00:00+00:00", "day": "2026-11-25"}],
                            "days": [{"d": "2026-11-25", "px": 1}, {"d": "2026-11-26", "px": 2}, {"d": "2026-11-27", "px": 3}]})
            now = datetime(2026, 11, 28, 15, tzinfo=UTC)
            gex.write("SPX", self.snap(now), now, "test", out_dir=d)
            h = gex.load(path)
            self.assertEqual([x["d"] for x in h["days"]], ["2026-11-25", "2026-11-27"])
            self.assertEqual([x["t"][:13] for x in h["intra"]], ["2026-11-25T16"])
            now = datetime(2026, 11, 30, 15, tzinfo=UTC)
            gex.write("SPX", self.snap(now), now, "test", out_dir=d)
            self.assertEqual([x["d"] for x in gex.load(path)["days"]], ["2026-11-25", "2026-11-27", "2026-11-30"])

    def test_crypto_history_runs_every_day(self):
        with tempfile.TemporaryDirectory() as d:
            now = datetime(2026, 12, 19, 3, tzinfo=UTC)
            snap = self.snap(datetime(2026, 12, 17, 18, tzinfo=UTC))
            snap["kind"] = "crypto"
            gex.write("BTC", snap, now, "test", out_dir=d)
            self.assertEqual([x["d"] for x in gex.load(os.path.join(d, "hist", "BTC.json"))["days"]], ["2026-12-19"])


if __name__ == "__main__":
    unittest.main()
