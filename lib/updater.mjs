import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { getPluginRoot } from './paths.mjs';
import { detectSystemProxyUrl, smartFetch } from './proxy-fetch.mjs';
import { getSettings, getUpdateState, saveUpdateState, updateSettings } from './store.mjs';

const DEFAULT_REPO_SLUG = 's863608933-dotcom/antigravity-think-vocab';
const CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_ZIP_FILES = 600;
const MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB

let updateInProgress = false;

// ---------------------------------------------------------------------------
// SemVer & Manifest Helpers
// ---------------------------------------------------------------------------

export function parseSemver(raw) {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || '',
    normalized: `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}${m[4] ? `-${m[4]}` : ''}`,
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.prerelease && !pb.prerelease) return 0;
  if (!pa.prerelease && pb.prerelease) return 1; // stable > prerelease
  if (pa.prerelease && !pb.prerelease) return -1;
  return pa.prerelease.localeCompare(pb.prerelease);
}

export function getInstalledVersion(pluginRoot = getPluginRoot()) {
  try {
    const manifestPath = join(pluginRoot, 'plugin.json');
    if (!existsSync(manifestPath)) return '0.0.0';
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const parsed = parseSemver(raw?.version);
    return parsed ? parsed.normalized : String(raw?.version || '0.0.0').trim();
  } catch {
    return '0.0.0';
  }
}

export function detectRepoSlug(pluginRoot = getPluginRoot()) {
  const envSlug = String(process.env.THINK_VOCAB_UPDATE_REPO || '').trim();
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(envSlug)) return envSlug;
  try {
    const manifestPath = join(pluginRoot, 'plugin.json');
    if (existsSync(manifestPath)) {
      const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
      const candidates = [
        typeof raw?.repository === 'string' ? raw.repository : raw?.repository?.url,
        raw?.homepage,
      ];
      for (const cand of candidates) {
        const m = /github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?(?:\/|$)/i.exec(
          String(cand || '')
        );
        if (m) return m[1];
      }
    }
  } catch {
    // fall back to default
  }
  return DEFAULT_REPO_SLUG;
}

