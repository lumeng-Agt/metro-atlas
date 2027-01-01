$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$assets = Join-Path $root 'unity\Assets'
$dst = Join-Path $assets 'StreamingAssets\Shenzhen'
New-Item -ItemType Directory -Force "$dst\buildings","$assets\MetroCore" | Out-Null
Copy-Item "$root\src\MetroCore\*.cs" "$assets\MetroCore" -Force
Copy-Item "$root\data\compiled\*.bin","$root\data\compiled\*.json" $dst -Force
Copy-Item "$root\data\compiled\buildings\*.bin" "$dst\buildings" -Force
foreach ($file in Get-ChildItem "$dst\buildings" -File -Filter '*.bin') {
    if ($file.Name -match '^-?\d+_-?\d+\.bin$' -and !(Test-Path -LiteralPath "$root\data\compiled\buildings\$($file.Name)")) {
        Remove-Item -LiteralPath $file.FullName
    }
}
