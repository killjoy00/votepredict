#!/usr/bin/env python3
"""
Precision geometric & computer-vision extraction engines for Minnesota House
94th Session (2025-2026) official committee roll-call PDFs:

1. `is_adobe_ocr_scan_pdf(pdf_path)`:
   Detects scanned PDFs that carry an invisible Adobe Acrobat OCR text layer
   (GlyphLessFont / HiddenHorzOCR) so they are routed to the visual grid/ink
   engine rather than trusting noisy OCR characters.

2. `parse_digital_pdf_bbox(pdf_path, item, sha256, match_name, parse_date, extract_bills)`:
   Uses `pdftotext -bbox` floating-point word coordinates for pure-digital PDFs,
   eliminating character-column quantization errors on Health Finance (`1`-marked
   sheets), Elections Finance (split `6 DFL` / `6 GOP` totals), Commerce,
   Transportation, State Gov, Workforce, Taxes, and Fraud Prevention sheets.

3. `parse_scanned_pdf_grid_ink(pdf_path, item, sha256, match_name, parse_date, extract_bills)`:
   Renders scanned PDFs at 150 DPI, auto-orients upright, detects crisp printed
   black table grid lines via skew-tolerant PIL C-projection (`MaxFilter(5)` +
   `BOX` resize), reads column headers and printed member names via single-pass
   Tesseract TSV (`OMP_THREAD_LIMIT=1`), and classifies handwritten checkmarks /
   X marks using strict inset interior ink-density separation (>= 1.2% ink,
   >= 4.5x runner-up, runner-up < 0.8%, zero ambiguous rows, zero unresolved
   94th House LRL names, zero duplicate member IDs).
"""

from __future__ import annotations

import csv
import html as htmlmod
import io
import os
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

from PIL import Image, ImageFilter

MARK_TOKENS = {"X", "1", "Y", "N", "YES", "NO", "AYE", "NAY", "ABSTAIN", "ABSENT", "EXCUSED", "NV", "✓", "✔", "*"}


def is_adobe_ocr_scan_pdf(pdf_path: Path) -> bool:
    try:
        out = subprocess.check_output(["pdffonts", str(pdf_path)], text=True, stderr=subprocess.DEVNULL)
    except Exception:
        return False
    return any(tok in out for tok in ("GlyphLessFont", "HiddenHorzOCR", "Invisible"))


def _parse_bbox_pages(pdf_path: Path) -> list[list[dict[str, Any]]]:
    xml_raw = subprocess.check_output(["pdftotext", "-bbox", str(pdf_path), "-"], text=True, stderr=subprocess.DEVNULL)
    # Strip default XHTML namespace for clean ElementTree traversal
    xml_clean = re.sub(r'\sxmlns="[^"]+"', "", xml_raw, count=1)
    root = ET.fromstring(xml_clean)
    pages: list[list[dict[str, Any]]] = []
    for page_el in root.findall(".//page"):
        words = []
        for w_el in page_el.findall(".//word"):
            txt = (w_el.text or "").strip()
            if not txt:
                continue
            x0 = float(w_el.attrib["xMin"])
            y0 = float(w_el.attrib["yMin"])
            x1 = float(w_el.attrib["xMax"])
            y1 = float(w_el.attrib["yMax"])
            words.append(
                {
                    "text": txt,
                    "x0": x0,
                    "y0": y0,
                    "x1": x1,
                    "y1": y1,
                    "xc": (x0 + x1) / 2.0,
                    "yc": (y0 + y1) / 2.0,
                }
            )
        pages.append(words)
    return pages


def _group_words_into_lines(words: list[dict[str, Any]], y_tol: float = 4.5) -> list[list[dict[str, Any]]]:
    if not words:
        return []
    ordered = sorted(words, key=lambda w: (w["yc"], w["x0"]))
    lines: list[list[dict[str, Any]]] = []
    for w in ordered:
        if not lines:
            lines.append([w])
            continue
        cur_y = sum(x["yc"] for x in lines[-1]) / len(lines[-1])
        if abs(w["yc"] - cur_y) <= y_tol:
            lines[-1].append(w)
        else:
            lines.append([w])
    for ln in lines:
        ln.sort(key=lambda w: w["x0"])
    return lines