function isGitAvailable() {
  try {
    execFileSync('git', ['--version'], {
      encoding: 'utf8',
      timeout: 2000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return true;
  } catch {
    return false;
  }
}

export function detectInstallMode(pluginRoot = getPluginRoot()) {
  if (existsSync(join(pluginRoot, '.git')) && isGitAvailable()) {
    return 'git';
  }
  return 'zip';
}

// ---------------------------------------------------------------------------
// Zero-Dependency Pure Node.js ZIP Extractor (CRC-32 + Zip-Slip Protected)
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function sanitizeZipEntryPath(rawName, resolvedTargetDir) {
  const name = String(rawName || '');
  if (!name || name.includes('\0')) {
    throw new Error(`Unsafe ZIP entry name: ${name}`);
  }
  const normalized = name.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Absolute path forbidden in ZIP: ${name}`);
  }
  const segments = normalized.split('/').filter(Boolean);
  if (segments.some((s) => s === '.' || s === '..')) {
    throw new Error(`Path traversal forbidden in ZIP: ${name}`);
  }
  if (segments.length === 0) return { isDir: true, destPath: resolvedTargetDir, relPath: '' };

  const relPath = segments.join(sep);
  const destPath = resolve(resolvedTargetDir, relPath);
  const prefix = resolvedTargetDir.endsWith(sep) ? resolvedTargetDir : resolvedTargetDir + sep;
  if (destPath !== resolvedTargetDir && !destPath.startsWith(prefix)) {
    throw new Error(`ZIP entry escapes target directory: ${name}`);
  }
  return { isDir: normalized.endsWith('/'), destPath, relPath };
}

export function extractZipBuffer(buffer, targetDir) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('Invalid ZIP buffer (too small)');
  }
  const resolvedTargetDir = resolve(targetDir);
  mkdirSync(resolvedTargetDir, { recursive: true });

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      const commentLen = buffer.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buffer.length) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP archive: EOCD header not found');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0 || totalEntries > MAX_ZIP_FILES) {
    throw new Error(`Unexpected ZIP entry count: ${totalEntries}`);
  }
  if (cdOffset + cdSize > buffer.length) {
    throw new Error('Corrupted ZIP central directory bounds');
  }

  let cursor = cdOffset;
  let fileCount = 0;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Corrupted ZIP central directory header at entry #${idx}`);
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    if (flags & 0x0001) {
      throw new Error('Encrypted ZIP archives are not supported');
    }
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compSize = buffer.readUInt32LE(cursor + 20);
    const uncompSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const externalAttr = buffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd + extraLen + commentLen > buffer.length) {
      throw new Error('Truncated ZIP central directory entry');
    }
    const rawName = buffer.subarray(cursor + 46, nameEnd).toString('utf8');
    cursor = nameEnd + extraLen + commentLen;

    // Reject Unix symlinks (0o120000)
    const unixMode = (externalAttr >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new Error(`Symlink entry forbidden in ZIP: ${rawName}`);
    }

    const { isDir, destPath } = sanitizeZipEntryPath(rawName, resolvedTargetDir);
    if (isDir) {
      mkdirSync(destPath, { recursive: true });
      continue;
    }

    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP uncompressed size exceeds safety limit');
    }

    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Corrupted ZIP local header for ${rawName}`);
    }
    const lfNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lfExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfNameLen + lfExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buffer.length) {
      throw new Error(`Truncated ZIP file payload for ${rawName}`);
    }

    const compSlice = buffer.subarray(dataStart, dataEnd);
    let content;
    if (method === 0) {
      content = compSlice;
    } else if (method === 8) {
      content = inflateRawSync(compSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${rawName}`);
    }

    if (content.length !== uncompSize) {
      throw new Error(`Uncompressed size mismatch for ${rawName}`);
    }
    if (computeCrc32(content) !== expectedCrc) {
      throw new Error(`CRC-32 mismatch for ${rawName}`);
    }

    mkdirSync(dirname(destPath), { recursive: true });
    writeFileSync(destPath, content);
    fileCount += 1;
  }

  // Detect whether archive has plugin.json directly at root or inside a single top-level wrapper folder
  let contentRoot = resolvedTargetDir;
  if (!existsSync(join(contentRoot, 'plugin.json'))) {
    const entries = readdirSync(resolvedTargetDir, { withFileTypes: true }).filter(
      (e) => e.isDirectory() && e.name !== '__MACOSX'
    );
    if (entries.length === 1 && existsSync(join(resolvedTargetDir, entries[0].name, 'plugin.json'))) {
      contentRoot = join(resolvedTargetDir, entries[0].name);
    }
  }

  return { contentRoot, fileCount };
}

// ---------------------------------------------------------------------------
// Remote Release Checking
// ---------------------------------------------------------------------------

function buildStatusPayload(state, settings, { fromCache = false, pluginRoot = getPluginRoot() } = {}) {
  const currentVersion = getInstalledVersion(pluginRoot);
  const latestVersion = state.latestVersion || '';
  const hasUpdate = Boolean(latestVersion && compareSemver(latestVersion, currentVersion) > 0);
  const skipped = String(settings.skippedUpdateVersion || '').trim();
  const isSkipped = Boolean(
    hasUpdate && skipped && compareSemver(latestVersion, skipped) <= 0
  );

  return {
    currentVersion,
    latestVersion,
    tagName: state.tagName || (latestVersion ? `v${latestVersion}` : ''),
    releaseName: state.releaseName || '',
    releaseNotes: state.releaseNotes || '',
    releaseUrl: state.releaseUrl || '',
    publishedAt: state.publishedAt || '',
    assetName: state.assetName || '',
    assetUrl: state.assetUrl || '',
    assetSize: Number(state.assetSize) || 0,
    assetSha256: state.assetSha256 || '',
    source: state.source || '',
    installMode: detectInstallMode(pluginRoot),
    hasUpdate,
    isSkipped,
    shouldPrompt: hasUpdate && !isSkipped,
    autoCheckUpdates: Boolean(settings.autoCheckUpdates),
    skippedUpdateVersion: skipped,
    lastCheckedAt: Number(state.lastCheckedAt) || 0,
    lastUpdatedAt: Number(state.lastUpdatedAt) || 0,
    lastUpdateMethod: state.lastUpdateMethod || '',
    lastError: state.lastError || '',
    fromCache,
    updating: updateInProgress,
  };
}

export function getCachedUpdateStatus({ settings = getSettings(), pluginRoot = getPluginRoot() } = {}) {
  return buildStatusPayload(getUpdateState(), settings, { fromCache: true, pluginRoot });
}

