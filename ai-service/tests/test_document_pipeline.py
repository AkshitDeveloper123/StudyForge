from io import BytesIO
from pathlib import Path
import pymupdf
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont
from app.api.documents import get_embedding_provider, get_vector_store
from app.core.config import get_settings
from app.document_processing.chunker import chunk_pages
from app.document_processing.pdf_extractor import extract_pdf_pages
from app.main import create_app
from app.ocr.rapidocr_provider import RapidOCRProvider


def _create_digital_pdf(path: Path) -> None:
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_text(
        (72, 72),
        "Chapter 1: Photosynthesis\n"
        "Chlorophyll absorbs red and blue wavelengths to convert light energy into ATP and NADPH. "
        "This light-dependent reaction takes place inside the thylakoid membranes of chloroplasts.",
        fontsize=12,
    )
    p2 = doc.new_page()
    p2.insert_text(
        (72, 72),
        "Chapter 2: Calvin Cycle\n"
        "Carbon fixation uses RuBisCO to attach carbon dioxide to RuBP in the stroma. "
        "It produces G3P molecules that form glucose.",
        fontsize=12,
    )
    doc.set_metadata({"title": "Biology Fundamentals", "author": "StudyForge Test"})
    doc.save(str(path))
    doc.close()


def _create_scanned_image_pdf(path: Path, text: str) -> None:
    img = Image.new("RGB", (1000, 320), color="white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 36)
    except Exception:
        font = ImageFont.load_default()
    draw.text((40, 80), text, fill="black", font=font)

    buf = BytesIO()
    img.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    doc = pymupdf.open()
    page = doc.new_page(width=1000, height=320)
    page.insert_image(page.rect, stream=png_bytes)
    doc.save(str(path))
    doc.close()


def test_digital_pdf_extraction_preserves_pages_and_chunks(tmp_path: Path):
    pdf_path = tmp_path / "digital.pdf"
    _create_digital_pdf(pdf_path)

    extracted = extract_pdf_pages(pdf_path, ocr_provider=None)
    assert extracted.title == "Biology Fundamentals"
    assert extracted.page_count == 2
    assert extracted.ocr_pages_count == 0
    assert extracted.pages[0].page_number == 1
    assert "Chlorophyll" in extracted.pages[0].text
    assert extracted.pages[1].page_number == 2
    assert "Calvin Cycle" in extracted.pages[1].text

    chunks = chunk_pages(extracted.pages, chunk_size=140, chunk_overlap=20)
    assert len(chunks) >= 2
    assert all(c.page_number in (1, 2) for c in chunks)
    assert chunks[0].chunk_index == 0


def test_scanned_pdf_triggers_rapidocr_fallback(tmp_path: Path):
    pdf_path = tmp_path / "scanned.pdf"
    _create_scanned_image_pdf(pdf_path, "NEWTON SECOND LAW FORCE MASS ACCELERATION")

    ocr = RapidOCRProvider()
    extracted = extract_pdf_pages(pdf_path, ocr_provider=ocr, min_chars_threshold=30)
    assert extracted.page_count == 1
    assert extracted.ocr_pages_count == 1
    assert extracted.pages[0].ocr_used is True
    assert extracted.pages[0].extraction_method == "ocr"
    recognized = extracted.pages[0].text.upper()
    assert "NEWTON" in recognized or "FORCE" in recognized


def test_ingest_retrieve_user_isolation_and_delete_vectors(tmp_path: Path, monkeypatch):
    chroma_dir = tmp_path / "chroma_db"
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(chroma_dir))
    monkeypatch.setenv("EMBEDDING_BACKEND", "hashing_test")
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "secret-token")

    get_settings.cache_clear()
    get_embedding_provider.cache_clear()
    get_vector_store.cache_clear()

    pdf1 = tmp_path / "bio.pdf"
    _create_digital_pdf(pdf1)
    pdf2 = tmp_path / "physics.pdf"
    doc = pymupdf.open()
    p = doc.new_page()
    p.insert_text(
        (72, 72),
        "Thermodynamics: Entropy measures microscopic disorder and always increases in isolated systems.",
        fontsize=12,
    )
    doc.save(str(pdf2))
    doc.close()

    client = TestClient(create_app())
    headers = {"X-Internal-Token": "secret-token"}

    ingest_a1 = client.post(
        "/internal/documents/ingest",
        headers=headers,
        json={
            "user_id": "user_a",
            "document_id": "doc_bio",
            "document_title": "Biology Fundamentals",
            "file_path": str(pdf1),
        },
    )
    assert ingest_a1.status_code == 200
    assert ingest_a1.json()["page_count"] == 2
    assert ingest_a1.json()["chunk_count"] >= 2

    ingest_b1 = client.post(
        "/internal/documents/ingest",
        headers=headers,
        json={
            "user_id": "user_b",
            "document_id": "doc_phys",
            "document_title": "Physics Notes",
            "file_path": str(pdf2),
        },
    )
    assert ingest_b1.status_code == 200

    # User A queries for Calvin Cycle -> must get page 2 of doc_bio and never user_b's doc
    search_a = client.post(
        "/internal/rag/retrieve",
        headers=headers,
        json={
            "user_id": "user_a",
            "query": "RuBisCO carbon fixation Calvin Cycle",
            "top_k": 5,
        },
    )
    assert search_a.status_code == 200
    results = search_a.json()["results"]
    assert len(results) >= 1
    assert all(r["document_id"] == "doc_bio" for r in results)
    assert results[0]["page_number"] == 2

    # User A queries for Entropy -> must NOT see user_b's doc_phys
    isolation_check = client.post(
        "/internal/rag/retrieve",
        headers=headers,
        json={
            "user_id": "user_a",
            "query": "Entropy thermodynamics disorder",
            "top_k": 5,
        },
    )
    assert isolation_check.status_code == 200
    assert all(r["document_id"] != "doc_phys" for r in isolation_check.json()["results"])

    # Delete vectors for doc_bio and verify retrieval returns empty
    del_res = client.post(
        "/internal/documents/delete-vectors",
        headers=headers,
        json={"user_id": "user_a", "document_id": "doc_bio"},
    )
    assert del_res.status_code == 200

    after_del = client.post(
        "/internal/rag/retrieve",
        headers=headers,
        json={"user_id": "user_a", "query": "Chlorophyll", "top_k": 5},
    )
    assert after_del.status_code == 200
    assert after_del.json()["results"] == []

    get_settings.cache_clear()
    get_embedding_provider.cache_clear()
    get_vector_store.cache_clear()
