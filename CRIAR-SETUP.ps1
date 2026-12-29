# Cria o setup do Edit Master neste computador, com os mesmos passos do GitHub Actions.
param([switch]$SkipTests)

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
Set-Location $Root

function Step([string]$Message) { Write-Host "`n== $Message ==" -ForegroundColor Yellow }
function Check([string]$Failure) { if ($LASTEXITCODE -ne 0) { throw $Failure } }

Step "Verificando ferramentas"
$needed = [ordered]@{
  npm   = "Instale o Node.js 22 LTS."
  cargo = "Instale o Rust pelo rustup."
  git   = "Instale o Git para Windows."
  cmake = "Instale o CMake e adicione ao PATH."
}
foreach ($name in $needed.Keys) {
  if (-not (Get-Command $name -ErrorAction SilentlyContinue)) { throw "Falta $name. $($needed[$name])" }
}

Step "Preparando FFmpeg e Whisper"
& (Join-Path $Root "installer\prepare-media-tools.ps1")

Step "Instalando dependências JavaScript"
npm ci
Check "Falha ao instalar as dependências JavaScript."

if ($SkipTests) { Write-Warning "Testes pulados a pedido (-SkipTests)." }
else {
  Step "Executando os testes"
  npm test
  Check "Os testes JavaScript falharam; o setup não será gerado."
  cargo test --manifest-path src-tauri/Cargo.toml
  Check "Os testes Rust falharam; o setup não será gerado."
}

Step "Gerando o setup"
& (Join-Path $Root "installer\build-installer.ps1")
Start-Process explorer.exe -ArgumentList (Join-Path $Root "installer\out")
