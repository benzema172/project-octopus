# TenderLoop: separate local-only Ollama instance. No installation, no account, no persistent environment changes.
$ErrorActionPreference = 'Stop'
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) { Write-Host 'Install Ollama from https://ollama.com/download first.'; exit 1 }
if (Get-NetTCPConnection -LocalPort 11435 -State Listen -ErrorAction SilentlyContinue) { Write-Host 'Port 11435 is already occupied. No changes were made.'; exit 1 }
$env:OLLAMA_HOST = '127.0.0.1:11435'
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_ORIGINS = 'https://project-octopus-alpha.vercel.app'
Write-Host 'Starting separate local-only Ollama. Confirm its log reports Ollama cloud disabled: true. Close this window to stop.'
& ollama serve
