$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$TmpRoot = Join-Path $env:TEMP ("studyforge_e2e_" + [guid]::NewGuid().ToString("N"))
$ChromaDir = Join-Path $TmpRoot "chroma"
$UploadDir = Join-Path $TmpRoot "uploads"
New-Item -ItemType Directory -Force -Path $ChromaDir, $UploadDir | Out-Null

$env:CHROMA_PERSIST_DIR = $ChromaDir
$env:EMBEDDING_BACKEND = "sentence_transformers"
$env:DISTILBERT_QA_MODEL_DIR = (Join-Path $RepoRoot "ai-service\models\distilbert-squad")
$env:INTERNAL_SERVICE_TOKEN = "e2e-internal-token"
$env:GEMINI_API_KEY = ""
$env:LLM_PROVIDER = "gemini"

$env:USE_IN_MEMORY_MONGO = "true"
$env:PORT = "4000"
$env:AI_SERVICE_URL = "http://127.0.0.1:8000"
$env:UPLOAD_DIR = $UploadDir
$env:CORS_ORIGIN = "http://127.0.0.1:5173,http://localhost:5173"

$AiPython = Join-Path $RepoRoot "ai-service\.venv\Scripts\python.exe"

Write-Host "Starting AI Service (:8000), Backend (:4000), and Frontend Preview (:5173)..." -ForegroundColor Cyan
$aiProc = Start-Process -FilePath $AiPython -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8000" -WorkingDirectory (Join-Path $RepoRoot "ai-service") -PassThru -WindowStyle Hidden
$beProc = Start-Process -FilePath "node" -ArgumentList "dist/server.js" -WorkingDirectory (Join-Path $RepoRoot "backend") -PassThru -WindowStyle Hidden
$feProc = Start-Process -FilePath "npm.cmd" -ArgumentList "run","preview","--","--host","127.0.0.1","--port","5173","--strictPort" -WorkingDirectory (Join-Path $RepoRoot "frontend") -PassThru -WindowStyle Hidden

$exitCode = 1
try {
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 1
        try {
            $h = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/v1/health" -TimeoutSec 2
            $fe = Invoke-WebRequest -Uri "http://127.0.0.1:5173" -UseBasicParsing -TimeoutSec 2
            if ($h.database.connected -and $h.aiService.reachable -and $fe.StatusCode -eq 200) {
                $ready = $true
                break
            }
        } catch {}
    }
    if (-not $ready) {
        throw "StudyForge stack did not become healthy in time for E2E."
    }

    Write-Host "Stack healthy! Running Playwright E2E suite..." -ForegroundColor Green
    Push-Location (Join-Path $RepoRoot "e2e")
    try {
        & npx.cmd playwright test
        $exitCode = $LASTEXITCODE
    } finally {
        Pop-Location
    }
} finally {
    foreach ($proc in @($feProc, $beProc, $aiProc)) {
        if ($proc -and !$proc.HasExited) {
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
    }
    # Ensure child preview processes on port 5173 are also cleaned up
    $ports = @(4000, 5173, 8000)
    foreach ($port in $ports) {
        Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue |
            Select-Object -ExpandProperty OwningProcess -Unique |
            ForEach-Object {
                if ($_ -and $_ -gt 4) { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
            }
    }
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $TmpRoot
}

exit $exitCode
