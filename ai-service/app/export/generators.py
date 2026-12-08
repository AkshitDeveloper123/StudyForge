import csv
from io import BytesIO, StringIO
import json
from xml.sax.saxutils import escape
from docx import Document as DocxDocument
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def _render_pdf_bytes(title: str, subtitle: str, blocks: list[dict]) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=50,
        rightMargin=50,
        topMargin=50,
        bottomMargin=50,
        title=title,
    )
    styles = getSampleStyleSheet()
    h1_style = ParagraphStyle(
        "SFTitle",
        parent=styles["Heading1"],
        fontSize=18,
        spaceAfter=6,
        textColor=colors.HexColor("#1e1b4b"),
    )
    h2_style = ParagraphStyle(
        "SFSection",
        parent=styles["Heading2"],
        fontSize=13,
        spaceBefore=10,
        spaceAfter=4,
        textColor=colors.HexColor("#312e81"),
    )
    body_style = ParagraphStyle(
        "SFBody",
        parent=styles["Normal"],
        fontSize=10,
        leading=14,
        spaceAfter=6,
    )
    meta_style = ParagraphStyle(
        "SFMeta",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#475569"),
        spaceAfter=12,
    )

    story = [Paragraph(escape(title), h1_style)]
    if subtitle:
        story.append(Paragraph(escape(subtitle), meta_style))

    for block in blocks:
        kind = block.get("type", "paragraph")
        if kind == "heading":
            story.append(Paragraph(escape(str(block.get("text", ""))), h2_style))
        elif kind == "table":
            rows = block.get("rows") or []
            if rows:
                safe_rows = [
                    [Paragraph(escape(str(cell)), body_style) for cell in row]
                    for row in rows
                ]
                tbl = Table(safe_rows, repeatRows=1)
                tbl.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef2ff")),
                            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                            ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ("PADDING", (0, 0), (-1, -1), 6),
                        ]
                    )
                )
                story.append(tbl)
                story.append(Spacer(1, 10))
        else:
            raw_text = str(block.get("text", ""))
            for line in raw_text.splitlines():
                stripped = line.strip()
                if stripped:
                    story.append(Paragraph(escape(stripped), body_style))
            story.append(Spacer(1, 4))

    doc.build(story)
    return buf.getvalue()


def _render_docx_bytes(title: str, subtitle: str, blocks: list[dict]) -> bytes:
    docx_doc = DocxDocument()
    docx_doc.add_heading(title, level=0)
    if subtitle:
        p = docx_doc.add_paragraph(subtitle)
        p.italic = True

    for block in blocks:
        kind = block.get("type", "paragraph")
        if kind == "heading":
            docx_doc.add_heading(str(block.get("text", "")), level=2)
        elif kind == "table":
            rows = block.get("rows") or []
            if rows:
                cols = len(rows[0])
                tbl = docx_doc.add_table(rows=len(rows), cols=cols)
                tbl.style = "Table Grid"
                for r_idx, row in enumerate(rows):
                    for c_idx, cell in enumerate(row):
                        tbl.rows[r_idx].cells[c_idx].text = str(cell)
        else:
            raw_text = str(block.get("text", ""))
            for line in raw_text.splitlines():
                stripped = line.strip()
                if not stripped:
                    continue
                if stripped.startswith(("- ", "* ")):
                    docx_doc.add_paragraph(stripped[2:], style="List Bullet")
                else:
                    docx_doc.add_paragraph(stripped)

    buf = BytesIO()
    docx_doc.save(buf)
    return buf.getvalue()


def _render_csv_bytes(headers: list[str], rows: list[list[str]]) -> bytes:
    sio = StringIO()
    writer = csv.writer(sio)
    writer.writerow(headers)
    writer.writerows(rows)
    # UTF-8 BOM makes Excel on Windows open special symbols cleanly
    return sio.getvalue().encode("utf-8-sig")


def _render_json_bytes(payload: dict) -> bytes:
    return json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8")