async function fetchLatestReleaseInfo(slug, currentVersion, settings) {
  const apiBase = String(process.env.THINK_VOCAB_UPDATE_API_BASE || 'https://api.github.com').replace(/\/+$/, '');
  const rawBase = String(process.env.THINK_VOCAB_UPDATE_RAW_BASE || 'https://raw.githubusercontent.com').replace(/\/+$/, '');
  const webBase = String(process.env.THINK_VOCAB_UPDATE_WEB_BASE || 'https://github.com').replace(/\/+$/, '');

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `ThinkVocab/${currentVersion}`,
  };

  let apiErr = null;
  try {
    const res = await smartFetch(
      `${apiBase}/repos/${slug}/releases/latest`,
      { method: 'GET', headers },
      { timeoutMs: 8000, proxy: settings.proxy, maxRedirects: 4 }
    );
    if (res.ok) {
      const data = res.json();
      const parsedVer = parseSemver(data?.tag_name || data?.name);
      if (parsedVer) {
        const assets = Array.isArray(data.assets) ? data.assets : [];
        const zipAsset =
          assets.find((a) => /think-vocab.*\.zip$/i.test(String(a?.name || ''))) ||
          assets.find((a) => /\.zip$/i.test(String(a?.name || ''))) ||
          null;
        const digestMatch = /^sha256:([0-9a-f]{64})$/i.exec(String(zipAsset?.digest || '').trim());
        return {
          latestVersion: parsedVer.normalized,
          tagName: String(data.tag_name || `v${parsedVer.normalized}`),
          releaseName: String(data.name || data.tag_name || `v${parsedVer.normalized}`),
          releaseNotes: String(data.body || '').trim(),
          releaseUrl: String(data.html_url || `${webBase}/${slug}/releases/latest`),
          publishedAt: String(data.published_at || ''),
          assetName: String(zipAsset?.name || `think-vocab-v${parsedVer.normalized}.zip`),
          assetUrl: String(zipAsset?.browser_download_url || data.zipball_url || ''),
          assetSize: Number(zipAsset?.size) || 0,
          assetSha256: digestMatch ? digestMatch[1].toLowerCase() : '',
          source: 'github-releases',
        };
      }
    } else {
      apiErr = new Error(`GitHub API HTTP ${res.status}`);
    }
  } catch (err) {
    apiErr = err;
  }

  // Fallback to raw plugin.json (no GitHub API rate limits)
  try {
    const rawRes = await smartFetch(
      `${rawBase}/${slug}/main/plugin.json`,
      { method: 'GET', headers: { 'User-Agent': `ThinkVocab/${currentVersion}` } },
      { timeoutMs: 7000, proxy: settings.proxy, maxRedirects: 4 }
    );
    if (rawRes.ok) {
      const manifest = rawRes.json();
      const parsedVer = parseSemver(manifest?.version);
      if (parsedVer) {
        const tag = `v${parsedVer.normalized}`;
        return {
          latestVersion: parsedVer.normalized,
          tagName: tag,
          releaseName: `${tag} — 思译伴读 · ThinkVocab`,
          releaseNotes: '',
          releaseUrl: `${webBase}/${slug}/releases/latest`,
          publishedAt: '',
          assetName: `think-vocab-${tag}.zip`,
          assetUrl: `${webBase}/${slug}/releases/latest/download/think-vocab-${tag}.zip`,
          assetSize: 0,
          assetSha256: '',
          source: 'github-raw-fallback',
        };
      }
    }
    throw new Error(`Fallback plugin.json HTTP ${rawRes.status}`);
  } catch (fallbackErr) {
    throw apiErr || fallbackErr;
  }
}

export async function checkForUpdates({ force = false, settings = getSettings(), pluginRoot = getPluginRoot() } = {}) {
  const cached = getUpdateState();
  const now = Date.now();
  if (!force && cached.lastCheckedAt && now - cached.lastCheckedAt < CHECK_COOLDOWN_MS && cached.latestVersion) {
    return buildStatusPayload(cached, settings, { fromCache: true, pluginRoot });
  }

  const currentVersion = getInstalledVersion(pluginRoot);
  const slug = detectRepoSlug(pluginRoot);

  try {
    const info = await fetchLatestReleaseInfo(slug, currentVersion, settings);
    const saved = saveUpdateState({
      ...info,
      lastCheckedAt: now,
      lastError: '',
    });
    return buildStatusPayload(saved, settings, { fromCache: false, pluginRoot });
  } catch (err) {
    const saved = saveUpdateState({
      lastCheckedAt: now,
      lastError: err?.message || '检查更新失败',
    });
    return buildStatusPayload(saved, settings, { fromCache: false, pluginRoot });
  }
}

