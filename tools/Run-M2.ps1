param([string]$Action='ShenzhenBuild.Player', [string]$Editor='D:\Tuanjie\Editor\2022.3.62t21\Editor\Tuanjie.exe')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root
$work = "$root\.m2-run"
New-Item $work -ItemType Directory -Force | Out-Null
foreach ($dir in 'Assets','Packages','ProjectSettings','.codely-cli\extensions\TJGenerators\Packages') {
    robocopy "unity\$dir" "$work\$dir" /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copy $dir" }
}
$argsList = @('-batchmode','-projectPath',"$work",'-logFile',"$work\editor.log",'-force-d3d11')
if ($Action -ne 'Import') { $argsList += @('-executeMethod',$Action) }
if ($Action -ne 'ShenzhenBuild.Capture') { $argsList += '-quit' }
$proc = Start-Process -WindowStyle Hidden -FilePath $Editor -ArgumentList $argsList -PassThru
$proc.WaitForExit()
exit $proc.ExitCode