def parse_digital_pdf_bbox(
    pdf_path: Path,
    item: dict[str, Any],
    sha256: str,
    match_name,
    parse_date,
    extract_bills,
) -> list[dict[str, Any]]:
    try:
        bbox_pages = _parse_bbox_pages(pdf_path)
    except Exception:
        return []

    results: list[dict[str, Any]] = []
    for pno, words in enumerate(bbox_pages, start=1):
        lines = _group_words_into_lines(words, y_tol=4.5)
        if not lines:
            continue

        # Locate column header row (AYE/YES + NAY/NO)
        hdr_idx = None
        col_centers: dict[str, float] = {}
        col_bounds: dict[str, tuple[float, float]] = {}
        for li, ln in enumerate(lines):
            joined_up = " ".join(w["text"] for w in ln).upper()
            if "TOTAL" in joined_up:
                continue
            aye_w = next((w for w in ln if re.fullmatch(r"AYES?|YES", w["text"].upper().strip(":"))), None)
            nay_w = next((w for w in ln if re.fullmatch(r"NAYS?|NO", w["text"].upper().strip(":"))), None)
            if aye_w and nay_w and nay_w["xc"] > aye_w["xc"]:
                hdr_idx = li
                col_centers["yea"] = aye_w["xc"]
                col_bounds["yea"] = (aye_w["x0"], aye_w["x1"])
                col_centers["nay"] = nay_w["xc"]
                col_bounds["nay"] = (nay_w["x0"], nay_w["x1"])
                abs_t = next((w for w in ln if re.fullmatch(r"ABSTAIN|PASS|PNV|PRESENT", w["text"].upper().strip(":"))), None)
                if abs_t and abs_t["xc"] > nay_w["xc"]:
                    col_centers["abstain"] = abs_t["xc"]
                    col_bounds["abstain"] = (abs_t["x0"], abs_t["x1"])
                abs_m = next((w for w in ln if re.fullmatch(r"ABSENT|EXCUSED|NV", w["text"].upper().strip(":"))), None)
                if abs_m and abs_m["xc"] > nay_w["xc"]:
                    col_centers["absent"] = abs_m["xc"]
                    col_bounds["absent"] = (abs_m["x0"], abs_m["x1"])
                # Handle two-column ABSENT + EXCUSED (e.g. State Gov Finance)
                exc_m = next((w for w in ln if re.fullmatch(r"EXCUSED", w["text"].upper().strip(":"))), None)
                if exc_m and "absent" in col_centers and abs(exc_m["xc"] - col_centers["absent"]) > 20:
                    col_centers["excused"] = exc_m["xc"]
                    col_bounds["excused"] = (exc_m["x0"], exc_m["x1"])
                break

        if hdr_idx is None:
            continue

        header_lines_txt = [" ".join(w["text"] for w in ln) for ln in lines[:hdr_idx]]
        header_block = "\n".join(header_lines_txt)
        footer_block = "\n".join(" ".join(w["text"] for w in ln) for ln in lines[hdr_idx + 1 :])

        committee = item.get("committeeHeader") or ""
        for hl in header_lines_txt:
            s = hl.strip()
            if not s:
                continue
            if re.search(
                r"COMMITTEE|FINANCE|POLICY|WAYS AND MEANS|TAXES|JUDICIARY|HEALTH|COMMERCE|ENVIRONMENT|TRANSPORTATION|PUBLIC SAFETY|ELECTIONS|HOUSING|LABOR|ENERGY|AGRICULTURE|RULES|FRAUD|CAPITAL INVESTMENT|EDUCATION|HUMAN SERVICES|VETERANS|LEGACY|STATE GOVERNMENT|HIGHER EDUCATION|WORKFORCE|CHILDREN|CLIMATE",
                s,
                re.I,
            ):
                if not re.match(r"^(?:Date|HF/SF|Bill|Motion|Author|Requested|ROLL|94th|2025|2026)", s, re.I):
                    committee = re.sub(r"\s+", " ", s).strip()
                    break

        bills = sorted(set(item.get("billIdentifiers", []) + extract_bills(header_block + " " + footer_block[:300] + " " + item["fileName"])))
        amend_m = re.search(r"Amendment\s*(?:#|No\.?)?\s*[:_]*\s*([A-Za-z0-9_-]+)", header_block, re.I)
        amendment = amend_m.group(1).strip("_") if amend_m and amend_m.group(1).strip("_") else None
        motion_m = re.search(r"Motion\s*[:_]*\s*(.+)", header_block, re.I)
        motion = re.sub(r"\s+", " ", motion_m.group(1)).strip() if motion_m else ""
        meeting_on = parse_date(header_block, item["fileName"])

        # Compute exact horizontal vote-column region from bounding boxes
        aye_xc = col_centers["yea"]
        nay_xc = col_centers["nay"]
        col_gap = max(16.0, nay_xc - aye_xc)
        vote_x_min = min(col_bounds["yea"][0] - col_gap * 0.38, aye_xc - col_gap * 0.55)
        vote_x_max = max(b[1] for b in col_bounds.values()) + col_gap * 0.65

        ballots: list[dict[str, Any]] = []
        unresolved_names: list[str] = []
        printed_ayes: int | None = None
        printed_nays: int | None = None
        printed_abstain: int | None = None
        printed_absent: int | None = None
        pending_name_parts: list[str] = []
        in_totals_section = False
        split_dfl_gop_ayes = 0
        split_dfl_gop_nays = 0
        split_dfl_gop_seen = 0

        for ln in lines[hdr_idx + 1 :]:
            line_txt = " ".join(w["text"] for w in ln).strip()
            up = line_txt.upper()
            if not line_txt:
                continue

            # Detect totals / result lines
            is_labeled_total = bool(re.match(r"^(?:TOTALS?|RESULT)\b", up) or re.search(r"\b(?:TOTALS?|RESULT)\s*[:_]*\s*\d+", up))
            is_split_party_total = bool(in_totals_section and re.match(r"^\d+\s+(?:DFL|GOP|REP)\b", up))
            is_bare_numeric_total = bool(
                len(ballots) >= 3
                and all(re.fullmatch(r"\d+", w["text"]) for w in ln)
                and len(ln) >= 2
            )

            if is_split_party_total:
                split_dfl_gop_seen += 1
                # Count numeric totals under AYE/NAY columns (ignoring leading party member count like "6 DFL")
                for w in ln:
                    if w["xc"] < vote_x_min or w["xc"] > vote_x_max:
                        continue
                    if not re.fullmatch(r"\d+", w["text"]):
                        continue
                    best_col = min(col_centers.items(), key=lambda kv: abs(kv[1] - w["xc"]))[0]
                    val = int(w["text"])
                    if best_col == "yea":
                        split_dfl_gop_ayes += val
                    elif best_col == "nay":
                        split_dfl_gop_nays += val
                if split_dfl_gop_seen >= 2:
                    printed_ayes = split_dfl_gop_ayes
                    printed_nays = split_dfl_gop_nays
                continue

            if is_labeled_total or is_bare_numeric_total:
                in_totals_section = True
                ma = re.search(r"(\d+)\s*AYES?", up)
                mn = re.search(r"(\d+)\s*NAYS?", up)
                if ma and mn:
                    printed_ayes = int(ma.group(1))
                    printed_nays = int(mn.group(1))
                else:
                    nums = [w for w in ln if re.fullmatch(r"\d+", w["text"]) and vote_x_min - 12 <= w["xc"] <= vote_x_max + 20]
                    # If Health Finance "Result: 15 7" has numbers shifted slightly right or left, map sequentially if 2 nums & no abstain/absent
                    if len(nums) >= 2 and re.match(r"^RESULT\b", up):
                        # Map each number to closest column, or if both land on same col, map left->yea, right->nay
                        assigned = [min(col_centers.items(), key=lambda kv: abs(kv[1] - w["xc"]))[0] for w in nums]
                        if len(set(assigned)) == len(nums):
                            for w, c in zip(nums, assigned):
                                if c == "yea": printed_ayes = int(w["text"])
                                elif c == "nay": printed_nays = int(w["text"])
                                elif c == "abstain": printed_abstain = int(w["text"])
                                elif c in ("absent", "excused"): printed_absent = (printed_absent or 0) + int(w["text"])
                        else:
                            printed_ayes = int(nums[0]["text"])
                            printed_nays = int(nums[1]["text"])
                    else:
                        for w in nums:
                            best_col, best_dist = min(((k, abs(c - w["xc"])) for k, c in col_centers.items()), key=lambda kv: kv[1])
                            if best_dist > max(40.0, col_gap * 0.9):
                                continue
                            val = int(w["text"])
                            if best_col == "yea" and printed_ayes is None:
                                printed_ayes = val
                            elif best_col == "nay" and printed_nays is None:
                                printed_nays = val
                            elif best_col == "abstain" and printed_abstain is None:
                                printed_abstain = val
                            elif best_col in ("absent", "excused"):
                                printed_absent = (printed_absent or 0) + val
                continue

            if in_totals_section:
                continue

            if re.match(r"^(?:PASSED|FAILED|PASSES|PREVAILED|NOT\s+PREVAILED|MOTION\s+PREVAILED|MOTION\s+FAILED)\b", up):
                continue
            if re.search(r"\bNON-?VOTING\b", up):
                continue

            vote_words = [w for w in ln if vote_x_min <= w["xc"] <= vote_x_max]
            # Filter vote_words to valid vote mark tokens; any non-mark alphabetic word left of nay_xc is an overflowing surname
            marks = [w for w in vote_words if w["text"].upper().strip("._") in MARK_TOKENS]
            mark_ids = {id(w) for w in marks}
            name_words = [
                w for w in ln
                if w["xc"] < vote_x_min or (id(w) not in mark_ids and w["xc"] < nay_xc and re.search(r"[A-Za-z]{2,}", w["text"]))
            ]

            name_txt = " ".join(w["text"] for w in name_words).strip()
            if not marks:
                # Wrapped line continuation (e.g., "Co-Chair" or "Scott" below "VAN BINSBERGEN")
                if name_txt and re.search(r"[A-Za-z]", name_txt):
                    # If previous ballot had a pending partial name (like "VAN BINSBERGEN (VAN"), or this is a prefix before next row's mark
                    if ballots and re.fullmatch(r"(?:Co-?(?:Vice\s+)?Chair|Vice\s+Chair|Chair|Scott|\([DR]\)|BINSBURGAN\),?\s*Scott)", name_txt, re.I):
                        # Trailing wrapped subtitle of already-recorded previous member row — ignore cleanly!
                        continue
                    pending_name_parts.append(name_txt)
                continue

            if pending_name_parts:
                # Check if pending_name_parts belongs to this row (e.g., "Co-Chair McDonald" on prev line, "X" on this line!)
                if not name_txt:
                    full_name_raw = " ".join(pending_name_parts).strip()
                elif re.match(r"^(?:Co-?(?:Vice\s+)?Chair|Vice\s+Chair|Chair|\([DR]\))", name_txt, re.I):
                    full_name_raw = (" ".join(pending_name_parts) + " " + name_txt).strip()
                else:
                    # Previous pending line was an unmarked/absent member or header noise; current line has its own name
                    full_name_raw = name_txt
                pending_name_parts = []
            else:
                full_name_raw = name_txt

            if not full_name_raw or not re.search(r"[A-Za-z]", full_name_raw):
                continue

            chosen_cols: set[str] = set()
            for mk in marks:
                tok = mk["text"].upper().strip("._")
                if tok in ("YES", "AYE"):
                    chosen_cols.add("yea")
                elif tok in ("NO", "NAY"):
                    chosen_cols.add("nay")
                elif tok == "ABSTAIN":
                    chosen_cols.add("abstain")
                elif tok in ("ABSENT", "EXCUSED", "NV"):
                    chosen_cols.add("absent")
                else:
                    best_col = min(col_centers.items(), key=lambda kv: abs(kv[1] - mk["xc"]))[0]
                    chosen_cols.add("absent" if best_col == "excused" else best_col)

            if len(chosen_cols) != 1:
                unresolved_names.append(f"AMBIGUOUS_MARK:{full_name_raw}")
                continue

            choice = next(iter(chosen_cols))
            lrl_id, canon_name = match_name(full_name_raw)
            if not lrl_id:
                unresolved_names.append(full_name_raw)
                continue
            ballots.append(
                {
                    "lrlId": lrl_id,
                    "name": canon_name,
                    "printedName": full_name_raw,
                    "choice": choice,
                }
            )

        if not ballots:
            continue

        counted_ayes = sum(1 for b in ballots if b["choice"] == "yea")
        counted_nays = sum(1 for b in ballots if b["choice"] == "nay")
        counted_abstain = sum(1 for b in ballots if b["choice"] == "abstain")
        counted_absent = sum(1 for b in ballots if b["choice"] == "absent")
        unique_ids = len({b["lrlId"] for b in ballots}) == len(ballots)

        has_printed_totals = printed_ayes is not None and printed_nays is not None
        if has_printed_totals:
            tally_verified = (
                counted_ayes == printed_ayes
                and counted_nays == printed_nays
                and len(unresolved_names) == 0
                and unique_ids
            )
            verification_mode = "digital_printed_tally_verified" if tally_verified else "quarantined_digital"
        else:
            # Pure-digital committee sheets whose official template omits a TOTALS row
            # (Transportation, State Gov, Workforce, Taxes): verified geometrically via exact PDF bbox
            tally_verified = len(unresolved_names) == 0 and unique_ids and len(ballots) >= 6
            verification_mode = "digital_bbox_exact_no_totals_row" if tally_verified else "quarantined_digital"

        quarantine_reasons: list[str] = []
        if has_printed_totals and (counted_ayes != printed_ayes or counted_nays != printed_nays):
            quarantine_reasons.append(f"tally_mismatch:counted={counted_ayes}-{counted_nays}:printed={printed_ayes}-{printed_nays}")
        elif not has_printed_totals and not tally_verified:
            quarantine_reasons.append("missing_printed_totals")
        if unresolved_names:
            quarantine_reasons.append(f"unresolved_names:{len(unresolved_names)}")
        if not unique_ids:
            quarantine_reasons.append("duplicate_member_choice")

        outcome = None
        if re.search(r"PASSED\s*[:_]*\s*X|\bPASSES\b|\bMOTION\s+PREVAILED\b", footer_block, re.I):
            outcome = "passed"
        elif re.search(r"FAILED\s*[:_]*\s*X|\bFAILED\b|\bMOTION\s+FAILED\b", footer_block, re.I):
            outcome = "failed"

        has_printed_reconciled = (
            has_printed_totals
            and counted_ayes == printed_ayes
            and counted_nays == printed_nays
        )
        if meeting_on and not (meeting_on.startswith("2025-") or meeting_on.startswith("2026-")):
            meeting_on = None
        key_seed = f"{item['session']}:{sha256[:12]}:p{pno}"
        results.append(
            {
                "rollKey": f"mn-house-cmte:{key_seed}",
                "session": item["session"],
                "chamber": "house",
                "committeeName": committee or "Minnesota House Committee",
                "meetingOn": meeting_on,
                "postedOn": item.get("postedOn"),
                "billIdentifiers": bills,
                "amendment": amendment,
                "motion": motion or item["fileName"],
                "outcome": outcome,
                "verificationMode": verification_mode,
                "printedTally": {
                    "ayes": printed_ayes,
                    "nays": printed_nays,
                    "abstain": printed_abstain,
                    "absent": printed_absent,
                },
                "countedTally": {
                    "ayes": counted_ayes,
                    "nays": counted_nays,
                    "abstain": counted_abstain,
                    "absent": counted_absent,
                },
                "tallyVerified": bool(tally_verified and has_printed_reconciled),
                "ballotExtractionVerified": bool(tally_verified),
                "uniqueMemberChoices": unique_ids,
                "quarantined": not tally_verified,
                "quarantineReason": ";".join(quarantine_reasons) if quarantine_reasons else None,
                "unresolvedNames": unresolved_names,
                "ballots": ballots,
                "sourceUrl": item["url"],
                "sourceSha256": sha256,
                "fileName": item["fileName"],
                "pdfPage": pno,
            }
        )
    return results


