# Host both demo modules with the real Graftcode Gateway (gg.exe) on Windows.
# Set $env:GC_PROJECT_KEY first for stable MCP/registry URLs.
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
Push-Location services/typescript-transforms; npx tsc -p tsconfig.json; Pop-Location
$cors = "infrastructure/gateway/cors.config"
Start-Process gg -ArgumentList "--modules ./services/python-analytics/ --runtime python --port 8001 --httpPort 8101 --corsConfig $cors" -NoNewWindow
Start-Process gg -ArgumentList "./services/typescript-transforms/package.json --port 8002 --httpPort 8102 --corsConfig $cors" -NoNewWindow
Write-Host "Python MCP  http://localhost:8101/mcp   Vision http://localhost:8001/GV"
Write-Host "Node   MCP  http://localhost:8102/mcp   Vision http://localhost:8002/GV"