def build_export_file(
    target_type: str,
    export_format: str,
    payload: dict,
) -> tuple[bytes, str, str]:
    """Generate real downloadable artifact bytes, media type, and file extension."""
    fmt = export_format.lower().strip()
    title = str(payload.get("title") or f"StudyForge {target_type.title()}")
    subtitle = str(payload.get("subtitle") or "")

    if fmt == "json":
        return _render_json_bytes(payload), "application/json", "json"

    blocks: list[dict] = []
    csv_headers: list[str] = []
    csv_rows: list[list[str]] = []

    if target_type in ("note", "notes"):
        for sec in payload.get("sections", []):
            pages = sec.get("sourcePages") or sec.get("source_pages") or []
            page_str = f" (Pages {', '.join(map(str, pages))})" if pages else ""
            blocks.append({"type": "heading", "text": f"{sec.get('heading', 'Section')}{page_str}"})
            blocks.append({"type": "paragraph", "text": sec.get("contentMarkdown", "")})

    elif target_type in ("summary", "summaries"):
        if payload.get("coverageNotice"):
            blocks.append({"type": "paragraph", "text": f"Coverage: {payload['coverageNotice']}"})
        blocks.append({"type": "heading", "text": "Summary"})
        blocks.append({"type": "paragraph", "text": payload.get("contentMarkdown", "")})
        for sec in payload.get("sectionSummaries", []):
            blocks.append({"type": "heading", "text": sec.get("sectionTitle", "Section")})
            blocks.append({"type": "paragraph", "text": sec.get("summaryMarkdown", "")})

    elif target_type in ("flashcards", "flashcard"):
        cards = payload.get("cards", [])
        csv_headers = ["Topic", "Front", "Back", "Status", "IntervalDays", "SourcePages"]
        table_rows = [["Topic", "Front", "Back", "Status"]]
        for c in cards:
            pages = ",".join(map(str, c.get("sourcePages", [])))
            csv_rows.append(
                [
                    str(c.get("topicName", "")),
                    str(c.get("front", "")),
                    str(c.get("back", "")),
                    str(c.get("status", "")),
                    str(c.get("intervalDays", 0)),
                    pages,
                ]
            )
            table_rows.append(
                [
                    str(c.get("topicName", "")),
                    str(c.get("front", "")),
                    str(c.get("back", "")),
                    str(c.get("status", "")),
                ]
            )
        blocks.append({"type": "table", "rows": table_rows})

    elif target_type in ("quiz", "quizzes"):
        questions = payload.get("questions", [])
        csv_headers = ["Number", "Topic", "Type", "Difficulty", "Prompt", "Options", "Answer", "Explanation"]
        blocks.append({"type": "heading", "text": "Questions"})
        for idx, q in enumerate(questions, start=1):
            opts = q.get("options") or []
            ans = q.get("correctAnswer", "")
            ans_str = ", ".join(ans) if isinstance(ans, list) else str(ans)
            csv_rows.append(
                [
                    str(idx),
                    str(q.get("topicName", "")),
                    str(q.get("questionType", "")),
                    str(q.get("difficulty", "")),
                    str(q.get("prompt", "")),
                    " | ".join(opts),
                    ans_str,
                    str(q.get("explanation", "")),
                ]
            )
            opt_lines = "\n".join(f"  - {o}" for o in opts)
            blocks.append(
                {
                    "type": "paragraph",
                    "text": f"Q{idx} [{q.get('topicName', '')} | {q.get('difficulty', '')}]: {q.get('prompt', '')}"
                    + (f"\n{opt_lines}" if opt_lines else ""),
                }
            )
        blocks.append({"type": "heading", "text": "Answer Key & Explanations"})
        for idx, q in enumerate(questions, start=1):
            ans = q.get("correctAnswer", "")
            ans_str = ", ".join(ans) if isinstance(ans, list) else str(ans)
            blocks.append(
                {
                    "type": "paragraph",
                    "text": f"Q{idx} Answer: {ans_str}\nExplanation: {q.get('explanation', '')}",
                }
            )

    elif target_type == "progress":
        stats = payload.get("stats", {})
        blocks.append({"type": "heading", "text": "Overview Statistics"})
        blocks.append(
            {
                "type": "table",
                "rows": [
                    ["Metric", "Value"],
                    ["Documents Studied", str(stats.get("documentsStudied", 0))],
                    ["Topics Explored", str(stats.get("topicsExplored", 0))],
                    ["Quiz Attempts", str(stats.get("quizAttemptsCount", 0))],
                    ["Average Quiz Accuracy", f"{stats.get('avgQuizAccuracy', 'N/A')}%"],
                    ["Due Flashcards", str(stats.get("dueFlashcardsCount", 0))],
                ],
            }
        )
        masteries = payload.get("topicMasteries", [])
        csv_headers = ["Topic", "MasteryScore", "Confidence", "Attempts", "Correct"]
        if masteries:
            blocks.append({"type": "heading", "text": "Topic Mastery Breakdown"})
            m_rows = [["Topic", "Mastery", "Confidence", "Attempts"]]
            for m in masteries:
                csv_rows.append(
                    [
                        str(m.get("topicName", "")),
                        str(m.get("masteryScore", 0)),
                        str(m.get("confidence", "")),
                        str(m.get("attemptsCount", 0)),
                        str(m.get("correctCount", 0)),
                    ]
                )
                m_rows.append(
                    [
                        str(m.get("topicName", "")),
                        f"{round(float(m.get('masteryScore', 0)) * 100)}%",
                        str(m.get("confidence", "")),
                        str(m.get("attemptsCount", 0)),
                    ]
                )
            blocks.append({"type": "table", "rows": m_rows})

        recs = payload.get("recommendations", [])
        if recs:
            blocks.append({"type": "heading", "text": "Explainable Recommendations"})
            for r in recs:
                reasons = "; ".join(r.get("reasons", []))
                blocks.append(
                    {
                        "type": "paragraph",
                        "text": f"- {r.get('topicName', '')} ({r.get('actionType', '')}): {reasons}",
                    }
                )

    if fmt == "csv":
        if not csv_headers:
            csv_headers = ["Title", "Section", "Content"]
            csv_rows = [
                [title, str(b.get("type", "")), str(b.get("text", ""))]
                for b in blocks
            ]
        return _render_csv_bytes(csv_headers, csv_rows), "text/csv; charset=utf-8", "csv"

    if fmt == "docx":
        return (
            _render_docx_bytes(title, subtitle, blocks),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "docx",
        )

    return _render_pdf_bytes(title, subtitle, blocks), "application/pdf", "pdf"