# ---------------------------------------------------------------------------
# Engine B: Skew-tolerant PIL grid-line + single-pass Tesseract TSV + strict
#           ink-density checkmark extractor for scanned MN House roll-call PDFs
# ---------------------------------------------------------------------------

def _ocr_tsv(im_crop: Image.Image, psm: str = "6") -> list[tuple[int, int, int, int, str]]:
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
        im_crop.save(tf.name)
        tmp = tf.name
    env = {**os.environ, "OMP_THREAD_LIMIT": "1"}
    try:
        out = subprocess.check_output(
            ["tesseract", tmp, "stdout", "--psm", psm, "tsv"],
            text=True,
            stderr=subprocess.DEVNULL,
            env=env,
        )
    finally:
        os.unlink(tmp)
    words = []
    for row in csv.DictReader(io.StringIO(out), delimiter="\t"):
        t = (row.get("text") or "").strip()
        if t:
            words.append((int(row["left"]), int(row["top"]), int(row["width"]), int(row["height"]), t))
    return words


def _detect_grid_lines_fast(im_gray: Image.Image, axis: str, min_span_frac: float = 0.42, dark_thresh: int = 180) -> list[int]:
    w, h = im_gray.size
    lut = [255 if i < dark_thresh else 0 for i in range(256)]
    bin_im = im_gray.point(lut).filter(ImageFilter.MaxFilter(5))
    if axis == "h":
        proj = bin_im.resize((1, h), Image.Resampling.BOX).tobytes()
        thresh = int(255 * min_span_frac)
        hits = [y for y, v in enumerate(proj) if v >= thresh]
    else:
        proj = bin_im.resize((w, 1), Image.Resampling.BOX).tobytes()
        thresh = int(255 * min_span_frac)
        hits = [x for x, v in enumerate(proj) if v >= thresh]
    clusters: list[list[int]] = []
    for idx in hits:
        if not clusters or idx > clusters[-1][-1] + 8:
            clusters.append([idx])
        else:
            clusters[-1].append(idx)
    return [int(sum(c) / len(c)) for c in clusters]


