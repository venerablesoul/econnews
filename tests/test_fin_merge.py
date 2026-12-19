import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import stocks  # noqa: E402


def fact(start, end, val, filed):
    return {"start": start, "end": end, "val": val, "filed": filed, "form": "10-Q"}


def facts(name, rev):
    return {"entityName": name, "facts": {"us-gaap": {"Revenues": {"units": {"USD": rev}}}}}


class SuccessorFiler(unittest.TestCase):
    def test_years_from_the_old_filer_and_quarters_from_the_new(self):
        old = facts("EXXON MOBIL CORP", [fact("2024-01-01", "2024-12-31", 339e9, "2025-02-19"), fact("2025-01-01", "2025-12-31", 332e9, "2026-02-18"),
                                         fact("2026-01-01", "2026-03-31", 80e9, "2026-05-01")])
        new = facts("ExxonMobil Holdings Corporation", [fact("2026-07-01", "2026-09-30", 113e9, "2026-11-04"),
                                                         fact("2025-07-01", "2025-09-30", 85e9, "2026-11-04"),
                                                         fact("2026-01-01", "2026-03-31", 81e9, "2026-11-04")])
        f = stocks.financials_from_facts(stocks.merge_facts(new, old))
        self.assertEqual(f["name"], "ExxonMobil Holdings Corporation")
        self.assertEqual([r["end"] for r in f["annual"]], ["2025-12-31", "2024-12-31"])
        self.assertEqual({r["end"]: r["rev"] for r in f["quarterly"]}, {"2026-09-30": 113e9, "2026-03-31": 81e9, "2025-09-30": 85e9},
                         "the later filing wins for the same period")
        self.assertEqual(stocks.PREDECESSOR_CIK["XOM"], [34088])
        self.assertEqual(len(new["facts"]["us-gaap"]["Revenues"]["units"]["USD"]), 3, "inputs are left as they were")


if __name__ == "__main__":
    unittest.main()
