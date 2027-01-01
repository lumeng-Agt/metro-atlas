$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$exe="$root\build\Windows\Metro.exe"
$log="$root\.m2-run\m5.log"
New-Item -ItemType Directory -Force "$root\.m2-run" | Out-Null
$argsList=@('-metroM5',"$root\docs",'-screen-fullscreen','0','-screen-width','1920','-screen-height','1080','-force-d3d11','-logFile',$log)
$started=[DateTime]::UtcNow
& $exe @argsList | Out-Null
if($LASTEXITCODE -ne 0 -or !(Select-String -Path $log -Pattern 'M5 verified=True' -Quiet)){throw "Verification failed. See $log"}
$file=Get-Item "$root\docs\m5-verification.json"
$r=Get-Content -LiteralPath $file.FullName -Encoding UTF8 -Raw | ConvertFrom-Json
if($file.LastWriteTimeUtc -lt $started -or !$r.passed -or $r.consoleErrors -ne 0 -or $r.conservationError -ne 0 -or $r.shots.Count -ne 5){throw 'Invalid report'}
Add-Type -AssemblyName System.Drawing
foreach($name in ($r.shots.name+@('06-yearbook-poster'))){
    $png=Get-Item "$root\docs\screenshots\m5\$name.png"
    $image=[Drawing.Image]::FromFile($png.FullName)
    $width,$height=1920,1080
    if($name -eq '06-yearbook-poster'){
        $width,$height=1200,1680
        if((Get-FileHash $png.FullName).Hash -ne $r.posterSha256 -or (Get-FileHash $r.poster).Hash -ne $r.posterSha256){throw 'Poster mismatch'}
    }
    try {
        if($png.LastWriteTimeUtc -lt $started -or $image.Width -ne $width -or $image.Height -ne $height){throw "Invalid image $png"}
    } finally {$image.Dispose()}
}
Get-Content -LiteralPath $file.FullName -Encoding UTF8 -Raw