def _orient_upright_scan(im_gray: Image.Image) -> tuple[Image.Image, int, list[tuple[int, int, int, int, str]]] | None:
    w, h = im_gray.size
    candidates = [0, 180, 270, 90] if h >= w else [270, 90, 0, 180]
    best: tuple[int, Image.Image, int, list[tuple[int, int, int, int, str]]] | None = None
    for deg in candidates:
        rot = im_gray.rotate(deg, expand=True) if deg else im_gray
        rw, rh = rot.size
        if rw > rh * 1.15:
            continue
        words = _ocr_tsv(rot.crop((0, 0, rw, int(rh * 0.60))), "6")
        up = " ".join(x[4] for x in words).upper()
        score = 0
        if "ROLL" in up:
            score += 3
        if "MEMBER" in up:
            score += 3
        if re.search(r"AYE|YES", up):
            score += 2
        if re.search(r"NAY|\bNO\b", up):
            score += 2
        if any(k in up for k in ("SESSION", "COMMITTEE", "NINETY", "ABSTAIN", "ABSENT", "EXCUSED")):
            score += 2
        if score >= 5:
            return rot, deg, words
        if score >= 3 and (best is None or score > best[0]):
            best = (score, rot, deg, words)
    if best is not None:
        return best[1], best[2], best[3]
    return None


