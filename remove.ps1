# Takes Tel Aviv off this computer with one line in PowerShell:
#   irm https://raw.githubusercontent.com/okanfaz2023-del/tel-aviv/main/remove.ps1 | iex
# Your projects, and any backups and job results Tel Aviv saved, are left alone.
& {
  $base = if ($env:TEL_AVIV_HOME) { $env:TEL_AVIV_HOME } else { Join-Path $env:USERPROFILE '.tel-aviv' }
  $setup = Join-Path $base 'app\src\setup.mjs'
  if (-not (Test-Path $setup)) { Write-Host "Tel Aviv isn't installed on this computer."; return }
  $more = @(); if ($env:TEL_AVIV_TEST_API) { $more += '--no-shortcut' }
  node $setup --remove @more | Out-Host
}
