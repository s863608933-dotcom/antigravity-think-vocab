<#
.SYNOPSIS
  Install or update ThinkVocab (思译伴读) plugin for Google Antigravity on Windows.
.EXAMPLE
  irm https://raw.githubusercontent.com/s863608933-dotcom/antigravity-think-vocab/main/install.ps1 | iex
#>
$ErrorActionPreference = 'Stop'

$RepoUrl = 'https://github.com/s863608933-dotcom/antigravity-think-vocab.git'
$ZipUrl  = 'https://github.com/s863608933-dotcom/antigravity-think-vocab/releases/latest/download/think-vocab-v1.0.0.zip'
$PluginsRoot = Join-Path $env:USERPROFILE '.gemini\config\plugins'
$TargetDir   = Join-Path $PluginsRoot 'think-vocab'

Write-Host ''
Write-Host '=== 思译伴读 · ThinkVocab (Antigravity Plugin Installer) ===' -ForegroundColor Cyan

# Check Node.js
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Warning '未检测到 Node.js，请先安装 Node.js v20+ (https://nodejs.org) 以运行思译伴读面板与 Hook。'
} else {
  $nodeVer = (& node --version).Trim()
  Write-Host "Node.js: $nodeVer" -ForegroundColor DarkGray
}

New-Item -ItemType Directory -Force -Path $PluginsRoot | Out-Null
$gitCmd = Get-Command git -ErrorAction SilentlyContinue

if (Test-Path (Join-Path $TargetDir '.git')) {
  if ($gitCmd) {
    Write-Host "检测到已安装版本，正在通过 git pull 更新: $TargetDir" -ForegroundColor Yellow
    & git -C $TargetDir pull --ff-only
  } else {
    Write-Warning "目录已存在但未找到 git，跳过覆盖: $TargetDir"
  }
} elseif ($gitCmd -and -not (Test-Path $TargetDir)) {
  Write-Host "正在克隆仓库到: $TargetDir" -ForegroundColor Green
  & git clone --depth 1 $RepoUrl $TargetDir
} else {
  Write-Host "正在下载 Release 压缩包安装到: $TargetDir" -ForegroundColor Green
  $tmpZip = Join-Path $env:TEMP ("think-vocab-" + [Guid]::NewGuid().ToString('N') + '.zip')
  $tmpExt = Join-Path $env:TEMP ("think-vocab-ext-" + [Guid]::NewGuid().ToString('N'))
  try {
    Invoke-WebRequest -Uri $ZipUrl -OutFile $tmpZip -UseBasicParsing
    Expand-Archive -Path $tmpZip -DestinationPath $tmpExt -Force
    $srcRoot = $tmpExt
    if (-not (Test-Path (Join-Path $srcRoot 'plugin.json'))) {
      $nested = Get-ChildItem -Path $tmpExt -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'plugin.json') } | Select-Object -First 1
      if ($nested) { $srcRoot = $nested.FullName }
    }
    New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
    Copy-Item -Path (Join-Path $srcRoot '*') -Destination $TargetDir -Recurse -Force
  } finally {
    if (Test-Path $tmpZip) { Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue }
    if (Test-Path $tmpExt) { Remove-Item $tmpExt -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

if (Test-Path (Join-Path $TargetDir 'plugin.json')) {
  Write-Host ''
  Write-Host '安装成功！插件路径:' -ForegroundColor Green
  Write-Host "  $TargetDir"
  Write-Host ''
  Write-Host '下一步：' -ForegroundColor Cyan
  Write-Host '  1. 刷新或重启一次 Antigravity 桌面客户端。'
  Write-Host '  2. 在聊天右侧辅助面板点击「+」，选择「思译伴读」即可开始使用！'
  Write-Host ''
} else {
  throw "安装校验失败：未在 $TargetDir 找到 plugin.json"
}