def _cell_ink_fraction(
    im_gray: Image.Image,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    dark_thresh: int = 180,
    pad_x_frac: float = 0.12,
    pad_y_frac: float = 0.15,
) -> float:
    cw = x1 - x0
    ch = y1 - y0
    pad_x = max(7, int(cw * pad_x_frac))
    pad_y = max(5, int(ch * pad_y_frac))
    if cw <= 2 * pad_x + 4 or ch <= 2 * pad_y + 4:
        return 0.0
    cell = im_gray.crop((x0 + pad_x, y0 + pad_y, x1 - pad_x, y1 - pad_y))
    hist = cell.histogram()
    tot = sum(hist)
    if not tot:
        return 0.0
    return sum(hist[:dark_thresh]) / tot


NON_MEMBER_ROW_RE = re.compile(
    r"^(?:REPRESENTATIVE|MEMBERS?|MEMBER\s+NAME|COMMITTEE\s+MEMBER|LEGISLATOR|NAME|"
    r"CO-?VICE\s*CHAIR|VICE\s*CHAIR|CO-?CHAIR|CHAIR|AUTHOR\s*:?|MOTION\s*:?|DATE\s*:?|"
    r"BILL\s*:?|HF/?SF\s*:?|AMENDMENT\s*:?|AYE|NAY|ABSTAIN|ABSENT|EXCUSED)$",
    re.I,
)


