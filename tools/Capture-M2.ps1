$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$exe="$root\.m2-run\Player\Metro.exe"
$argsList=@('-metroVerify',"$root\docs",'-screen-fullscreen','0','-screen-width','1920','-screen-height','1080','-force-d3d11','-logFile',"$root\.m2-run\player.log")
# This interactive game window must be rendered by the desktop compositor.
& $exe @argsList | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Metro verification failed ($LASTEXITCODE)" }

$release="$root\build\Windows\Metro.exe"
if (Test-Path $release) {
    $argsList[-1]="$root\.m2-run\release.log"
    & $release @argsList | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Metro screenshot run failed ($LASTEXITCODE)" }
}
Get-Content "$root\docs\m2-verification.json"
