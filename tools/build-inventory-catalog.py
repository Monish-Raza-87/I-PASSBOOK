#!/usr/bin/env python3
"""Regenerate inventory-catalog.js from the Inventory report .xlsx.

Usage:
  python tools/build-inventory-catalog.py "C:/Users/.../Product Price and Inventory Report (2).xlsx"

Reads Sheet1 from the header row (row 14: Item ID / Item Description) to the
"Report Ends" footer and writes a compact classic-script snapshot:

  [Item ID, Item Name, Pre-filled unit cost (0 = not available), UOM]

Cost priority follows the report's own pricing columns:
  Price -> Default Price -> Average Price -> In Last Price ->
  Regular Buying Price -> Wholesale Buying Price -> Out Average -> Out Last.

The app treats these as suggestions/prefill only: the user can always type a
custom item or edit the unit cost on a Costing line.
"""
import json
import sys
import openpyxl

DEFAULT = r"C:\Users\Indro\Downloads\Product Price and Inventory Report (2).xlsx"
OUT = "inventory-catalog.js"
COST_COLS = (11, 12, 19, 20, 13, 14, 21, 22)


def positive(value):
    if value is None or value == "":
        return 0.0
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0.0
    return number if number > 0 else 0.0


def clean(value):
    return "" if value is None else str(value).strip()


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else DEFAULT
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    # The older workbook used a single Sheet1. The live Google Sheet export has
    # many tabs; its SKU+pricing master is "Daily Product Price and Inventory"
    # (truncated to 31 chars by Excel). Prefer that tab, then Sheet1, then scan.
    names = list(wb.sheetnames)
    ws = None
    for name in names:
        if "daily product price" in name.lower():
            ws = wb[name]
            break
    if ws is None and "Sheet1" in names:
        ws = wb["Sheet1"]
    if ws is None:
        for name in names:
            cand = wb[name]
            probe = list(cand.iter_rows(min_row=1, max_row=30, values_only=True))
            if any([clean(v).lower() for v in row[:2]] == ["item id", "item description"] for row in probe):
                ws = cand
                break
    if ws is None:
        raise SystemExit("Could not find a sheet with the Item ID / Item Description header row")

    rows = list(ws.iter_rows(values_only=True))
    header_at = None
    for i, row in enumerate(rows):
        cells = [clean(v).lower() for v in row[:4]]
        if cells[:2] == ["item id", "item description"]:
            header_at = i + 1
            break
    if header_at is None:
        raise SystemExit("Could not find the Item ID / Item Description header row")

    items = []
    seen = set()
    for row in rows[header_at:]:
        iid = clean(row[0]) if len(row) > 0 else ""
        name = clean(row[1]) if len(row) > 1 else ""
        if not iid or not name:
            continue
        low = iid.lower()
        # Footer / export marker rows (older xlsx: "Report Ends"; live sheet:
        # "Last Updated At :" with the timestamp in the description column).
        if low == "report ends" or low.startswith("last updated"):
            continue
        if iid in seen:
            continue
        seen.add(iid)
        cost = 0.0
        for idx in COST_COLS:
            if idx < len(row):
                cost = positive(row[idx])
                if cost:
                    break
        cost = round(cost + 1e-9, 2) if cost else 0
        uom = clean(row[4]) if len(row) > 4 else ""
        items.append([iid, name, cost, uom])

    items.sort(key=lambda item: (item[0].lower(), item[1].lower()))

    def js(value):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))

    lines = [
        "// I-PASSBOOK Inventory item master (offline snapshot).",
        f"// Source: {src.replace(chr(92), '/').split('/')[-1]}, {ws.title}, from the Item ID header row.",
        f"// {len(items)} items. Each entry: [Item ID, Item Name, Pre-filled unit cost (0 = not available), UOM].",
        "// Cost priority in the report: Price -> Default Price -> Average Price -> In Last Price",
        "//   -> Regular Buying Price -> Wholesale Buying Price -> Out Average -> Out Last.",
        '// Regenerate with: python tools/build-inventory-catalog.py "<report.xlsx>"',
        "var INVENTORY_CATALOG = [",
    ]
    for i, item in enumerate(items):
        lines.append("  " + js(item) + ("," if i < len(items) - 1 else ""))
    lines.append("];")
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")
    print(f"wrote {OUT}: {len(items)} items")


if __name__ == "__main__":
    main()
