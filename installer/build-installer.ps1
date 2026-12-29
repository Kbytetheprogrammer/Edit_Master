# Gera o setup final: desinstalador próprio + aplicativo + ferramentas + janela de instalação.
# Rode antes: npm ci e installer\prepare-media-tools.ps1.

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Resources = Join-Path $Root "src-tauri\resources"
$Output = Join-Path $PSScriptRoot "out"
$Icon = Join-Path $Root "src-tauri\icons\icon-m.ico"
$Compiler = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"

function Get-Bytes([string]$Path) {
  if (-not (Test-Path $Path)) { return 0 }
  [long](Get-ChildItem $Path -File -Recurse | Measure-Object Length -Sum).Sum
}

# O compilador vem com o Windows, então o setup não depende de instalar nada antes.
function Build-Window([string]$Source, [string]$Target, [string[]]$Embedded) {
  $arguments = @("/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/warnaserror+", "/codepage:65001",
    "/out:$Target", "/win32icon:$Icon", "/win32manifest:$(Join-Path $PSScriptRoot 'app.manifest')",
    "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll") + $Embedded +
    @((Join-Path $PSScriptRoot "Wizard.cs"), (Join-Path $PSScriptRoot $Source))
  & $Compiler @arguments
  if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar $Source." }
}

foreach ($tool in "ffmpeg\ffmpeg.exe", "ffmpeg\ffprobe.exe", "whisper\whisper-cli.exe", "whisper\ggml-tiny.bin") {
  if (-not (Test-Path (Join-Path $Resources $tool))) { throw "Falta $tool. Rode installer\prepare-media-tools.ps1 antes." }
}

$version = (Get-Content (Join-Path $Root "src-tauri\tauri.conf.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version
$sources = Get-Content (Join-Path $PSScriptRoot "Wizard.cs") -Raw -Encoding UTF8
if (-not $sources.Contains("AssemblyVersion(`"$version.0`")")) { throw "A versão em installer\Wizard.cs é diferente da versão $version do aplicativo." }

Remove-Item $Output -Recurse -Force -ErrorAction SilentlyContinue
$uninstallerDir = Join-Path $Resources "uninstaller"
New-Item -ItemType Directory -Force -Path $Output, $uninstallerDir | Out-Null

Write-Host "Compilando o desinstalador..."
Build-Window "Uninstaller.cs" (Join-Path $uninstallerDir "EditMasterUninstaller.exe") @()

Write-Host "Compilando o aplicativo e o pacote..."
$bundle = Join-Path $Root "src-tauri\target\release\bundle\nsis"
Remove-Item $bundle -Recurse -Force -ErrorAction SilentlyContinue
Push-Location $Root
try { npm run tauri:build } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { throw "A compilação do aplicativo falhou." }
$package = Get-ChildItem $bundle -Filter "*-setup.exe" | Select-Object -First 1
if (-not $package) { throw "O pacote NSIS não foi gerado em $bundle." }

$app = (Get-Item (Join-Path $Root "src-tauri\target\release\edit-master.exe")).Length + (Get-Bytes $uninstallerDir) +
  (Get-Bytes (Join-Path $Root "src-tauri\sons")) + (Get-Item (Join-Path $Resources "whisper\whisper-cli.exe")).Length
$sizes = Join-Path $Output "payload.ini"
[IO.File]::WriteAllLines($sizes, @("Version=$version", "Build=$env:EDIT_MASTER_BUILD", "App=$app",
  "Lessons=$(Get-Bytes (Join-Path $Root 'src-tauri\aulas'))",
  "Ffmpeg=$(Get-Bytes (Join-Path $Resources 'ffmpeg'))", "Whisper=$(Get-Bytes (Join-Path $Resources 'whisper'))"))

Write-Host "Montando o setup..."
$setup = Join-Path $Output "Edit-Master-$version-Setup.exe"
Build-Window "Setup.cs" $setup @("/resource:$($package.FullName),EditMasterPayload.exe", "/resource:$sizes,payload.ini")
Remove-Item $sizes

$file = Get-Item $setup
if ($file.Length -le $package.Length) { throw "O setup saiu menor que o pacote que deveria conter." }
Write-Host ("Setup pronto: {0} ({1:N1} MB)" -f $file.FullName, ($file.Length / 1MB)) -ForegroundColor Green
