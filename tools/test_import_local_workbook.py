"""Tests use a temporary synthetic workbook, never the user's Excel or dev-state."""
import contextlib
import hashlib
import importlib.util
import io
import json
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path
from unittest.mock import patch

from openpyxl import Workbook
from openpyxl.utils.datetime import to_excel

spec = importlib.util.spec_from_file_location("local_importer", Path(__file__).with_name("import-local-workbook.py"))
importer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(importer)


class DateTests(unittest.TestCase):
    def test_indonesian_and_english_months(self):
        for value, expected in [("4 Desember 2026", "2026-12-04"), ("02 Januari 2025", "2025-01-02"), ("16 Dec 2025", "2025-12-16"), ("24 januari 2024", "2024-01-24")]:
            with self.subTest(value=value):
                self.assertEqual(importer.iso(value), expected)

    def test_native_dates_iso_and_excel_serial(self):
        for value in [date(2026, 12, 4), datetime(2026, 12, 4, 12), "2026-12-04", to_excel(datetime(2026, 12, 4))]:
            with self.subTest(value=value):
                self.assertEqual(importer.iso(value), "2026-12-04")

    def test_blank_and_impossible_dates_stay_empty(self):
        for value in [None, "", "-", "TBC", "30 Februari 2026", "2026-02-30", "32 Desember 2026", "bukan tanggal"]:
            with self.subTest(value=value):
                self.assertEqual(importer.iso(value), "")

    def test_normalization_and_stable_identifiers(self):
        self.assertEqual(importer.norm(" QA / Team-01 "), "qateam01")
        self.assertEqual(importer.ident("row-", "a"), importer.ident("row-", "a"))
        self.assertNotEqual(importer.ident("row-", "a"), importer.ident("row-", "b"))


class WorkbookTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix="prisma-unit-")
        cls.directory = Path(cls.temp.name)
        cls.workbook = cls.directory / "fixture.xlsx"
        output = cls.directory / "output"
        output.mkdir()
        book = Workbook()
        book.active.title = "Dashboard Project"
        book.active.append(["id", "panel", "name", "status", "score"])
        book.active.append(["mks", "left", "MKS", "On Track", "100%"])
        for name in ["New NDS", "Aplikasi Mitra Kerja Sama (MKS)", "BRIMEN", "Brisurf Fitur Migrasi ESB ", "QFN", "Support Monitoring (PPO)", "ISG", "BRISPOT", "EFS", "SSL", "BRI Merchant", "BRIMO AI", "BENDI", "Data Tim Project Keseluruhan", "Tracking Visit Tim Project BRI", "Tracking Visit Project BRI - Le", "Master Jadwal 1-on-1"]:
            book.create_sheet(name)
        roster = book["Data Tim Project Keseluruhan"]
        roster.append([])
        roster.append(["No", "Project", "Status", "Start", "End", "Name", "Role", "PIC"])
        roster.append([1, "MKS", "Ongoing", "", "16 Desember 2026", "Test Alpha", "QA", "PM sumber"])
        roster.append([2, None, None, None, None, "Test Alpha", "QA"])
        roster.append([3, None, None, None, None, "Test Beta", "BE"])
        roster.append([4, "BENDI", "Internal", "", "", "Test Internal", "Support", "PIC internal"])
        roster.append([None, None, None, None, None, "PIC", "Team"])
        roster.append([None, None, None, None, None, "Not An Employee", "Mapping only"])
        sheet = book["Aplikasi Mitra Kerja Sama (MKS)"]
        for row, name, joined, start in [(6, "Test Alpha", "10 Januari 2025", "20 Januari 2025"), (7, "Test Beta", "10 Februari 2025", "20 Januari 2025"), (8, "Old Roster Only", "1 Januari 2025", "1 Januari 2025")]:
            for column, value in [(4, name), (5, "QA"), (10, joined), (11, start)]:
                sheet.cell(row, column, value)
        book["BENDI"].cell(3, 4, "Test Internal")
        book["BENDI"].cell(3, 9, "1 Januari 2020")
        book["EFS"].cell(2, 3, "Test EFS")
        book["EFS"].cell(2, 4, "QA")
        visits = book["Tracking Visit Tim Project BRI"]
        visits.cell(3, 2, "MKS")
        visits.cell(3, 3, "1 Juni 2026")
        visits.cell(3, 4, "Alignment")
        visits.cell(3, 6, "PM sumber")
        visits.cell(3, 9, "Recap asli fixture")
        visits.cell(4, 2, "MKS")  # Undated rows must not become today's visit.
        visits.cell(4, 9, "Tanpa tanggal")
        tasks = book["Master Jadwal 1-on-1"]
        for row, name, project, status in [(2, "Test Alpha", "MKS", "Selesai"), (3, "Test Other", "NDS", "Selesai"), (4, "Test Beta", "MKS", "Belum Dijadwalkan")]:
            for column, value in [(1, row), (2, name), (3, "QA"), (4, project), (8, "PM sumber"), (13, status)]:
                tasks.cell(row, column, value)
        book.save(cls.workbook)
        book.close()
        before = hashlib.sha256(cls.workbook.read_bytes()).hexdigest()
        with patch.object(importer, "ROOT", output), patch("sys.argv", ["import-local-workbook.py", str(cls.workbook)]), contextlib.redirect_stdout(io.StringIO()):
            importer.main()
        cls.unchanged = before == hashlib.sha256(cls.workbook.read_bytes()).hexdigest()
        read = lambda name: json.loads((output / name).read_text(encoding="utf-8"))
        cls.data = read("dev-preview.json")
        cls.projects = read("dev-data.json")
        cls.tasks = read("dev-import-tasks.json")
        cls.report = read("dev-import-report.json")

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_original_workbook_is_unchanged(self):
        self.assertTrue(self.unchanged)

    def test_billing_schema_and_values_are_preserved(self):
        self.assertEqual(self.projects, [{"id": "mks", "panel": "left", "name": "MKS", "status": "On Track", "score": "100%"}])

    def test_duplicate_rows_and_pic_mapping_are_not_extra_employees(self):
        names = [member["name"] for member in self.data["members"]]
        self.assertEqual(len(names), 4)
        self.assertEqual(names.count("Test Alpha"), 1)
        self.assertNotIn("Not An Employee", names)
        self.assertNotIn("Old Roster Only", names)

    def test_explicit_sdo_project_dates_and_source_pic_are_kept_distinct(self):
        member = next(m for m in self.data["members"] if m["name"] == "Test Alpha")
        self.assertEqual(member["joined"], "2025-01-10")
        self.assertEqual(member["placements"][0]["start"], "2025-01-20")
        self.assertEqual(member["projectPic"], "PM sumber")
        self.assertEqual(member["onboardingPic"], "")

    def test_missing_dates_are_not_invented(self):
        member = next(m for m in self.data["members"] if m["name"] == "Test EFS")
        self.assertEqual(member["joined"], "")
        self.assertEqual(member["placements"][0]["start"], "")

    def test_invalid_date_order_is_flagged_without_rewriting(self):
        member = next(m for m in self.data["members"] if m["name"] == "Test Beta")
        self.assertEqual(member["placements"][0]["start"], "2025-01-20")
        self.assertIn("lebih awal", member["issues"][0])

    def test_visits_preserve_dates_results_and_provenance(self):
        self.assertEqual(len(self.data["visits"]), 1)
        visit = self.data["visits"][0]
        self.assertEqual(visit["date"], "2026-06-01")
        self.assertEqual(visit["result"], "Recap asli fixture")
        self.assertEqual(visit["source"]["row"], 3)
        self.assertEqual(visit["nextAction"], "")
        self.assertEqual(len(self.report["skippedVisits"]), 1)

    def test_only_linked_pm_tasks_are_imported_with_original_status(self):
        self.assertEqual(len(self.tasks), 2)
        self.assertEqual([t["changes"]["status"] for t in self.tasks], ["done", "todo"])
        self.assertTrue(all(t["changes"]["projectId"] == "mks" for t in self.tasks))
        self.assertTrue(all("PM sumber" in t["changes"]["description"] for t in self.tasks))


if __name__ == "__main__":
    unittest.main(verbosity=2)
