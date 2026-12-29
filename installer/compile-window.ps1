# Compila as janelas do instalador e do desinstalador. Usado por build-installer.ps1 e test-screens.ps1.

# O compilador vem com o Windows, então o setup não depende de instalar nada antes.
function Build-Window([string]$Source, [string]$Target, [string[]]$Embedded) {
  $arguments = @("/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/warnaserror+", "/codepage:65001",
    "/out:$Target", "/win32icon:$(Join-Path (Split-Path -Parent $PSScriptRoot) 'src-tauri\icons\icon-m.ico')", "/win32manifest:$(Join-Path $PSScriptRoot 'app.manifest')",
    "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll") + $Embedded +
    @((Join-Path $PSScriptRoot "Wizard.cs"), (Join-Path $PSScriptRoot "Scene.cs"), (Join-Path $PSScriptRoot $Source))
  & (Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe") @arguments
  if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar $Source." }
}
