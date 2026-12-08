import csv
from io import BytesIO, StringIO
import json
from docx import Document as DocxDocument
from fastapi.testclient import TestClient
import pymupdf
from app.core.config import get_settings
from app.main import create_app


def test_voice_capabilities_endpoint():
    client = TestClient(create_app())
    res = client.get("/voice/capabilities")
    assert res.status_code == 200
    body = res.json()
    assert body["client_web_speech"]["recording_stored_by_default"] is False
    assert "external" in body["client_web_speech"]["external_audio_notice"].lower()


def test_export_renders_real_pdf_docx_csv_and_json(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "exp-tok")
    get_settings.cache_clear()
    client = TestClient(create_app())
    headers = {"X-Internal-Token": "exp-tok"}

    note_payload = {
        "title": "Maxwell Equations & Inequalities (x < y & z > 0)",
        "subtitle": "Physics Chapter 3",
        "sections": [
            {
                "heading": "Gauss Law",
                "contentMarkdown": "div(E) = rho / eps_0\n- Holds for any closed surface",
                "sourcePages": [2, 3],
            }
        ],
    }

    pdf_res = client.post(
        "/internal/export/render",
        headers=headers,
        json={"target_type": "note", "export_format": "pdf", "payload": note_payload},
    )
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-")
    doc = pymupdf.open(stream=pdf_res.content, filetype="pdf")
    extracted = doc[0].get_text("text")
    doc.close()
    assert "Gauss Law" in extracted
    assert "x < y" in extracted

    docx_res = client.post(
        "/internal/export/render",
        headers=headers,
        json={"target_type": "note", "export_format": "docx", "payload": note_payload},
    )
    assert docx_res.status_code == 200
    docx_doc = DocxDocument(BytesIO(docx_res.content))
    full_docx_text = "\n".join(p.text for p in docx_doc.paragraphs)
    assert "Gauss Law" in full_docx_text

    cards_payload = {
        "title": "Thermodynamics Deck",
        "cards": [
            {
                "topicName": "Entropy",
                "front": "Define dS",
                "back": "dQ_rev / T",
                "status": "known",
                "intervalDays": 6,
                "sourcePages": [4],
            }
        ],
    }
    csv_res = client.post(
        "/internal/export/render",
        headers=headers,
        json={"target_type": "flashcards", "export_format": "csv", "payload": cards_payload},
    )
    assert csv_res.status_code == 200
    rows = list(csv.reader(StringIO(csv_res.content.decode("utf-8-sig"))))
    assert rows[0][0] == "Topic"
    assert rows[1][1] == "Define dS"

    json_res = client.post(
        "/internal/export/render",
        headers=headers,
        json={"target_type": "flashcards", "export_format": "json", "payload": cards_payload},
    )
    assert json_res.status_code == 200
    assert json.loads(json_res.content)["title"] == "Thermodynamics Deck"

    get_settings.cache_clear()
