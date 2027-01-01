# Installs Tel Aviv for the person running it. No admin needed.
#   install.ps1                   install or update
#   install.ps1 -InstallMissing   also install Git or Node if they're missing
#   install.ps1 -Remove           take it off this computer
param([switch]$InstallMissing, [switch]$Remove, [switch]$NoShortcut)
$ErrorActionPreference = 'Stop'
foreach ($p in @(@{ cmd = 'git'; id = 'Git.Git'; name = 'Git' }, @{ cmd = 'node'; id = 'OpenJS.NodeJS.LTS'; name = 'Node' })) {
  if (Get-Command $p.cmd -ErrorAction SilentlyContinue) { continue }
  if (-not $InstallMissing) { Write-Output "$($p.name) is missing. Run this again with -InstallMissing to install it."; exit 1 }
  winget install --id $p.id -e --source winget
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not (Get-Command $p.cmd -ErrorAction SilentlyContinue)) { Write-Output "$($p.name) didn't install. Install it, then run this again."; exit 1 }
}
if ([int]((node --version) -replace '^v(\d+).*', '$1') -lt 20) { Write-Output 'Node is too old. Install the current version, then run this again.'; exit 1 }
$flags = @(); if ($Remove) { $flags += '--remove' }; if ($NoShortcut) { $flags += '--no-shortcut' }
node (Join-Path $PSScriptRoot 'src\setup.mjs') @flags
$code = $LASTEXITCODE
if (-not $code -and -not $Remove) { Write-Output ''; Write-Output 'Next: restart Claude and Codex, then tell either one: connect me to Tel Aviv' }
# The download isn't needed any more. Only the folder the install line makes is cleaned up.
if ($PSScriptRoot -eq (Join-Path $env:TEMP 'tel-aviv')) { Remove-Item $PSScriptRoot -Recurse -Force -ErrorAction SilentlyContinue }
exit $code
