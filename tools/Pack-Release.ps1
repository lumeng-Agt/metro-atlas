param([switch]$ReuseBuild)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$work="$root\.m2-run"
$build="$root\build"
$player="$build\Windows"
$archive="$build\MetroShenzhen-win-x64.zip"
New-Item -ItemType Directory -Force $work,$player|Out-Null
$stored=@()
foreach($dir in "$root\saves","$player\saves"){
    if(Test-Path -LiteralPath $dir){$stored+=@(Get-ChildItem -LiteralPath $dir -Recurse -File|Get-FileHash)}
}
function Invoke-MetroBuild([string]$method,[string]$log){
    & "$PSScriptRoot\Run-M2.ps1" "ShenzhenBuild.$method" |Out-Host
    $code=$LASTEXITCODE
    Copy-Item "$work\editor.log" -Destination $log -Force
    return ($code -eq 0 -and (Select-String -Path $log -Pattern 'Metro build: Succeeded errors=0' -Quiet))
}
function Clear-MetroOutput([string]$path){
    if(!(Test-Path -LiteralPath $path)){return}
    $item=Get-Item -LiteralPath $path -Force
    $allowed=@("$work\Unpacked","$work\Distribution","$work\Managed","$work\Native","$player\Metro_Data","$player\MonoBleedingEdge","$player\unity_BurstDebugInformation_DoNotShip","$player\GameAssembly.dll")
    if($item.FullName -notin $allowed -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "Unexpected output path $path"}
    Remove-Item -LiteralPath $item.FullName -Recurse -Force
}
$nativeLog="$work\il2cpp.log"
$monoLog="$work\mono.log"
if(!$ReuseBuild){
    Push-Location $root
    try{
        dotnet test -c Release
        if($LASTEXITCODE -ne 0){throw 'Core tests failed'}
        & "$PSScriptRoot\Sync-Metro.ps1"
        Clear-MetroOutput "$work\Native"
        $native=Invoke-MetroBuild 'Native' $nativeLog
    }finally{Pop-Location}
}else{$native=Select-String -Path $nativeLog -Pattern 'Metro build: Succeeded errors=0' -Quiet}
$failure=''
if(!$native){
    $evidence=Select-String -Path $nativeLog -Pattern 'toolchain|not able to find a Visual Studio|Windows 10 SDK|Windows SDK|Visual Studio .*not found'|ForEach-Object {$_.Line.Trim()}|Select-Object -Unique -First 6
    if(!$evidence){throw "IL2CPP failed for an unrecognized reason. See $nativeLog"}
    $failure=$evidence -join ' / '
    if(!$ReuseBuild){
        Clear-MetroOutput "$work\Managed"
        if(!(Invoke-MetroBuild 'Managed' $monoLog)){throw "Mono failed. See $monoLog"}
    }
    if(!(Select-String -Path $monoLog -Pattern 'Metro build: Succeeded errors=0' -Quiet)){throw 'No verified Mono build'}
    $stage="$work\Managed"
    $backend='Mono'
}else{$stage="$work\Native";$backend='IL2CPP'}
if(!(Test-Path "$stage\Metro.exe") -or !(Test-Path "$stage\Metro_Data\StreamingAssets\Shenzhen\city_profile.json")){throw 'Incomplete build'}
$dist="$work\Distribution"
Clear-MetroOutput $dist
New-Item -ItemType Directory -Path $dist |Out-Null
foreach($entry in Get-ChildItem -LiteralPath $stage){
    if($entry.Name -match 'DoNotShip|BackUpThisFolder|\.pdb$|^saves$|\.metro$'){continue}
    Copy-Item -LiteralPath $entry.FullName -Destination $dist -Recurse -Force
}
@"
@echo off
cd /d "%~dp0"
start "" "%~dp0Metro.exe"
"@|Set-Content "$dist\开始游戏.cmd" -Encoding ascii
@"
造一座地铁  /  深圳
请先完整解压到可写目录，再双击「开始游戏.cmd」或 Metro.exe。
勿单独移动 Metro.exe。游戏可离线运行。
B 修地铁，左键落站，右键撤回，Enter 通车。Space 暂停，1 至 4 调速。
Ctrl+E 切换总工模式，数字键 5 开启 16 倍速。X 地下透视，N 日夜，H 历史线网。
右上角性能按钮可切换流畅、均衡、精致。集成显卡建议先选流畅。
便携版存档与年鉴在游戏目录的 saves 文件夹。更新前请保留这个文件夹。
"@|Set-Content "$dist\开始之前.txt" -Encoding utf8
if(Get-Process Metro -ErrorAction SilentlyContinue|Where-Object {$_.Path -eq "$player\Metro.exe"}){throw '请退出正在运行的 Metro.exe 后再打包'}
foreach($name in 'Metro_Data','MonoBleedingEdge','unity_BurstDebugInformation_DoNotShip','GameAssembly.dll'){Clear-MetroOutput "$player\$name"}
Copy-Item "$dist\*" -Destination $player -Recurse -Force
& "$PSScriptRoot\Capture-M6.ps1"
foreach($item in $stored){
    if((Get-FileHash -LiteralPath $item.Path).Hash -ne $item.Hash){throw "Save changed $($item.Path)"}
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip="$work\release.zip"
if(Test-Path -LiteralPath $zip){Remove-Item -LiteralPath $zip -Force}
[IO.Compression.ZipFile]::CreateFromDirectory($dist,$zip,[IO.Compression.CompressionLevel]::Optimal,$false,[Text.Encoding]::UTF8)
$unpacked="$work\Unpacked"
Clear-MetroOutput $unpacked
[IO.Compression.ZipFile]::ExtractToDirectory($zip,$unpacked,[Text.Encoding]::UTF8)
$files=@(Get-ChildItem -LiteralPath $dist -Recurse -File)
if(@(Get-ChildItem $unpacked -Recurse -File).Count -ne $files.Count){throw 'Entry count mismatch'}
function Get-ReleaseDigest([string]$path){
    $stream=[IO.File]::OpenRead($path)
    $hash=[Security.Cryptography.SHA256]::Create()
    try{return [BitConverter]::ToString($hash.ComputeHash($stream))}
    finally{$hash.Dispose();$stream.Dispose()}
}
foreach($f in $files){
    $name=$f.FullName.Substring($dist.Length+1)
    if($name -match '(?:^|\\)saves\\|\.metro$|\.pdb$|\.ogg$|announcement_manifest'){throw "Unexpected content $name"}
    $sum=Get-ReleaseDigest $f.FullName
    if((Get-ReleaseDigest "$unpacked\$name") -ne $sum -or (Get-ReleaseDigest "$player\$name") -ne $sum){throw "Mismatch $name"}
}
Move-Item -LiteralPath $zip -Destination $archive -Force
$result=Get-Content "$root\docs\m6-runtime.json" -Raw -Encoding UTF8|ConvertFrom-Json
$result | Add-Member -NotePropertyName build -NotePropertyValue ([ordered]@{
    backend=$backend; il2cppAttempted=$true; il2cppSucceeded=$native; il2cppFailure=$failure
    monoFallback=(!$native);releaseErrors=0;existingSavesUnchanged=$true;preservedFiles=$stored.Count
})
$result | Add-Member -NotePropertyName release -NotePropertyValue ([ordered]@{
    path=$archive;bytes=(Get-Item $archive).Length;sha256=(Get-FileHash $archive).Hash
    extractedFiles=$files.Count;allFilesMatch=$true;includesSaves=$false
    yearbookSha256=(Get-FileHash $result.poster).Hash
})
$json=$result|ConvertTo-Json -Depth 8
[IO.File]::WriteAllText("$root\docs\m6-verification.json",$json,[Text.UTF8Encoding]::new($false))
Clear-MetroOutput $unpacked
Clear-MetroOutput $dist
Write-Host "Verified $backend / $($files.Count) files / $archive"