// ---------------------------------------------------------------------------
// Dual-Channel Update Application (Clean Git Fast-Path + ZIP Fallback + Rollback)
// ---------------------------------------------------------------------------

function hashFileSafe(filePath) {
  try {
    if (!existsSync(filePath)) return '';
    return createHash('sha256').update(readFileSync(filePath)).digest('hex');
  } catch {
    return '';
  }
}

function snapshotManifestHashes(pluginRoot) {
  return {
    hooks: hashFileSafe(join(pluginRoot, 'hooks.json')),
    sidecar: hashFileSafe(join(pluginRoot, 'sidecars', 'panel', 'sidecar.json')),
  };
}

function validateStagedPluginDir(contentRoot) {
  const requiredJson = ['plugin.json', 'hooks.json', join('sidecars', 'panel', 'sidecar.json')];
  for (const rel of requiredJson) {
    const full = join(contentRoot, rel);
    if (!existsSync(full)) {
      throw new Error(`更新包缺少关键清单文件：${rel}`);
    }
    try {
      JSON.parse(readFileSync(full, 'utf8'));
    } catch {
      throw new Error(`更新包清单 JSON 格式无效：${rel}`);
    }
  }

  const requiredFiles = [
    join('sidecars', 'panel', 'main.mjs'),
    join('sidecars', 'panel', 'api-router.mjs'),
    join('sidecars', 'panel', 'app.js'),
    join('sidecars', 'panel', 'index.html'),
    join('lib', 'store.mjs'),
  ];
  for (const rel of requiredFiles) {
    if (!existsSync(join(contentRoot, rel))) {
      throw new Error(`更新包缺少核心文件：${rel}`);
    }
  }

  const stagedVer = getInstalledVersion(contentRoot);
  if (!parseSemver(stagedVer)) {
    throw new Error(`更新包 plugin.json 版本号无效：${stagedVer}`);
  }
  return stagedVer;
}

function copyTreeFiltered(srcDir, dstDir, { skipGit = true } = {}) {
  mkdirSync(dstDir, { recursive: true });
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    if (skipGit && entry.name === '.git') continue;
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeFiltered(srcPath, dstPath, { skipGit });
    } else if (entry.isFile()) {
      mkdirSync(dirname(dstPath), { recursive: true });
      copyFileSync(srcPath, dstPath);
    }
  }
}

function buildGitProxyEnv(settings) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const mode = settings?.proxy?.mode || 'auto';
  let proxyUrl = '';
  if (mode === 'custom' && settings?.proxy?.url) {
    proxyUrl = String(settings.proxy.url).trim();
  } else if (mode === 'auto') {
    proxyUrl = detectSystemProxyUrl();
  }
  if (proxyUrl) {
    env.HTTPS_PROXY = proxyUrl;
    env.HTTP_PROXY = proxyUrl;
  }
  return env;
}

