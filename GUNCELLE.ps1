# STS-Envanter tek komut guncelleme: Apps Script (bulut) + Site (GitHub Pages) + GitHub
# Kullanim:   .\GUNCELLE.ps1 -Mesaj "Yonetim: ..."
# Ilk kurulum (tek seferlik): .\GUNCELLE.ps1 -ClaspKur
param([string]$Mesaj = "Guncelleme", [switch]$ClaspKur)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$gas = Join-Path $root "apps-script"
$fe = Join-Path $root "frontend"

function Adim($m) { Write-Host ""; Write-Host "=== $m ===" -ForegroundColor Cyan }
function Kontrol($ad) { if ($LASTEXITCODE -ne 0) { throw "$ad basarisiz oldu (kod $LASTEXITCODE)." } }

if ($ClaspKur) {
  Adim "clasp kurulumu (tek seferlik)"
  Write-Host "Onkosul: https://script.google.com/home/usersettings adresinde 'Google Apps Script API' ACIK olmali."
  npm.cmd install -g "@google/clasp"; Kontrol "clasp kurulumu"
  clasp.cmd login; Kontrol "clasp login"
  $sid = (Read-Host "Apps Script Script ID (Proje Ayarlari > Kimlikler > Komut dosyasi kimligi)").Trim()
  $tmp = Join-Path $env:TEMP ("clasp-" + [guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory $tmp | Out-Null
  Push-Location $tmp
  clasp.cmd clone $sid; $k = $LASTEXITCODE
  Pop-Location
  if ($k -ne 0) { throw "clasp clone basarisiz (Script ID dogru mu? Apps Script API acik mi?)" }
  Copy-Item (Join-Path $tmp ".clasp.json") $gas -Force
  # Buluttaki backend dosyasinin adini bul (icinde doGet olan): yerel Code.gs bu isimle gonderilecek,
  # boylece bulutta ikinci bir kopya olusmaz.
  $bk = Get-ChildItem $tmp -File | Where-Object { $_.Extension -in ".js", ".gs" -and (Select-String -Path $_.FullName -Pattern "function doGet" -Quiet) } | Select-Object -First 1
  if (-not $bk) { throw "Bulutta doGet iceren backend dosyasi bulunamadi." }
  Set-Content -Path (Join-Path $gas ".backend-name") -Value $bk.BaseName -Encoding ASCII
  Write-Host "Bulut backend dosyasi: $($bk.Name) (yerel Code.gs bu dosyanin yerine yazilacak)" -ForegroundColor Yellow
  Write-Host ""
  Push-Location $gas
  clasp.cmd deployments
  Pop-Location
  $did = (Read-Host "Web App Deployment ID (yukaridaki listeden, @HEAD OLMAYAN 'AKfycb...' ile baslayan, Web app olan)").Trim()
  Set-Content -Path (Join-Path $gas ".deploy-id") -Value $did -Encoding ASCII
  $gi = Join-Path $root ".gitignore"
  foreach ($satir in @("apps-script/.clasp.json", "apps-script/.deploy-id", "apps-script/.backend-name")) {
    if (-not (Select-String -Path $gi -SimpleMatch $satir -Quiet)) { Add-Content $gi $satir }
  }
  Remove-Item $tmp -Recurse -Force
  Write-Host "Kurulum tamam. Bundan sonra: .\GUNCELLE.ps1 -Mesaj `"aciklama`"" -ForegroundColor Green
  return
}

Adim "1/3 Apps Script (bulut)"
if ((Test-Path (Join-Path $gas ".clasp.json")) -and (Test-Path (Join-Path $gas ".deploy-id")) -and (Test-Path (Join-Path $gas ".backend-name"))) {
  # Her seferinde bulutun GUNCEL halini cek, yalnizca backend dosyasini yerel Code.gs ile degistir, gonder.
  $stage = Join-Path $env:TEMP ("clasp-push-" + [guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory $stage | Out-Null
  Copy-Item (Join-Path $gas ".clasp.json") $stage
  $bname = (Get-Content (Join-Path $gas ".backend-name") -Raw).Trim()
  $did = (Get-Content (Join-Path $gas ".deploy-id") -Raw).Trim()
  Push-Location $stage
  try {
    clasp.cmd pull; Kontrol "clasp pull"
    $hedef = Get-ChildItem $stage -File | Where-Object { $_.BaseName -eq $bname -and $_.Extension -in ".js", ".gs" } | Select-Object -First 1
    if (-not $hedef) { throw "Bulutta '$bname' dosyasi bulunamadi." }
    Copy-Item (Join-Path $gas "Code.gs") $hedef.FullName -Force
    clasp.cmd push -f; Kontrol "clasp push"
    clasp.cmd deploy -i $did -d $Mesaj; Kontrol "clasp deploy"
  } finally { Pop-Location; Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue }
  Write-Host "Apps Script yeni surum olarak yayinlandi (adres degismedi)." -ForegroundColor Green
} else {
  Get-Content (Join-Path $gas "Code.gs") -Raw -Encoding UTF8 | Set-Clipboard
  Write-Host "clasp kurulu degil: Code.gs panoya kopyalandi." -ForegroundColor Yellow
  Write-Host "Elle: script.google.com > Code.gs'i sil > Ctrl+V > Kaydet > Deploy > Manage deployments > kalem > New version > Deploy"
  Write-Host "(Otomatik icin bir kez: .\GUNCELLE.ps1 -ClaspKur)"
  Read-Host "Apps Script'i yayinladiktan sonra ENTER'a basin"
}

Adim "2/3 Site (GitHub Pages)"
Push-Location $fe
try { npm.cmd run deploy; Kontrol "npm run deploy" } finally { Pop-Location }

Adim "3/3 GitHub"
git -C $root add .
git -C $root diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
  git -C $root commit -m $Mesaj; Kontrol "git commit"
  git -C $root push origin main; Kontrol "git push"
} else { Write-Host "Commit edilecek degisiklik yok." }

Write-Host ""
Write-Host "TAMAM. Siteyi Ctrl+F5 ile yenileyin; yerel sunucuyu (001-STS-Envanter-Baslat.bat) yeniden baslatin." -ForegroundColor Green
