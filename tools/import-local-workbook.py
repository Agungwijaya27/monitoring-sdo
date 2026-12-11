"""Read the user's workbook into ignored local preview files, without editing the source."""
import argparse
import hashlib
import json
import re
from collections import Counter
from datetime import date, datetime
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.utils.datetime import from_excel

ROOT = Path(__file__).resolve().parent
MONTHS = {name: index for index, names in enumerate([
    "januari january jan", "februari february feb", "maret march mar", "april apr",
    "mei may", "juni june jun", "juli july jul", "agustus august agu ags aug",
    "september sep sept", "oktober october okt oct", "november nov", "desember december des dec",
], 1) for name in names.split()}


def text(value):
    return str(value).strip() if value is not None else ""


def norm(value):
    return re.sub(r"[^a-z0-9]", "", text(value).lower())


def ident(prefix, value):
    return prefix + hashlib.sha256(value.encode()).hexdigest()[:16]


def iso(value):
    if isinstance(value, (date, datetime)):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, (int, float)) and 30000 < value < 70000:
        return from_excel(value).strftime("%Y-%m-%d")
    value = text(value).lower()
    if not value or value in {"-", "tbc", "none"}:
        return ""
    try:
        return date.fromisoformat(value[:10]).isoformat()
    except ValueError:
        pass
    match = re.fullmatch(r"(\d{1,2})\s+([a-z]+)\s+(\d{4})", value)
    if match and match[2] in MONTHS:
        try:
            return date(int(match[3]), MONTHS[match[2]], int(match[1])).isoformat()
        except ValueError:
            pass
    return ""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    args = parser.parse_args()
    book = load_workbook(args.workbook, read_only=True, data_only=True)
    cache = {}

    def rows(sheet):
        if sheet not in cache:
            cache[sheet] = [list(row) for row in book[sheet].iter_rows(values_only=True)]
        return cache[sheet]

    def cell(row, column):
        return row[column - 1] if len(row) >= column else None

    # The workbook already contains the exact schema expected by the billing dashboard.
    dashboard = rows("Dashboard Project")
    headers = [text(v) for v in dashboard[0]]
    projects = [{key: text(cell(row, i + 1)) for i, key in enumerate(headers) if key}
                for row in dashboard[1:] if cell(row, 1)]
    catalogue = {p["id"]: {"id": p["id"], "name": p["name"]} for p in projects}
    aliases = {
        "mks": "mks", "mitrakerjasama": "mks", "aplikasimitrakerjasamamks": "mks",
        "mitraaplikasikerjasama": "mks", "nds": "nds", "newnds": "nds", "brimen": "brimen",
        "ppo": "ppo", "supportmonitoringppo": "ppo", "timriskppo": "ppo", "ppobri": "ppo",
        "qfn": "qfn", "qfn3": "qfn", "isg": "isg", "brispot": "brispot", "efs": "efs",
        "ssl": "brissl", "brissl": "brissl", "sslautomation": "brissl", "bendi": "bendi",
        "internal": "bendi", "internalsdo": "bendi", "internalbendi": "bendi",
        "qlola": "qlola", "newqlola": "qlola", "qcash": "qcash", "opsconsole": "opsconsole",
        "brisurf": "brisurf-esb", "brisurfesb": "brisurf-esb", "brisurffiturmigrasiesb": "brisurf-esb",
        "brimoai": "brimo-ai", "brimerchant": "bri-merchant", "merchantai": "bri-merchant",
        "pis": "pis", "pengadaanndsprojectpis": "pis", "pengadaanmksprojectbrimen": "brimen",
    }
    extra_names = {"bendi": "BENDI", "brisurf-esb": "BRISURF ESB", "brimo-ai": "BRIMO AI", "bri-merchant": "BRI Merchant", "pis": "PIS", "opsconsole": "OpsConsole", "qlola": "QLOLA"}

    def project(value):
        key = aliases.get(norm(value)) or ident("project-", norm(value))
        catalogue.setdefault(key, {"id": key, "name": extra_names.get(key, text(value))})
        return key

    def project_name(key):
        # Keep the familiar team labels even when the billing card has a longer name.
        return {"qfn": "QFN", "ppo": "PPO", "brissl": "SSL"}.get(key, catalogue[key]["name"])

    # Only explicit SDO/project date columns are mapped. A generic 'Join Date' is not
    # silently interpreted as both dates, and a contract date is never an onboarding date.
    specs = [
        ("New NDS", "NDS", 6, 3, 4, None, 10, 11),
        ("Aplikasi Mitra Kerja Sama (MKS)", "MKS", 5, 4, 5, 10, 11, None),
        ("BRIMEN", "BRIMEN", 7, 3, 4, 11, 10, None),
        ("Brisurf Fitur Migrasi ESB ", "BRISURF ESB", 5, 3, 4, 9, 10, None),
        ("QFN", "QFN", 5, 3, 4, 8, 9, None),
        ("Support Monitoring (PPO)", "PPO", 5, 2, 3, 5, 6, None),
        ("ISG", "ISG", 5, 2, 3, 6, 7, None),
        ("BRISPOT", "BRISPOT", 5, 3, 4, 9, 10, None),
        ("EFS", "EFS", 1, 3, 4, 9, 10, None),
        ("SSL", "SSL", 6, 2, 3, 4, 5, None),
        ("BRI Merchant", "BRI Merchant", 1, 2, 3, 4, 5, None),
        ("BRIMO AI", "BRIMO AI", 1, 2, 3, 4, 5, None),
    ]
    details = {}
    for sheet, label, header, name_col, role_col, sdo_col, start_col, end_col in specs:
        pid = project(label)
        for index, row in enumerate(rows(sheet)[header:], header + 1):
            name = text(cell(row, name_col))
            if not name or norm(name) in {"names", "nama", "total", "jumlahteam"}:
                continue
            details[(pid, norm(name))] = {
                "name": name, "role": text(cell(row, role_col)),
                "joined": iso(cell(row, sdo_col)) if sdo_col else "",
                "start": iso(cell(row, start_col)), "end": iso(cell(row, end_col)) if end_col else "",
                "source": {"sheet": sheet, "row": index},
            }
    # BENDI is an internal team; its generic Join Date can establish SDO tenure,
    # but is not used as a client/project onboarding date.
    for index, row in enumerate(rows("BENDI")[2:], 3):
        if cell(row, 4):
            details[("bendi", norm(cell(row, 4)))] = {"name": text(cell(row, 4)), "role": text(cell(row, 5)), "joined": iso(cell(row, 9)), "start": "", "end": "", "source": {"sheet": "BENDI", "row": index}}

    members = []
    seen = set()
    master = rows("Data Tim Project Keseluruhan")
    pid = ""
    pic = ""
    contract_end = ""
    for index, row in enumerate(master[2:], 3):
        if norm(cell(row, 6)) == "pic" and norm(cell(row, 7)) == "team":
            break  # The sheet has a second, unrelated PIC mapping table below the roster.
        if cell(row, 2):
            pid = project(cell(row, 2))
            pic = ""
            contract_end = iso(cell(row, 5))
        if cell(row, 8):
            pic = text(cell(row, 8))
        name = text(cell(row, 6))
        if not name or not pid or (pid, norm(name)) in seen:
            continue
        seen.add((pid, norm(name)))
        detail = details.get((pid, norm(name)), {})
        members.append({"id": ident("excel-", pid + norm(name)), "name": name,
                        "role": text(cell(row, 7)) or detail.get("role", ""),
                        "joined": detail.get("joined", ""), "imported": True,
                        "projectPic": pic, "onboardingPic": "", "contractEnd": contract_end, "sources": [{"sheet": "Data Tim Project Keseluruhan", "row": index}] + ([detail["source"]] if detail else []),
                        "placements": [{"projectId": pid, "project": project_name(pid), "client": "SDO" if pid == "bendi" else "BRI", "start": detail.get("start", ""), "end": detail.get("end", "")} ]})
    # Complete projects absent from the recap. Within a project, the recap remains
    # authoritative: alternate spelling or an old roster must not inflate the team.
    master_projects = {m["placements"][-1]["projectId"] for m in members}
    for (pid, name_key), detail in details.items():
        if pid in master_projects or any(norm(m["name"]) == name_key for m in members):
            continue
        members.append({"id": ident("excel-", pid + name_key), "name": detail["name"], "role": detail["role"], "joined": detail["joined"], "imported": True, "projectPic": "", "onboardingPic": "", "sources": [detail["source"]],
                        "placements": [{"projectId": pid, "project": project_name(pid), "client": "BRI", "start": detail["start"], "end": detail["end"]}]})

    visits = []
    skipped_visits = []
    for sheet, start, columns in [
        ("Tracking Visit Tim Project BRI", 2, {"project": 2, "date": 3, "purpose": 4, "activities": 5, "pic": 6, "contact": 7, "result": 9}),
        ("Tracking Visit Project BRI - Le", 2, {"project": 2, "date": 3, "pic": 4, "contact": 5, "result": 6}),
    ]:
        for index, row in enumerate(rows(sheet)[start:], start + 1):
            values = {key: cell(row, col) for key, col in columns.items()}
            if not values.get("project"):
                continue
            visit_date = iso(values.get("date"))
            if not visit_date:
                skipped_visits.append({"sheet": sheet, "row": index, "reason": "Tanggal kunjungan belum valid/terisi"})
                continue
            result = text(values.get("result"))
            purpose = text(values.get("purpose"))
            visits.append({"id": ident("visit-excel-", sheet + str(index)), "date": visit_date,
                           "projectId": project(values["project"]), "pic": text(values.get("pic")), "location": "", "contact": text(values.get("contact")),
                           "purpose": purpose, "activities": text(values.get("activities")), "result": result,
                           "nextAction": "", "nextDate": "", "followUpDone": False, "imported": True,
                           "source": {"sheet": sheet, "row": index}})

    tasks = []
    dashboard_ids = {p["id"] for p in projects}
    for index, row in enumerate(rows("Master Jadwal 1-on-1")[1:], 2):
        if not cell(row, 2) or not cell(row, 4) or not isinstance(cell(row, 1), (int, float)):
            continue
        pid = project(cell(row, 4))
        if pid not in dashboard_ids:
            continue
        status = norm(cell(row, 13))
        tasks.append({"id": ident("t_xlsx", str(index)), "changes": {
            "title": "1-on-1: " + text(cell(row, 2)), "projectId": pid,
            "status": "done" if status == "selesai" else "doing" if status in {"proses", "dalamproses"} else "todo",
            "priority": "medium", "assignee": "", "due": iso(cell(row, 10)),
            "description": "\n".join(["PM penanggung jawab: " + (text(cell(row, 8)) or "Belum diisi"), "Role: " + text(cell(row, 3)), "Status Excel: " + text(cell(row, 13)), text(cell(row, 14)), f"Sumber: Master Jadwal 1-on-1, baris {index}"]),
        }})
    issues = []
    for member in members:
        placement = member["placements"][-1]
        member["issues"] = []
        if member["joined"] and placement["start"] and placement["start"] < member["joined"]:
            member["issues"].append("Tanggal Join Project lebih awal dari Join SDO pada file sumber.")
        if member.get("contractEnd") and placement["start"] > member["contractEnd"]:
            member["issues"].append("Tanggal Join Project melewati akhir periode kontrak pada rekap. Perlu cek tanggal/tahun di Excel.")
        if member["joined"] > date.today().isoformat():
            member["issues"].append("Tanggal Join SDO masih di masa depan pada file sumber.")
        issues.extend({"memberId": member["id"], "issue": issue} for issue in member["issues"])
    source = {"file": args.workbook.name, "importedAt": datetime.now().isoformat(timespec="seconds"), "notes": [
        "Daftar utama: Data Tim Project Keseluruhan, ditambah tab project yang lebih lengkap.",
        "PIC project berasal dari kolom PIC rekap; PIC pendamping onboarding tetap kosong karena tidak dinyatakan di sumber.",
        "Tanggal yang tidak tersedia tetap kosong, bukan dianggap belum onboarding.",
        "Lokasi dan tindak lanjut kunjungan tidak diperkirakan dari isi recap.",
    ]}
    report = {"source": source, "counts": {"billingProjects": len(projects), "members": len(members), "teamProjects": len({m["placements"][-1]["projectId"] for m in members}), "visits": len(visits), "pmActivities": len(tasks), "missingJoinSDO": sum(not m["joined"] for m in members), "missingJoinProject": sum(not m["placements"][-1]["start"] for m in members)}, "dateIssues": issues, "skippedVisits": skipped_visits, "perProject": dict(Counter(m["placements"][-1]["project"] for m in members))}
    payload = {"source": source, "members": members, "visits": visits, "projects": list(catalogue.values())}
    for name, data in [("dev-preview.json", payload), ("dev-data.json", projects), ("dev-import-tasks.json", tasks), ("dev-import-report.json", report)]:
        (ROOT / name).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    book.close()
    print(json.dumps({"counts": report["counts"], "dateIssues": len(issues), "skippedVisits": len(skipped_visits), "perProject": report["perProject"]}, ensure_ascii=True))


if __name__ == "__main__":
    main()
