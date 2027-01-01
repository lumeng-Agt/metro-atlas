$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$exe="$root\build\Windows\Metro.exe"
$log="$root\.m2-run\m4.log"
New-Item -ItemType Directory -Force "$root\.m2-run" | Out-Null
$argsList=@('-metroM4',"$root\docs",'-screen-fullscreen','0','-screen-width','1920','-screen-height','1080','-force-d3d11','-logFile',$log)
$started=[DateTime]::UtcNow
& $exe @argsList | Out-Null
if($LASTEXITCODE -ne 0 -or !(Select-String -Path $log -Pattern 'M4 saved' -Quiet)){throw "First session failed. See $log"}
$log="$root\.m2-run\m4-reload.log"
$argsList[-1]=$log
& $exe @argsList -resumeM4 | Out-Null
if($LASTEXITCODE -ne 0 -or !(Select-String -Path $log -Pattern 'M4 verified=True' -Quiet)) {throw "Verification failed. See $log"}
$file=Get-Item "$root\docs\m4-verification.json"
$report=Get-Content -LiteralPath $file.FullName -Encoding UTF8 -Raw | ConvertFrom-Json
if($file.LastWriteTimeUtc -lt $started -or $report.consoleErrors -ne 0 -or $report.conservationError -ne 0 -or
   $report.shots.Count -ne 6 -or $report.width -lt 1920 -or $report.height -lt 1080) {
    throw "Invalid report $file"
}
Add-Type -AssemblyName System.Drawing
foreach($shot in $report.shots) {
    $png=Get-Item "$root\docs\screenshots\m4\$($shot.name).png"
    $image=[Drawing.Image]::FromFile($png.FullName)
    try {
        if($png.LastWriteTimeUtc -lt $started -or $image.Width -ne $report.width -or $image.Height -ne $report.height) {
            throw "Stale or incorrectly sized screenshot $png"
        }
    } finally { $image.Dispose() }
}
Get-Content -LiteralPath $file.FullName -Encoding UTF8 -Raw

