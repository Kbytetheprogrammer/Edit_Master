# Baixa e confere o FFmpeg e o Whisper que vão dentro do setup (src-tauri\resources).
# Só baixa de novo o que estiver faltando. Use -Force para refazer tudo.
param([switch]$Force)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = Split-Path -Parent $PSScriptRoot
$Resources = Join-Path $Root "src-tauri\resources"
$FfmpegDir = Join-Path $Resources "ffmpeg"
$WhisperDir = Join-Path $Resources "whisper"
$Work = Join-Path ([IO.Path]::GetTempPath()) "EditMaster-BuildTools"

$FfmpegBase = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest"
$FfmpegName = "ffmpeg-n8.1-latest-win64-gpl-shared-8.1.zip"
$WhisperTag = "v1.9.6"
$ModelUrl = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin"
$ModelSha256 = "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21"

function Get-File([string]$Url, [string]$Target) {
  for ($attempt = 1; ; $attempt++) {
    try {
      Invoke-WebRequest -Uri $Url -OutFile $Target -UseBasicParsing -TimeoutSec 600
      return
    } catch {
      if ($attempt -ge 4) { throw "Não foi possível baixar ${Url}: $($_.Exception.Message)" }
      Write-Warning "Tentativa $attempt falhou: $($_.Exception.Message)"
      Start-Sleep -Seconds (5 * $attempt)
    }
  }
}

function Assert-Sha256([string]$File, [string]$Expected) {
  $actual = (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash
  if ($actual -ne $Expected) { throw "O arquivo $(Split-Path -Leaf $File) não confere com o original (SHA-256 $actual, esperado $Expected)." }
}

function Invoke-Native([string]$Command, [string[]]$Arguments) {
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Command terminou com o código $LASTEXITCODE." }
}

if ($Force) { Remove-Item $FfmpegDir, $WhisperDir -Recurse -Force -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force -Path $Work, $FfmpegDir, $WhisperDir | Out-Null

if (-not (Test-Path (Join-Path $FfmpegDir "ffmpeg.exe"))) {
  Write-Host "Baixando FFmpeg..."
  $zip = Join-Path $Work $FfmpegName
  $sums = Join-Path $Work "checksums.sha256"
  Get-File "$FfmpegBase/$FfmpegName" $zip
  Get-File "$FfmpegBase/checksums.sha256" $sums
  $line = Get-Content $sums | Where-Object { $_ -match ("\s\*?" + [regex]::Escape($FfmpegName) + "$") } | Select-Object -First 1
  if (-not $line) { throw "O FFmpeg baixado não aparece na lista de verificação da mesma versão." }
  Assert-Sha256 $zip ($line -split "\s+")[0]
  $open = Join-Path $Work "ffmpeg"
  Remove-Item $open -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive -LiteralPath $zip -DestinationPath $open
  $bin = (Get-ChildItem $open -Filter ffmpeg.exe -Recurse | Select-Object -First 1).DirectoryName
  # O ffplay é um reprodutor à parte que o editor não usa.
  Get-ChildItem -LiteralPath $bin -File | Where-Object { $_.Name -ne "ffplay.exe" } | Copy-Item -Destination $FfmpegDir -Force
  Get-ChildItem $open -Filter "LICENSE*" -Recurse -File | Select-Object -First 1 | Copy-Item -Destination (Join-Path $FfmpegDir "LICENSE.txt") -Force
}
$filters = & (Join-Path $FfmpegDir "ffmpeg.exe") -hide_banner -filters 2>$null
if (-not ($filters | Where-Object { $_ -match "\bsubtitles\b" })) { throw "Este FFmpeg não grava legendas (filtro subtitles ausente)." }
Invoke-Native (Join-Path $FfmpegDir "ffprobe.exe") @("-hide_banner", "-loglevel", "error", "-version")

if (-not (Test-Path (Join-Path $WhisperDir "whisper-cli.exe"))) {
  Write-Host "Compilando Whisper $WhisperTag..."
  $source = Join-Path $Work "whisper-$WhisperTag"
  $build = Join-Path $Work "whisper-$WhisperTag-build"
  if (-not (Test-Path (Join-Path $source "CMakeLists.txt"))) {
    Invoke-Native "git" @("clone", "--quiet", "--depth", "1", "--branch", $WhisperTag, "https://github.com/ggml-org/whisper.cpp.git", $source)
  }
  # GGML_NATIVE=OFF: com as instruções do computador que compila, o programa fecharia
  # sozinho em processadores mais antigos. O runtime do C++ vai embutido.
  Invoke-Native "cmake" @("-S", $source, "-B", $build, "-A", "x64",
    "-DGGML_NATIVE=OFF", "-DGGML_OPENMP=OFF", "-DBUILD_SHARED_LIBS=OFF",
    "-DCMAKE_POLICY_DEFAULT_CMP0091=NEW", "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded",
    "-DWHISPER_BUILD_TESTS=OFF", "-DWHISPER_BUILD_EXAMPLES=ON", "-DWHISPER_BUILD_SERVER=OFF")
  Invoke-Native "cmake" @("--build", $build, "--config", "Release", "--target", "whisper-cli", "--parallel")
  Get-ChildItem $build -Filter whisper-cli.exe -Recurse | Select-Object -First 1 | Copy-Item -Destination $WhisperDir -Force
  Copy-Item (Join-Path $source "LICENSE") (Join-Path $WhisperDir "LICENSE.txt") -Force
}
$model = Join-Path $WhisperDir "ggml-tiny.bin"
if (-not (Test-Path $model)) {
  Write-Host "Baixando o modelo Whisper Tiny..."
  $partial = Join-Path $Work "ggml-tiny.bin"
  Get-File $ModelUrl $partial
  Assert-Sha256 $partial $ModelSha256
  Move-Item $partial $model -Force
}

Get-ChildItem $FfmpegDir, $WhisperDir -File | Select-Object Name, @{ n = "MB"; e = { [math]::Round($_.Length / 1MB, 1) } } | Format-Table -AutoSize
