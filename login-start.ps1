[CmdletBinding(SupportsShouldProcess)]
param([Parameter(Mandatory)][ValidateSet('Enable','Disable')][string]$Action)
$ErrorActionPreference = 'Stop'
$startup = [Environment]::GetFolderPath('Startup')
if (-not $startup) { throw 'The current user has no Startup folder.' }
$path = Join-Path $startup 'AI Bridge Service.lnk'
$marker = 'AI Bridge local service (login-start.ps1)'
$exists = Test-Path -LiteralPath $path
if (-not $exists -and $Action -eq 'Disable') { return }
if (-not $PSCmdlet.ShouldProcess($path, $Action)) { return }
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
if ($exists -and $link.Description -ne $marker) { throw 'Startup shortcut belongs to another application.' }
if ($Action -eq 'Disable') {
    Remove-Item -LiteralPath $path
    return
}
$daemon = (Get-Item -LiteralPath (Join-Path $PSScriptRoot 'daemon.mjs')).FullName
$link.TargetPath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$link.Arguments = '"' + $daemon + '"'
$link.WorkingDirectory = $PSScriptRoot
$link.Description = $marker
$link.WindowStyle = 7
$link.Save()
