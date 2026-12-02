"""Mengekspor tab Project Billing Tracker 2026 dari file Excel ke JSON (hanya membaca file).

Pakai:  python tools/export-billing-xlsx.py "<file.xlsx>" <keluaran.json>

Bentuk keluaran sama dengan yang dibaca apps-script/Billing.gs:
  [{"r": nomor baris, "hidden": true/false, "v": [nilai sel kolom A, B, C, ...]}]
Tanggal ditulis "D:YYYY-MM-DD".
"""
import json
import sys
import datetime as dt
import warnings

import openpyxl

warnings.filterwarnings("ignore")
SHEET = "Project Billing Tracker 2026"


def cell(v):
    if isinstance(v, (dt.datetime, dt.date)):
        return "D:" + v.strftime("%Y-%m-%d")
    return v


def main():
    wb = openpyxl.load_workbook(sys.argv[1], data_only=True)
    ws = wb[SHEET]
    last_col = 23
    rows = []
    for r in range(1, ws.max_row + 1):
        vals = [cell(ws.cell(r, c).value) for c in range(1, last_col + 1)]
        if all(v in (None, "") for v in vals) and r > 80:
            continue
        rows.append({"r": r, "hidden": bool(ws.row_dimensions[r].hidden), "v": vals})
    while rows and all(v in (None, "") for v in rows[-1]["v"]):
        rows.pop()
    with open(sys.argv[2], "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False)
    print(f"{len(rows)} baris diekspor ({sum(1 for x in rows if x['hidden'])} tersembunyi)")


main()
