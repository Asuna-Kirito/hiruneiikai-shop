# 每天把 R2 上的备份拉一份到自己电脑。Windows 自带的 PowerShell 就能跑，不用装东西。
#   第一次：右键「使用 PowerShell 运行」，照着问的填；填完问要不要每天自动拉
#   拉下来的还是加密的。要打开：node tools/open-backup.js <文件夹> <恢复码>，或者直接在新服务器的经营后台里恢复
param([switch]$Auto)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$home1 = Join-Path $env:APPDATA 'shop-backup'; $conf = Join-Path $home1 'config.json'
if (-not (Test-Path $home1)) { New-Item -ItemType Directory -Path $home1 | Out-Null }

if (-not (Test-Path $conf)) {
  if ($Auto) { exit 1 }
  Write-Host '第一次用，填一下（和经营后台「备份」里填的一样）'
  $c = @{ endpoint = (Read-Host 'R2 地址，例如 https://xxxx.r2.cloudflarestorage.com').TrimEnd('/'); bucket = Read-Host '存储桶'; id = Read-Host '访问密钥 ID' }
  $c.secret = ConvertFrom-SecureString (Read-Host '密钥（输入时看不见）' -AsSecureString)   # 用这台电脑的账号加密，别的电脑、别的账号解不开
  $to = Read-Host '存到哪个文件夹（直接回车 = 文档\网站备份）'; if (-not $to) { $to = Join-Path ([Environment]::GetFolderPath('MyDocuments')) '网站备份' }
  $c.folder = $to; $c.keep = 30
  $c | ConvertTo-Json | Out-File $conf -Encoding utf8
}
$c = Get-Content $conf -Raw -Encoding UTF8 | ConvertFrom-Json
$p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR((ConvertTo-SecureString $c.secret)); $secret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p); [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p)

function Get-Hex([byte[]]$b) { -join ($b | ForEach-Object { $_.ToString('x2') }) }
function Get-Mac([byte[]]$key, [string]$text) { $h = New-Object Security.Cryptography.HMACSHA256; $h.Key = $key; , $h.ComputeHash([Text.Encoding]::UTF8.GetBytes($text)) }
function Get-Sha([string]$text) { Get-Hex ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($text))) }
# S3 签名 V4，只读：列表和下载
function Invoke-R2([string]$Key, [hashtable]$Query, [string]$OutFile) {
  $u = [Uri]$c.endpoint; $now = [DateTime]::UtcNow; $t = $now.ToString('yyyyMMddTHHmmssZ'); $d = $now.ToString('yyyyMMdd'); $none = Get-Sha ''
  $path = '/' + $c.bucket + $(if ($Key) { '/' + (($Key -split '/' | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/') } else { '' })
  $qs = ''; if ($Query) { $qs = (($Query.Keys | Sort-Object | ForEach-Object { [Uri]::EscapeDataString($_) + '=' + [Uri]::EscapeDataString([string]$Query[$_]) }) -join '&') }
  $ask = "GET`n$path`n$qs`nhost:$($u.Authority)`nx-amz-content-sha256:$none`nx-amz-date:$t`n`nhost;x-amz-content-sha256;x-amz-date`n$none"
  $scope = "$d/auto/s3/aws4_request"; $k = Get-Mac ([Text.Encoding]::UTF8.GetBytes('AWS4' + $secret)) $d; foreach ($x in 'auto', 's3', 'aws4_request') { $k = Get-Mac $k $x }
  $sig = Get-Hex (Get-Mac $k "AWS4-HMAC-SHA256`n$t`n$scope`n$(Get-Sha $ask)")
  $h = @{ 'x-amz-date' = $t; 'x-amz-content-sha256' = $none; 'Authorization' = "AWS4-HMAC-SHA256 Credential=$($c.id)/$scope, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=$sig" }
  $url = $c.endpoint + $path + $(if ($qs) { '?' + $qs } else { '' })
  if ($OutFile) { Invoke-WebRequest -Uri $url -Headers $h -OutFile $OutFile -UseBasicParsing -TimeoutSec 3600 } else { $r = Invoke-WebRequest -Uri $url -Headers $h -UseBasicParsing -TimeoutSec 60; [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray()).TrimStart([char]0xFEFF) }   # 不看它说自己是什么类型，一律按文字读
}
function Get-Names([string]$prefix) {
  $token = ''; do {
    $q = @{ 'list-type' = '2'; 'prefix' = $prefix }; if ($token) { $q['continuation-token'] = $token }
    [xml]$x = Invoke-R2 '' $q ''; foreach ($o in @($x.ListBucketResult.Contents)) { if ($o) { [pscustomobject]@{ Key = [string]$o.Key; Size = [long]$o.Size } } }
    $token = if ($x.ListBucketResult.IsTruncated -eq 'true') { [string]$x.ListBucketResult.NextContinuationToken } else { '' }
  } while ($token)
}
$log = Join-Path $home1 'log.txt'; $ProgressPreference = 'SilentlyContinue'
try {
  foreach ($x in 'db', 'uploads', 'files') { $f = Join-Path $c.folder $x; if (-not (Test-Path $f)) { New-Item -ItemType Directory -Path $f -Force | Out-Null } }
  $n = 0; $last = @(Get-Names 'db/' | Sort-Object Key)[-1]; if (-not $last) { throw '桶里还没有备份' }
  foreach ($o in @($last) + @(Get-Names 'uploads/') + @(Get-Names 'files/')) {
    if ($o.Key -notmatch '^(db|uploads|files)/[A-Za-z0-9._-]+$') { continue }   # 不认得的名字不要
    $to = Join-Path $c.folder ($o.Key -replace '/', '\'); if ((Test-Path $to) -and (Get-Item $to).Length -eq $o.Size) { continue }
    Invoke-R2 $o.Key $null ($to + '.part'); if ((Get-Item ($to + '.part')).Length -ne $o.Size) { throw "没下完：$($o.Key)" }; Move-Item ($to + '.part') $to -Force; $n++
  }
  Get-ChildItem (Join-Path $c.folder 'db') -Filter *.bin | Sort-Object Name -Descending | Select-Object -Skip ([int]$c.keep) | Remove-Item -Force -Confirm:$false
  $say = "好了，新下载 $n 个，最新一份是 $($last.Key)"; Write-Host $say; "$(Get-Date -Format s) $say" | Out-File $log -Append -Encoding utf8
} catch { "$(Get-Date -Format s) 没成功：$($_.Exception.Message)" | Out-File $log -Append -Encoding utf8; Write-Host "没成功：$($_.Exception.Message)" -ForegroundColor Red; if (-not $Auto) { Write-Host "填错了的话，删掉 $conf 重新运行"; Read-Host '回车关闭' }; exit 1 }

if (-not $Auto) {
  if ((Read-Host '要每天自动拉吗？(y/n)') -eq 'y') {
    $me = Join-Path $home1 'pull-backup.ps1'; if ($PSCommandPath -ne $me) { Copy-Item $PSCommandPath $me -Force }
    $a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$me`" -Auto"
    Register-ScheduledTask -TaskName '网站备份拉取' -Action $a -Trigger (New-ScheduledTaskTrigger -Daily -At 12:30) -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries) -Force | Out-Null
    Write-Host '每天 12:30 自动拉；那时没开机，开机后补上'
  }
  Read-Host '回车关闭'
}
