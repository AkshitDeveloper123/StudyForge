# Contributing to StudyForge

Thank you for contributing to StudyForge!

## Repository Layout
- `frontend/` — React + TypeScript + Vite + Tailwind CSS workspace UI
- `backend/` — Node.js + Express + TypeScript + Mongoose REST API (`/api/v1`)
- `ai-service/` — Python FastAPI + PyMuPDF + OCR + ChromaDB + PyTorch/Transformers service
- `datasets/` — Reproducible dataset acquisition scripts and license notices (never commit raw datasets)
- `infrastructure/` — Dockerfiles, Nginx config, and PowerShell startup helpers
- `docs/` — Architecture, AI/ML design, security & privacy, and implementation status

## Development Rules
1. Never commit `.env`, API keys, private PDFs (`uploads/`), ChromaDB stores (`chroma/`), or large model checkpoints.
2. Keep `docs/IMPLEMENTATION_STATUS.md` accurate after every significant change.
3. Run tests before opening a PR:
   - AI Service: `.\ai-service\.venv\Scripts\python.exe -m pytest -c ai-service\pytest.ini ai-service\tests`
   - Backend: `npm --prefix backend run typecheck && npm --prefix backend test`
   - Frontend: `npm --prefix frontend run typecheck && npm --prefix frontend test && npm --prefix frontend run build`
