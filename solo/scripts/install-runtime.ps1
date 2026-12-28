param([string]$RuntimeRoot = (Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Initialize-InstallerHost {
    # PowerShell 7 parents may otherwise pass an incompatible PSModulePath to 5.1.
    foreach($module in @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Archive')) {
        Import-Module (Join-Path $PSHOME ("Modules/$module/$module.psd1")) -Force
    }
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}
Initialize-InstallerHost
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding
$script:stage='uv'
$script:completed=0
function Report-Progress([string]$Phase,[long]$Downloaded=0,[long]$Total=0,[string]$File='') {
    $event=@{stage=$script:stage;phase=$Phase;completed=$script:completed;stages=8;downloaded=$Downloaded;total=$Total;file=$File}
    [Console]::WriteLine('AMBIENT_PROGRESS '+(ConvertTo-Json -InputObject $event -Compress))
}
$runtimePath = [IO.Path]::GetFullPath($RuntimeRoot).TrimEnd('\','/')
function Assert-Owned([string]$Candidate) {
    $full=[IO.Path]::GetFullPath($Candidate)
    if(-not $full.StartsWith($runtimePath+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Runtime path boundary violation' }
    $current=$full
    while($current) {
        if(Test-Path -LiteralPath $current) {
            if((Get-Item -Force -LiteralPath $current).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Runtime paths must not use junctions or symbolic links' }
        }
        $current=Split-Path -Path $current -Parent
    }
    return $full
}
function Move-Owned([string]$Source,[string]$Destination) {
    $a=Assert-Owned $Source; $b=Assert-Owned $Destination
    Move-Item -LiteralPath $a -Destination $b
}
function Checked-Download([string]$Url,[string]$Destination,[string]$ChecksumUrl,[string]$ExpectedSha256) {
    if($ExpectedSha256) { $expected=$ExpectedSha256.ToLower() } else {
        $checksum=(Invoke-WebRequest -UseBasicParsing -Uri $ChecksumUrl).Content
        if($checksum -is [byte[]]) { $checksum=[Text.Encoding]::UTF8.GetString($checksum) }
        $expected=($checksum.Trim() -split '\s+')[0].ToLower()
    }
    if($expected -notmatch '^[a-f0-9]{64}$') { throw 'Invalid download checksum' }
    $name=Split-Path $Destination -Leaf
    Report-Progress 'verifying' 0 0 $name
    if((Test-Path -LiteralPath $Destination) -and (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash.ToLower() -eq $expected) {
        $length=(Get-Item -LiteralPath $Destination).Length
        Report-Progress 'cached' $length $length $name
        return
    }
    $partial=Assert-Owned ($Destination+'.part')
    # Streaming reads expose actual bytes without buffering large archives in RAM.
    # WebRequest uses Windows proxy configuration and normal TLS verification.
    $request=[Net.HttpWebRequest]::Create($Url)
    $request.Timeout=30000;$request.ReadWriteTimeout=90000
    $response=$null;$inputStream=$null;$outputStream=$null
    try {
        $response=$request.GetResponse();$total=[Math]::Max(0,$response.ContentLength)
        $inputStream=$response.GetResponseStream();$outputStream=[IO.File]::Create($partial)
        $buffer=New-Object byte[] 131072;$received=0L;$last=[DateTime]::MinValue
        Report-Progress 'downloading' 0 $total $name
        while(($count=$inputStream.Read($buffer,0,$buffer.Length)) -gt 0) {
            $outputStream.Write($buffer,0,$count);$received+=$count
            if(([DateTime]::UtcNow-$last).TotalMilliseconds -ge 200) {
                Report-Progress 'downloading' $received $total $name;$last=[DateTime]::UtcNow
            }
        }
        $outputStream.Flush()
        if($total -gt 0 -and $received -ne $total) { throw 'Incomplete artifact download' }
        Report-Progress 'verifying' $received $total $name
    } finally {
        if($outputStream) {$outputStream.Dispose()};if($inputStream) {$inputStream.Dispose()};if($response) {$response.Dispose()}
    }
    if((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash.ToLower() -ne $expected) { throw 'Download checksum mismatch' }
    Move-Item -LiteralPath $partial -Destination $Destination -Force
}
New-Item -ItemType Directory -Path $runtimePath -Force | Out-Null
if([IO.DriveInfo]::new([IO.Path]::GetPathRoot($runtimePath)).AvailableFreeSpace -lt 25GB) { throw 'Runtime installation or repair requires at least 25 GB free space' }
$installMarker=Assert-Owned (Join-Path $runtimePath '.runtime-installing')
Set-Location -LiteralPath $runtimePath
Set-Content -LiteralPath $installMarker -Value 'Dependency installation incomplete; retry on launch.' -Encoding ascii
$specPath=Join-Path $runtimePath 'scripts/runtime-spec.json'
$spec=Get-Content -Raw -LiteralPath $specPath | ConvertFrom-Json
if($spec.schema_version -ne 1) { throw 'Unsupported runtime specification' }
$downloads=Assert-Owned (Join-Path $runtimePath '.downloads')
$backup=Assert-Owned (Join-Path $runtimePath ('.runtime-backups/'+[DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N')))
New-Item -ItemType Directory -Path $downloads -Force | Out-Null
function Preserve-Previous([string]$Destination,[string]$Name) {
    if(Test-Path -LiteralPath $Destination) {
        New-Item -ItemType Directory -Path $backup -Force | Out-Null
        Move-Owned $Destination (Join-Path $backup $Name)
    }
}
function Install-Archive($Artifact,[string]$Name,[string]$Folder,[string]$ArchiveFolder) {
    $script:stage=$Name
    Report-Progress 'preparing'
    Write-Host "Installing verified $Name..."
    $zip=Assert-Owned (Join-Path $downloads ($Name+'.zip'))
    Checked-Download $Artifact.url $zip '' $Artifact.sha256
    Report-Progress 'extracting'
    $unpack=Assert-Owned (Join-Path $downloads ($Name+'-'+[guid]::NewGuid().ToString('N')))
    Expand-Archive -LiteralPath $zip -DestinationPath $unpack
    $source=if($ArchiveFolder) { Join-Path $unpack $ArchiveFolder } else { $unpack }
    $destination=Assert-Owned (Join-Path $runtimePath $Folder)
    Preserve-Previous $destination $Name
    New-Item -ItemType Directory -Path (Split-Path $destination -Parent) -Force | Out-Null
    Move-Owned $source $destination
    $script:completed++
    Report-Progress 'stage-done'
    return $destination
}
# Use our verified tools even when different versions happen to be on PATH.
$uvFolder=Install-Archive $spec.uv 'uv' 'tools/uv' ''
$uvExe=Join-Path $uvFolder 'uv.exe'
if((Get-FileHash -LiteralPath $uvExe -Algorithm SHA256).Hash.ToLower() -ne $spec.uv.executable_sha256) { throw 'uv executable checksum mismatch' }
$env:UV_PYTHON_INSTALL_DIR=Join-Path $runtimePath 'tools/python'
$env:UV_PYTHON_PREFERENCE='only-managed'
$env:UV_PYTHON_DOWNLOADS='automatic'
$env:UV_NO_PROGRESS='1'
$env:UV_LINK_MODE='copy'
$env:PYTHONUTF8='1'
Remove-Item Env:PYTHONHOME -ErrorAction SilentlyContinue
Remove-Item Env:PYTHONPATH -ErrorAction SilentlyContinue
# The two archives are pinned independently. Assemble only the CLI and DLLs
# in a fresh directory. Never resolve the executable from a model directory.
$stageId=[guid]::NewGuid().ToString('N')
$native=Install-Archive $spec.flash 'flash' ('.downloads/'+$stageId+'-bin') ''
$cuda=Install-Archive $spec.cudart 'cudart' ('.downloads/'+$stageId+'-cuda') ''
$script:stage='engine';Report-Progress 'verifying'
$staged=Assert-Owned (Join-Path $downloads ($stageId+'-engine'))
New-Item -ItemType Directory -Path $staged | Out-Null
foreach($folder in @($native,$cuda)) {
    foreach($lib in Get-ChildItem -LiteralPath $folder -Recurse -File) {
        if($lib.Name -ne 'audiocpp_cli.exe' -and $lib.Extension -ne '.dll') { continue }
        $src=Assert-Owned $lib.FullName
        $dst=Assert-Owned (Join-Path $staged $lib.Name)
        if(Test-Path -LiteralPath $dst) {
            if((Get-FileHash -LiteralPath $src).Hash -ne (Get-FileHash -LiteralPath $dst).Hash) { throw 'Ambiguous engine component' }
        } else { Move-Owned $src $dst }
    }
}
foreach($file in $spec.engine.required) {
    if(-not (Test-Path -LiteralPath (Join-Path $staged $file) -PathType Leaf)) { throw "Missing engine component: $file" }
}
if((Get-FileHash -LiteralPath (Join-Path $staged 'audiocpp_cli.exe')).Hash -ne $spec.engine.cli_sha256) { throw 'Engine executable checksum mismatch' }
$engine=Assert-Owned (Join-Path $runtimePath $spec.engine.folder)
Preserve-Previous $engine 'engine'
Move-Owned $staged $engine
$script:completed++;$script:stage='python';Report-Progress 'installing'
$lock=Assert-Owned (Join-Path $runtimePath 'scripts/runtime-backend.lock')
if((Get-FileHash -LiteralPath $lock).Hash -ne $spec.lock_sha256.'runtime-backend.lock') { throw 'Runtime dependency lock changed' }
Preserve-Previous (Join-Path $runtimePath '.venv-solo') 'solo-environment'
& $uvExe --no-config venv .venv-solo --python $spec.python
if($LASTEXITCODE) { throw 'Python installation failed' }
$script:completed++;$script:stage='backend-dependencies';Report-Progress 'installing'
$basePython=Join-Path $runtimePath $spec.environments.base.executable
& $uvExe --no-config pip install --python $basePython --require-hashes --only-binary ':all:' -r $lock
if($LASTEXITCODE) { throw 'Backend dependencies failed' }
$script:completed++
$null=Install-Archive $spec.ffmpeg 'ffmpeg' 'tools/ffmpeg' ('ffmpeg-'+$spec.ffmpeg.version+'-essentials_build')
Write-Output 'Checking Flash, dependency integrity, imports, FFmpeg and the NVIDIA driver...'
$script:stage='health';Report-Progress 'checking'
& $basePython scripts/runtime_health.py --root $runtimePath --spec $specPath --complete-install
if($LASTEXITCODE) { throw 'Runtime health validation failed; repair is required' }
Remove-Item -LiteralPath $installMarker
$script:completed=8;Report-Progress 'done'
Write-Output 'Runtime ready. Model weights will be configured in the first-run wizard.'
