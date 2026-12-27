param(
  [ValidateSet('Status', 'Enable', 'Disable')]
  [string] $Action = 'Status'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$batch = Join-Path $root 'start-bot.bat'
$folder = [Environment]::GetFolderPath('Startup')
$path = Join-Path $folder 'Oongang Bots.lnk'
$shell = New-Object -ComObject WScript.Shell
$exists = Test-Path -LiteralPath $path -PathType Leaf
$link = $shell.CreateShortcut($path)
if ($exists -and $link.TargetPath -ne $batch) {
  throw "Another shortcut already uses $path"
}

if ($Action -eq 'Enable') {
  foreach ($file in @($batch, 'tools\start-bot.mjs', 'tools\caddy.exe', 'Caddyfile', '.env', 'src\index.ts', 'src\chzzk\main.ts')) {
    $target = if ([IO.Path]::IsPathRooted($file)) { $file } else { Join-Path $root $file }
    if (!(Test-Path -LiteralPath $target -PathType Leaf)) { throw "Missing $target" }
  }
  Get-Command node.exe -ErrorAction Stop | Out-Null
  $link.TargetPath = $batch
  $link.WorkingDirectory = $root
  $link.Arguments = ''
  $link.WindowStyle = 7
  $link.Description = 'Oongang Discord, CHZZK Chat and Caddy'
  $link.Save()
} elseif ($Action -eq 'Disable' -and $exists) {
  Remove-Item -LiteralPath $path
}

if (Test-Path -LiteralPath $path -PathType Leaf) {
  $saved = $shell.CreateShortcut($path)
  if ($saved.TargetPath -ne $batch -or $saved.WorkingDirectory -ne $root -or
      $saved.WindowStyle -ne 7 -or $saved.Arguments) { throw 'Unexpected startup shortcut settings.' }
  Write-Output "Enabled at sign-in (minimized): $batch"
} else {
  if ($Action -eq 'Enable') { throw 'Shortcut was not saved.' }
  Write-Output 'Sign-in shortcut disabled.'
}