def parse_scanned_pdf_grid_ink(
    pdf_path: Path,
    item: dict[str, Any],
    sha256: str,
    match_name,
    parse_date,
    extract_bills,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Returns (verified_or_quarantined_rolls, held_reasons_for_unreadable_pages)."""
    verified_or_q: list[dict[str, Any]] = []
    held_pages: list[dict[str, Any]] = []

    with tempfile.TemporaryDirectory() as tmpdir:
        prefix = os.path.join(tmpdir, "pg")
        try:
            subprocess.run(["pdftoppm", "-png", "-r", "150", str(pdf_path), prefix], check=True, stderr=subprocess.DEVNULL)
        except Exception as exc:
            held_pages.append({"pdfPage": 1, "reason": f"render_failed:{exc}"})
            return verified_or_q, held_pages

        pngs = sorted(Path(tmpdir).glob("pg-*.png"))
        for pno, png_p in enumerate(pngs, start=1):
            im = Image.open(png_p).convert("L")
            oriented = _orient_upright_scan(im)
            if oriented is None:
                held_pages.append({"pdfPage": pno, "reason": "orientation_or_header_not_detected"})
                continue
            rot, deg, top_words = oriented
            rw, rh = rot.size

            ys = _detect_grid_lines_fast(rot, "h", min_span_frac=0.45)
            xs = _detect_grid_lines_fast(rot, "v", min_span_frac=0.32)
            # Filter edge border artifacts (within 20px of page edge)
            xs = [x for x in xs if 20 < x < rw - 20]
            ys = [y for y in ys if 40 < y < rh - 20]

            if len(xs) < 4 or len(ys) < 6:
                # Retry with slightly more permissive span fractions for light/skewed scans
                ys2 = [y for y in _detect_grid_lines_fast(rot, "h", min_span_frac=0.35, dark_thresh=205) if 40 < y < rh - 20]
                xs2 = [x for x in _detect_grid_lines_fast(rot, "v", min_span_frac=0.24, dark_thresh=205) if 20 < x < rw - 20]
                if len(xs2) >= 4 and len(ys2) >= 6:
                    xs, ys = xs2, ys2

            if len(xs) < 4 or len(ys) < 6:
                held_pages.append({"pdfPage": pno, "reason": f"grid_not_detected:xs={len(xs)}:ys={len(ys)}"})
                continue

            # Find table header row among top 8 grid bands.
            # The MEMBERS/NAME column is always wide (>= 110px); false left-margin vertical lines
            # create narrow strips left of it, so check candidate wide columns border-free first.
            wide_cis = [ci for ci in range(len(xs) - 1) if (xs[ci + 1] - xs[ci]) >= 110]
            if not wide_cis:
                wide_cis = [max(range(len(xs) - 1), key=lambda ci: xs[ci + 1] - xs[ci])]

            hdr_row_idx = None
            col_role_map: dict[int, str] = {}
            aye_col_idx: int | None = None
            for ri in range(min(8, len(ys) - 1)):
                y0, y1 = ys[ri], ys[ri + 1]
                if y1 - y0 < 18 or y1 - y0 > 130:
                    continue
                name_hdr_ci: int | None = None
                for ci in wide_cis:
                    c_words = _ocr_tsv(rot.crop((xs[ci] + 4, y0 + 3, xs[ci + 1] - 4, y1 - 3)), "7")
                    c_up = " ".join(w[4] for w in c_words).upper()
                    if re.search(r"MEMBER|EMBERS|IBERS|NAME|REPRESENTATIVE", c_up):
                        name_hdr_ci = ci
                        break
                if name_hdr_ci is None:
                    # Fallback when a false vertical line slices the MEMBERS column: check unbroken left strip before each vote-column boundary
                    for ci in wide_cis:
                        strip_x0 = max(12, xs[0] - 40)
                        if xs[ci + 1] - strip_x0 < 140:
                            continue
                        s_words = _ocr_tsv(rot.crop((strip_x0, y0 + 3, xs[ci + 1] - 4, y1 - 3)), "7")
                        s_up = " ".join(w[4] for w in s_words).upper()
                        if re.search(r"MEMBER|EMBERS|NAME|REPRESENTATIVE", s_up):
                            name_hdr_ci = ci
                            break
                if name_hdr_ci is None:
                    # Second fallback: if this row directly has verified AYE + NAY (or ABSTAIN+ABSENT) headers across xs, pick the wide column left of them
                    scan_start = 0
                else:
                    scan_start = name_hdr_ci + 1

                cmap: dict[int, str] = {}
                for ci in range(scan_start, len(xs) - 1):
                    if xs[ci + 1] - xs[ci] < 35:
                        continue
                    cell_crop = rot.crop((xs[ci] + 4, y0 + 3, xs[ci + 1] - 4, y1 - 3))
                    cw_words = _ocr_tsv(cell_crop, "7")
                    c_txt = " ".join(w[4] for w in cw_words).upper()
                    if not re.search(r"AYE|YES|\bRYE\b|NAY|\bNO\b|ABST|ABSP|PASS|PNV|PRES|ABSEN|EXCUS|\bNV\b", c_txt):
                        cw_words = _ocr_tsv(cell_crop, "6")
                        c_txt = " ".join(w[4] for w in cw_words).upper()
                    if re.search(r"AYE|YES|\bRYE\b", c_txt):
                        cmap[ci] = "yea"
                    elif re.search(r"NAY|\bNO\b", c_txt):
                        cmap[ci] = "nay"
                    elif re.search(r"ABST|ABSP|PASS|PNV|PRES", c_txt):
                        cmap[ci] = "abstain"
                    elif re.search(r"ABSEN|EXCUS|\bNV\b", c_txt):
                        cmap[ci] = "absent"

                nay_cis = [ci for ci, r in cmap.items() if r == "nay"]
                yea_cis = [ci for ci, r in cmap.items() if r == "yea"]
                other_cis = [ci for ci, r in cmap.items() if r in ("abstain", "absent")]
                if not yea_cis and nay_cis and other_cis:
                    cand_aye = nay_cis[0] - 1
                    min_left = name_hdr_ci if name_hdr_ci is not None else 0
                    if cand_aye > min_left and (xs[cand_aye + 1] - xs[cand_aye]) >= 35:
                        cmap[cand_aye] = "yea"
                        yea_cis = [cand_aye]
                if not nay_cis and yea_cis and other_cis:
                    cand_nay = yea_cis[0] + 1
                    if cand_nay < other_cis[0] and (xs[cand_nay + 1] - xs[cand_nay]) >= 35:
                        cmap[cand_nay] = "nay"
                        nay_cis = [cand_nay]
                # If both AYE and NAY OCR failed slightly (e.g. Rules 5.14.25: "'av" + "wAY") but BOTH ABSTAIN and ABSENT are clearly detected right after two ~130-165px vote columns:
                if not yea_cis and not nay_cis and len(other_cis) >= 2:
                    c_ab = other_cis[0]
                    if c_ab >= 3 and (xs[c_ab] - xs[c_ab - 1]) >= 100 and (xs[c_ab - 1] - xs[c_ab - 2]) >= 100:
                        cmap[c_ab - 2] = "yea"
                        cmap[c_ab - 1] = "nay"
                        yea_cis = [c_ab - 2]
                        nay_cis = [c_ab - 1]

                if yea_cis and nay_cis and nay_cis[0] > yea_cis[0]:
                    name_x_left = max(12, xs[0] - 40) if xs[0] > 50 else max(12, xs[0])
                    if xs[yea_cis[0]] - name_x_left >= 120:
                        hdr_row_idx = ri
                        col_role_map = {ci: r for ci, r in cmap.items() if ci >= yea_cis[0]}
                        aye_col_idx = yea_cis[0]
                        break

            if hdr_row_idx is None or aye_col_idx is None:
                held_pages.append({"pdfPage": pno, "reason": "table_header_row_not_verified"})
                continue

            # Header block above table for committee, bill IDs, date
            hdr_crop_words = [w for w in top_words if (w[1] + w[3] / 2) < ys[hdr_row_idx] + 5]
            header_text = " ".join(w[4] for w in hdr_crop_words)
            committee = (item.get("committeeHeader") or "").strip()
            if not committee:
                m_c = re.search(
                    r"\b((?:Agriculture|Capital Investment|Children|Climate|Commerce|Education|Elections|Energy|Environment|Fraud|Health|Higher Education|Housing|Human Services|Judiciary|Labor|Legacy|Public Safety|Rules|State Government|Taxes|Transportation|Veterans|Ways and Means|Workforce)[A-Za-z,&\s]{0,75})",
                    header_text,
                    re.I,
                )
                if m_c:
                    committee = re.sub(r"\s+", " ", m_c.group(1)).strip(" .,-_")

            # Trust official house.mn.gov HTML billIdentifiers first; only add OCR-extracted
            # bill IDs within valid 94th Session range (1..6000) to avoid handwritten OCR digit noise.
            ocr_bills = [
                b for b in extract_bills(header_text + " " + item["fileName"])
                if (m_bn := re.fullmatch(r"(HF|SF)(\d+)", b)) and 1 <= int(m_bn.group(2)) <= 6000
            ]
            bills = sorted(set((item.get("billIdentifiers") or []) + ocr_bills))
            meeting_on = parse_date(header_text, item["fileName"])

            # Single-pass Tesseract TSV on entire unbroken MEMBERS column spanning left of xs[aye_col_idx]
            y_table_top = ys[hdr_row_idx + 1]
            y_table_bot = ys[-1]
            name_x0 = max(12, xs[0] - 40) if aye_col_idx > 1 else (xs[0] + 4)
            name_x1 = xs[aye_col_idx] - 4
            name_col_words = _ocr_tsv(rot.crop((name_x0, y_table_top, name_x1, y_table_bot)), "6")

            ballots: list[dict[str, Any]] = []
            unresolved_names: list[str] = []
            ambiguous_rows: list[str] = []
            min_margin_ratio = 999.0
            vote_col_indices = sorted(col_role_map.keys())

            for ri in range(hdr_row_idx + 1, len(ys) - 1):
                y0, y1 = ys[ri], ys[ri + 1]
                if y1 - y0 < 16:
                    continue
                ry0, ry1 = y0 - y_table_top, y1 - y_table_top
                r_words = sorted(
                    [w for w in name_col_words if ry0 - 4 <= (w[1] + w[3] / 2) <= ry1 + 4],
                    key=lambda w: (w[1] // 14, w[0]),
                )
                nm = " ".join(w[4] for w in r_words).strip()
                nm_up = nm.upper()
                if re.match(r"^(?:TOTALS?|RESULT)\b", nm_up):
                    break
                if not nm or not re.search(r"[A-Za-z]{2,}", nm):
                    continue
                if re.search(r"\bNON-?VOTING\b", nm_up):
                    continue
                if NON_MEMBER_ROW_RE.match(nm.strip(" .,:;-_")):
                    continue

                inks = [(col_role_map[ci], _cell_ink_fraction(rot, xs[ci], y0, xs[ci + 1], y1)) for ci in vote_col_indices]
                # Combine multiple absent/excused columns by taking max per role
                role_ink: dict[str, float] = {}
                for role, val in inks:
                    role_ink[role] = max(role_ink.get(role, 0.0), val)
                ranked = sorted(role_ink.items(), key=lambda kv: -kv[1])
                top_role, top_val = ranked[0]
                sec_val = ranked[1][1] if len(ranked) > 1 else 0.0

                # Blank/unmarked row (e.g. absent member with no box checked): skip cleanly without fabricating a vote
                if top_val < 0.005:
                    continue

                # Strict unambiguous ink-box gate (allow minor border bleed up to 1.5% only when winner has >=6% ink and >=8x ratio)
                def _passes_ink_gate(tv: float, sv: float) -> tuple[bool, float]:
                    r_val = (tv / sv) if sv > 1e-6 else 999.0
                    ok_low = tv >= 0.012 and sv < 0.008 and r_val >= 4.5
                    ok_strong = tv >= 0.06 and sv < 0.015 and r_val >= 8.0
                    return (ok_low or ok_strong), r_val

                passed_gate, ratio = _passes_ink_gate(top_val, sec_val)
                if not passed_gate:
                    # Retry with tighter inset crop to trim border-line bleed while requiring same top_role
                    inks2 = [
                        (col_role_map[ci], _cell_ink_fraction(rot, xs[ci], y0, xs[ci + 1], y1, pad_x_frac=0.18, pad_y_frac=0.22))
                        for ci in vote_col_indices
                    ]
                    role_ink2: dict[str, float] = {}
                    for role, val in inks2:
                        role_ink2[role] = max(role_ink2.get(role, 0.0), val)
                    ranked2 = sorted(role_ink2.items(), key=lambda kv: -kv[1])
                    top_role2, top_val2 = ranked2[0]
                    sec_val2 = ranked2[1][1] if len(ranked2) > 1 else 0.0
                    if top_val2 >= 0.005:
                        passed2, ratio2 = _passes_ink_gate(top_val2, sec_val2)
                        if passed2 and top_role2 == top_role:
                            passed_gate, ratio = True, ratio2
                if not passed_gate:
                    ambiguous_rows.append(f"{nm}(top={top_role}:{top_val:.4f},2nd={sec_val:.4f})")
                    continue

                lrl_id, canon_name = match_name(nm)
                if not lrl_id:
                    unresolved_names.append(nm)
                    continue

                min_margin_ratio = min(min_margin_ratio, ratio)
                ballots.append(
                    {
                        "lrlId": lrl_id,
                        "name": canon_name,
                        "printedName": nm,
                        "choice": top_role,
                    }
                )

            if not ballots and not unresolved_names and not ambiguous_rows:
                held_pages.append({"pdfPage": pno, "reason": "no_marked_member_rows_detected"})
                continue

            unique_ids = len({b["lrlId"] for b in ballots}) == len(ballots)
            strict_verified = (
                len(ballots) >= 5
                and len(unresolved_names) == 0
                and len(ambiguous_rows) == 0
                and unique_ids
            )
            counted_ayes = sum(1 for b in ballots if b["choice"] == "yea")
            counted_nays = sum(1 for b in ballots if b["choice"] == "nay")
            counted_abstain = sum(1 for b in ballots if b["choice"] == "abstain")
            counted_absent = sum(1 for b in ballots if b["choice"] == "absent")

            q_reasons: list[str] = []
            if len(ballots) < 5:
                q_reasons.append(f"too_few_ballots:{len(ballots)}")
            if unresolved_names:
                q_reasons.append(f"unresolved_names:{len(unresolved_names)}")
            if ambiguous_rows:
                q_reasons.append(f"ambiguous_ink_rows:{len(ambiguous_rows)}")
            if not unique_ids:
                q_reasons.append("duplicate_member_choice")

            if meeting_on and not (meeting_on.startswith("2025-") or meeting_on.startswith("2026-")):
                meeting_on = None
            key_seed = f"{item['session']}:{sha256[:12]}:p{pno}"
            verified_or_q.append(
                {
                    "rollKey": f"mn-house-cmte:{key_seed}",
                    "session": item["session"],
                    "chamber": "house",
                    "committeeName": committee or "Minnesota House Committee",
                    "meetingOn": meeting_on,
                    "postedOn": item.get("postedOn"),
                    "billIdentifiers": bills,
                    "amendment": None,
                    "motion": item["fileName"],
                    "outcome": None,
                    "verificationMode": "scanned_grid_ink_verified_no_printed_totals" if strict_verified else "quarantined_scanned",
                    "scanOrientationDeg": deg,
                    "minInkMarginRatio": round(min_margin_ratio, 2) if min_margin_ratio < 999.0 else 999.0,
                    "printedTally": {"ayes": None, "nays": None, "abstain": None, "absent": None},
                    "countedTally": {
                        "ayes": counted_ayes,
                        "nays": counted_nays,
                        "abstain": counted_abstain,
                        "absent": counted_absent,
                    },
                    "tallyVerified": False,
                    "ballotExtractionVerified": strict_verified,
                    "uniqueMemberChoices": unique_ids,
                    "quarantined": not strict_verified,
                    "quarantineReason": ";".join(q_reasons) if q_reasons else None,
                    "unresolvedNames": unresolved_names + ambiguous_rows,
                    "ballots": ballots,
                    "sourceUrl": item["url"],
                    "sourceSha256": sha256,
                    "fileName": item["fileName"],
                    "pdfPage": pno,
                }
            )
    return verified_or_q, held_pages
