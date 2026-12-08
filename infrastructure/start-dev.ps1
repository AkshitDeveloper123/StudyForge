param(
    [switch]$UseInMemoryMongo
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path (Join-Path $RepoRoot ".env"))) {
    Copy-Item (Join-Path $RepoRoot ".env.example") (Join-Path $RepoRoot ".env")
    Write-Host "Created .env from .env.example. Add GEMINI_API_KEY if using Gemini." -ForegroundColor Yellow
}

$AiPython = Join-Path $RepoRoot "ai-service\.venv\Scripts\python.exe"
if (-not (Test-Path $AiPython)) {
    throw "AI service virtual environment not found at $AiPython. Run setup first."
}

$BackendScript = if ($UseInMemoryMongo) { "dev:memdb" } else { "dev" }

Write-Host "Starting StudyForge services..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$RepoRoot\ai-service'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$RepoRoot\backend'; npm run $BackendScript"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$RepoRoot\frontend'; npm run dev"

Write-Host "Launched AI Service (:8000), Backend (:4000), and Frontend (:5173)." -ForegroundColor Green
