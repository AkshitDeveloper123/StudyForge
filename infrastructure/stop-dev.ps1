Write-Host "Stopping StudyForge dev processes on ports 4000, 5173, and 8000..." -ForegroundColor Cyan

$ports = @(4000, 5173, 8000)
foreach ($port in $ports) {
    $conns = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($pidVal in $conns) {
        if ($pidVal -and $pidVal -gt 4) {
            Stop-Process -Id $pidVal -Force -ErrorAction SilentlyContinue
            Write-Host "Stopped PID $pidVal on port $port" -ForegroundColor Green
        }
    }
}
