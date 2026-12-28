param([string]$Setup)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$out = "shots"; New-Item -ItemType Directory -Force $out | Out-Null
$shell = New-Object -ComObject WScript.Shell
function Shot($n) { $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; $g=[Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0,0,0,0,$i.Size); $i.Save("$pwd\shots\$n.png"); Write-Host "shot $n $($b.Width)x$($b.Height)" }
function Key($title,$k) { Write-Host "activate: $($shell.AppActivate($title))"; Start-Sleep -Milliseconds 400; $shell.SendKeys($k); Start-Sleep 2 }
$p = Start-Process $Setup -PassThru; Start-Sleep 6; Shot "01-inicio"
Key $p.Id "{ENTER}"; Shot "02-pasta"
Key $p.Id "{ENTER}"; Shot "03-componentes"
Key $p.Id "{ENTER}"; Start-Sleep 6; Shot "04-instalando"
for ($i=0; $i -lt 90 -and -not (Test-Path "$env:ProgramFiles\Edit Master\EditMasterUninstaller.exe"); $i++) { Start-Sleep 1 }
Start-Sleep 5; Shot "05-pronto"
Key $p.Id "{ENTER}"; Start-Sleep 20; Shot "06-app"
Get-Process edit-master -ErrorAction SilentlyContinue | Format-Table Id, MainWindowTitle
$u = Start-Process "$env:ProgramFiles\Edit Master\EditMasterUninstaller.exe" -PassThru; Start-Sleep 5; Shot "07-desinstalar"
$q = Get-Process EditMasterUninstaller | Select-Object -First 1
Key $q.Id "{ENTER}"; Shot "08-aberto-aviso"
Get-Process edit-master -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2
$shell.SendKeys("{ENTER}"); Start-Sleep 12; Shot "09-removido"
Key $q.Id "{ENTER}"; Start-Sleep 5; Test-Path "$env:ProgramFiles\Edit Master"
