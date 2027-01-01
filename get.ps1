# Installs Tel Aviv with one line in PowerShell:
#   irm https://raw.githubusercontent.com/okanfaz2023-del/tel-aviv/main/get.ps1 | iex
# No admin needed. Run it again any time to update or repair. It never closes your terminal.
& {
  $ErrorActionPreference = 'Stop'
  $from = if ($env:TEL_AVIV_TEST_APP) { $env:TEL_AVIV_TEST_APP } else { 'https://github.com/okanfaz2023-del/tel-aviv.git' }
  foreach ($p in @(@{ cmd = 'git'; id = 'Git.Git'; name = 'Git' }, @{ cmd = 'node'; id = 'OpenJS.NodeJS.LTS'; name = 'Node' })) {
    if (Get-Command $p.cmd -ErrorAction SilentlyContinue) { continue }
    $a = try { Read-Host "Tel Aviv needs $($p.name), which isn't on this computer. Install it now? (y/n)" } catch { 'n' }
    if ($a -notmatch '^y') { Write-Host "Nothing was installed. Get $($p.name) first, then run this again." -ForegroundColor Yellow; return }
    winget install --id $p.id -e --source winget | Out-Host
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    if (-not (Get-Command $p.cmd -ErrorAction SilentlyContinue)) { Write-Host "$($p.name) didn't install. Close this window, open a new one and run this again." -ForegroundColor Yellow; return }
  }
  $dir = Join-Path ([IO.Path]::GetTempPath()) ('tel-aviv-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  try {
    Write-Host 'Getting Tel Aviv...'
    $ErrorActionPreference = 'Continue'
    git clone --quiet $from $dir
    if ($LASTEXITCODE) { Write-Host "Couldn't download Tel Aviv. Check the internet connection and run this again." -ForegroundColor Yellow; return }
    $more = @(); if ($env:TEL_AVIV_TEST_API) { $more += '-NoShortcut' }
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dir 'install.ps1') @more | Out-Host
    if ($LASTEXITCODE) { return }
    Write-Host ''
    Write-Host 'Next: restart Claude and Codex, then tell either one:' -ForegroundColor Magenta
    Write-Host '  connect me to Tel Aviv'
  } finally { if (Test-Path $dir) { Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue } }
}
