import io
import zipfile
from typing import Any
from xml.sax.saxutils import escape


def _col_letter(col_idx: int) -> str:
    """1-based column index -> Excel column letters (A, B, ..., AA)."""
    out = ""
    n = col_idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def _sheet_xml(rows: list[list[Any]]) -> bytes:
    parts = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
        "<sheetData>",
    ]
    for r_idx, row in enumerate(rows, start=1):
        parts.append(f'<row r="{r_idx}">')
        for c_idx, val in enumerate(row, start=1):
            ref = f"{_col_letter(c_idx)}{r_idx}"
            if isinstance(val, bool):
                parts.append(f'<c r="{ref}" t="b"><v>{1 if val else 0}</v></c>')
            elif isinstance(val, (int, float)):
                parts.append(f'<c r="{ref}"><v>{val}</v></c>')
            else:
                txt = escape(str(val if val is not None else ""))
                parts.append(f'<c r="{ref}" t="inlineStr"><is><t>{txt}</t></is></c>')
        parts.append("</row>")
    parts.append("</sheetData></worksheet>")
    return "".join(parts).encode("utf-8")


def build_xlsx_workbook(sheets: list[tuple[str, list[list[Any]]]]) -> bytes:
    """
    Builds a valid multi-sheet OpenXML .xlsx workbook in memory with zero external deps.
    `sheets` is a list of (sheet_name, rows) where each row is a list of cell values.
    """
    safe_sheets: list[tuple[str, list[list[Any]]]] = []
    seen_names: set[str] = set()
    for raw_name, rows in sheets:
        name = "".join(ch for ch in raw_name if ch not in r'[]:*?/\\')[:31].strip() or "Sheet"
        base = name
        idx = 2
        while name in seen_names:
            suffix = f"_{idx}"
            name = f"{base[: 31 - len(suffix)]}{suffix}"
            idx += 1
        seen_names.add(name)
        safe_sheets.append((name, rows))

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        content_types = [
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
            '<Default Extension="xml" ContentType="application/xml"/>',
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
        ]
        wb_sheets = []
        wb_rels = []
        for idx, (name, rows) in enumerate(safe_sheets, start=1):
            part_path = f"xl/worksheets/sheet{idx}.xml"
            zf.writestr(part_path, _sheet_xml(rows))
            content_types.append(
                f'<Override PartName="/{part_path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            )
            wb_sheets.append(f'<sheet name="{escape(name)}" sheetId="{idx}" r:id="rId{idx}"/>')
            wb_rels.append(
                f'<Relationship Id="rId{idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{idx}.xml"/>'
            )

        content_types.append("</Types>")
        zf.writestr("[Content_Types].xml", "".join(content_types))

        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>",
        )

        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{''.join(wb_sheets)}</sheets>"
            "</workbook>",
        )

        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f"{''.join(wb_rels)}"
            "</Relationships>",
        )

    return buf.getvalue()
