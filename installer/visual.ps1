param([string]$Setup)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$out = "shots"; New-Item -ItemType Directory -Force $out | Out-Null
$shell = New-Object -ComObject WScript.Shell
function Shot($n) { $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; $g=[Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0,0,0,0,$i.Size); $m=New-Object IO.MemoryStream; $c=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'}; $q=New-Object Drawing.Imaging.EncoderParameters 1; $q.Param[0]=New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality),([long]72); $i.Save($m,$c,$q); $t=[Convert]::ToBase64String($m.ToArray()); for($k=0;$k -lt $t.Length;$k+=4000){ Write-Host "B64 $n $($t.Substring($k,[Math]::Min(4000,$t.Length-$k)))" }; Write-Host "shot $n $($b.Width)x$($b.Height)" }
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

Get-Content "$env:TEMP\EditMaster-Setup.log" -Encoding UTF8 | Write-Host