function tryCleanGitUpdate(pluginRoot, targetVersion, settings) {
  if (!existsSync(join(pluginRoot, '.git')) || !isGitAvailable()) {
    return { applied: false, reason: 'not-git' };
  }
  const env = buildGitProxyEnv(settings);
  const runGit = (args, timeout = 18000) =>
    execFileSync('git', ['-C', pluginRoot, ...args], {
      encoding: 'utf8',
      timeout,
      windowsHide: true,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

  try {
    const porcelain = runGit(['status', '--porcelain'], 4000);
    if (porcelain.length > 0) {
      return { applied: false, reason: 'dirty-working-tree' };
    }
    runGit(['fetch', '--tags', 'origin'], 18000);
    runGit(['pull', '--ff-only', 'origin', 'main'], 18000);
    const afterVer = getInstalledVersion(pluginRoot);
    if (targetVersion && compareSemver(afterVer, targetVersion) < 0) {
      return { applied: false, reason: 'git-behind-target' };
    }
    return { applied: true, newVersion: afterVer };
  } catch (err) {
    return { applied: false, reason: err?.message || 'git-pull-failed' };
  }
}

export async function applyPluginUpdate({
  settings = getSettings(),
  pluginRoot = getPluginRoot(),
  preferZip = false,
} = {}) {
  if (updateInProgress) {
    throw new Error('更新正在进行中，请稍候');
  }
  updateInProgress = true;

  let stageDir = '';
  let backupDir = '';
  try {
    const previousVersion = getInstalledVersion(pluginRoot);
    const beforeManifest = snapshotManifestHashes(pluginRoot);

    const status = await checkForUpdates({ force: true, settings, pluginRoot });
    if (status.lastError && !status.latestVersion) {
      throw new Error(`无法获取远端版本信息：${status.lastError}`);
    }

    const targetVersion = status.latestVersion;
    const downloadUrl = status.assetUrl;
    const expectedSha256 = status.assetSha256;

    let method = '';
    let newVersion = '';

    // Channel 1: Clean Git fast-path
    if (!preferZip && process.env.THINK_VOCAB_FORCE_ZIP_UPDATE !== '1') {
      const gitRes = tryCleanGitUpdate(pluginRoot, targetVersion, settings);
      if (gitRes.applied) {
        method = 'git';
        newVersion = gitRes.newVersion;
      }
    }

    // Channel 2: Universal Release ZIP download + verify + atomic-safe apply with rollback
    if (!method) {
      if (!downloadUrl) {
        throw new Error('未找到可用的 Release ZIP 下载地址');
      }
      const res = await smartFetch(
        downloadUrl,
        { method: 'GET', headers: { 'User-Agent': `ThinkVocab/${previousVersion}` } },
        { timeoutMs: 30000, proxy: settings.proxy, maxRedirects: 5 }
      );
      if (!res.ok || !res.buffer || res.buffer.length < 100) {
        throw new Error(`下载更新包失败（HTTP ${res.status}）`);
      }

      if (expectedSha256) {
        const actualSha = createHash('sha256').update(res.buffer).digest('hex').toLowerCase();
        if (actualSha !== expectedSha256.toLowerCase()) {
          throw new Error('更新包 SHA-256 校验不匹配，已中止安装');
        }
      }

      stageDir = mkdtempSync(join(tmpdir(), 'think-vocab-stage-'));
      const { contentRoot } = extractZipBuffer(res.buffer, stageDir);
      const stagedVersion = validateStagedPluginDir(contentRoot);

      backupDir = mkdtempSync(join(tmpdir(), 'think-vocab-backup-'));
      copyTreeFiltered(pluginRoot, backupDir, { skipGit: true });

      try {
        copyTreeFiltered(contentRoot, pluginRoot, { skipGit: true });
      } catch (applyErr) {
        // Automatic rollback on write failure
        try {
          copyTreeFiltered(backupDir, pluginRoot, { skipGit: true });
        } catch {
          // ignore secondary rollback errors
        }
        throw new Error(`写入更新文件失败（已自动回滚）：${applyErr.message}`);
      }

      method = 'zip';
      newVersion = getInstalledVersion(pluginRoot) || stagedVersion;
    }

    const afterManifest = snapshotManifestHashes(pluginRoot);
    const manifestChanged =
      beforeManifest.hooks !== afterManifest.hooks ||
      beforeManifest.sidecar !== afterManifest.sidecar;

    // Clear skipped version if user explicitly upgraded to or past it
    if (
      settings.skippedUpdateVersion &&
      newVersion &&
      compareSemver(newVersion, settings.skippedUpdateVersion) >= 0
    ) {
      updateSettings({ skippedUpdateVersion: '' });
    }

    saveUpdateState({
      latestVersion: newVersion || targetVersion,
      lastCheckedAt: Date.now(),
      lastUpdatedAt: Date.now(),
      lastUpdateMethod: method,
      lastError: '',
    });

    return {
      ok: true,
      method,
      previousVersion,
      newVersion,
      manifestChanged,
      restarting: true,
    };
  } finally {
    updateInProgress = false;
    for (const dir of [stageDir, backupDir]) {
      if (dir) {
        try {
          rmSync(dir, { recursive: true, force: true });
        } catch {
          // ignore cleanup error
        }
      }
    }
  }
}

export function isUpdateInProgress() {
  return updateInProgress;
}

export function listTrackedRelativeFiles(rootDir) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(relative(rootDir, full).replace(/\\/g, '/'));
    }
  };
  walk(rootDir);
  return out.sort();
}
