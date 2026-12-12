"""
Run: python -m unittest discover -s tests   (from collectors/scrapling; needs node for the parity test)
"""
import json
import os
import shutil
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import housr_booking as hb  # noqa: E402

KEYS = ("listed", "property_discount", "after_discount", "taxes", "final")


class ParityWithExtension(unittest.TestCase):
    """The Python reader must give the extension's answer on every real page sample."""

    @classmethod
    def setUpClass(cls):
        node = shutil.which("node")
        if not node:
            raise unittest.SkipTest("node is needed to run the extension's rules")
        out = subprocess.run([node, os.path.join(HERE, "js_cases.js")], capture_output=True, text=True,
                             encoding="utf-8", check=True)
        cls.cases = json.loads(out.stdout)

    def test_cases_cover_the_live_pages(self):
        self.assertGreaterEqual(sum(c["name"].startswith("live 10 Dec") for c in self.cases), 22)
        statuses = {c["js"]["status"] for c in self.cases}
        self.assertEqual(statuses, {"price", "sold_out", "no_price"})

    def test_same_answer_as_extension(self):
        for c in self.cases:
            with self.subTest(c["name"]):
                py = hb.classify(c["text"])
                self.assertEqual(py["status"], c["js"]["status"])
                if py["status"] == "price":
                    for k in KEYS:
                        self.assertAlmostEqual(py[k] or 0, c["js"][k] or 0, places=2, msg=k)


class Payload(unittest.TestCase):
    prop = {"property": "Housr Q City", "city": "Hyderabad"}

    def test_price_row_matches_extension_fields(self):
        reading = {"status": "price", "listed": 1100.0, "property_discount": 150.0, "after_discount": 950.0,
                   "taxes": 47.5, "final": 997.5}
        p = hb.build_payload("T", self.prop, "2026-12-13", "2026-12-14", reading, "id1")
        self.assertEqual(p["site"], "housr")
        self.assertEqual(p["sold_out"], "NO")
        self.assertEqual(p["computed_total"], 997.5)
        self.assertEqual(p["mismatch"], "NO")
        self.assertEqual(p["capture_id"], "id1")
        self.assertEqual(p["city"], "Hyderabad")

    def test_sold_out_row_has_no_price(self):
        p = hb.build_payload("T", self.prop, "2026-12-13", "2026-12-14", {"status": "sold_out"}, "id2")
        self.assertEqual(p["sold_out"], "YES")
        self.assertIsNone(p["final"])
        self.assertIsNone(p["taxes"])
        self.assertEqual(p["mismatch"], "")


class Guards(unittest.TestCase):
    def test_only_letsbook_pages(self):
        url = hb.dated_url("https://letsbook.me/booking/housrqcity", "2026-12-13", "2026-12-14")
        self.assertEqual(url, "https://letsbook.me/booking/housrqcity?checkin=2026-12-13&checkout=2026-12-14&adults=1&children=0")
        for bad in ("https://www.makemytrip.com/hotels/x", "https://www.goibibo.com/hotels/x",
                    "http://letsbook.me/booking/x", "https://evil.example/letsbook.me"):
            with self.subTest(bad), self.assertRaises(ValueError):
                hb.dated_url(bad, "2026-12-13", "2026-12-14")

    def test_block_page_is_detected(self):
        self.assertTrue(hb.BLOCKED.search("ERROR: The request could not be satisfied. Request blocked."))
        self.assertFalse(hb.BLOCKED.search("Accommodation Only\n₹900\nTotal for 1 Night"))

    def test_missing_secrets_stop_the_run(self):
        saved = {k: os.environ.pop(k, None) for k in ("APPS_SCRIPT_URL", "APPS_SCRIPT_TOKEN")}
        try:
            with self.assertRaises(SystemExit):
                hb.load_env(os.path.join(HERE, "does-not-exist.env"))
        finally:
            for k, v in saved.items():
                if v is not None:
                    os.environ[k] = v


if __name__ == "__main__":
    unittest.main()
