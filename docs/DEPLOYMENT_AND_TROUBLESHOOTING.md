# StudyForge — Deployment, Local Setup & Troubleshooting Guide

## 1. Windows 11 PowerShell Local Development (Primary)

### Prerequisites
- **Node.js 18+** (`v24.19.0` tested)
- **Python 3.11+** (`3.14.7` tested via direct binary `$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe`)
- **MongoDB**: Local MongoDB Community Server, Docker `mongo:7`, or ephemeral dev mode (`USE_IN_MEMORY_MONGO=true` / `npm run dev:memdb`)

### Initial Installation
```powershell
copy .env.example .env

# 1. AI Service virtual environment
& "$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe" -m venv ai-service\.venv
.\ai-service\.venv\Scripts\python.exe -m pip install -r ai-service\requirements.txt

# 2. Backend & Frontend
npm --prefix backend install
npm --prefix frontend install
```

> **Windows Application Control Note**: On Windows systems with Smart App Control / WDAC blocking unsigned `.node` or `.pyd` files:
> - `backend/package.json` and `frontend/package.json` override `rollup` to `@rollup/wasm-node`.
> - `ai-service` avoids optional `kernels._rust` (`use_kernels=False`) and falls back from `sentence-transformers` to Hugging Face `AutoTokenizer` + `AutoModel` mean pooling if `pandas` native extensions are blocked.

### Starting & Stopping Locally
```powershell
# Start all 3 services (pass -UseInMemoryMongo if local mongod/Docker is not running)
powershell -ExecutionPolicy Bypass -File .\infrastructure\start-dev.ps1 -UseInMemoryMongo

# Stop all dev services on ports 4000, 5173, 8000
powershell -ExecutionPolicy Bypass -File .\infrastructure\stop-dev.ps1
```

---

## 2. Docker Compose Deployment

When Docker Engine / Docker Desktop is installed:

```powershell
copy .env.example .env
# Edit .env: set a strong JWT_SECRET, INTERNAL_SERVICE_TOKEN, and optional GEMINI_API_KEY
docker compose up --build -d
```

Services:
- `frontend`: `http://localhost:5173` (Nginx serving Vite production bundle)
- `backend`: `http://localhost:4000`
- `ai-service`: `http://localhost:8000` (includes `tesseract-ocr` inside container)
- `mongo`: `localhost:27017`

To stop:
```powershell
docker compose down
```

---

## 3. Optional Local LLM Inference (Ollama)

To run StudyForge completely offline without sending document excerpts to cloud APIs:
1. Install Ollama (`https://ollama.com`) and pull a compact model suited for 16 GB RAM CPU-only hosts:
   ```powershell
   ollama pull llama3.2:3b
   ollama serve
   ```
2. Set in `.env` (or select **Ollama (Local)** in StudyForge **Settings**):
   ```env
   LLM_PROVIDER=ollama
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_MODEL=llama3.2:3b
   ```
3. **Hardware Notes**: On CPU-only 16 GB RAM laptops, 3B quantized models work at interactive speeds (~5–15 tokens/s); 7B+ models consume 6–8 GB RAM and respond more slowly.

---

## 4. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `503 LLM_NOT_CONFIGURED` in AI Tutor / Notes | `GEMINI_API_KEY` empty or `allowHostedAiProcessing` disabled | Add `GEMINI_API_KEY` to `.env` and restart AI service, or switch to Ollama in Settings. |
| Gemini returns `404` / "model is no longer available" | `GEMINI_MODEL` points at a retired model (for example `gemini-2.0-flash`) | Set `GEMINI_MODEL=gemini-flash-lite-latest` (or another model listed as available in Google AI Studio) and restart the AI service. |
| `py.exe` fails inside restricted shells | Windows Store AppExecutionAlias restriction | Use `.\ai-service\.venv\Scripts\python.exe` or `$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe`. |
| `ERR_DLOPEN_FAILED` on `rollup.*.node` | Windows Smart App Control blocks unsigned `.node` addon | Ensure `package.json` includes `"overrides": { "rollup": "npm:@rollup/wasm-node@^4.70.0" }`, remove `package-lock.json` and reinstall. |
| `ECONNREFUSED 127.0.0.1:27017` on backend start | No local MongoDB service running | Start MongoDB (`docker compose up -d mongo`), or run `npm --prefix backend run dev:memdb` for ephemeral local development. |
| First AI request slow (~30–45s) | Initial PyTorch / Hugging Face model load | Subsequent requests reuse the warm in-process model cache. |
