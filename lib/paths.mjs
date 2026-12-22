import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const PLUGIN_ROOT = resolve(__dirname, '..');

export function getPluginRoot() {
  const override = String(process.env.THINK_VOCAB_PLUGIN_ROOT || '').trim();
  if (override) return resolve(override);
  return PLUGIN_ROOT;
}

export function getDataDir() {
  const override = String(process.env.THINK_VOCAB_DATA_DIR || '').trim();
  if (override) return resolve(override);
  return join(homedir(), '.gemini', 'config', 'plugin-data', 'think-vocab');
}

export function getAppDataDir() {
  const envDir = String(process.env.ANTIGRAVITY_APP_DATA_DIR || '').trim();
  if (envDir) return resolve(envDir);
  return join(homedir(), '.gemini', 'antigravity');
}

export function getBrainDir() {
  const override = String(process.env.THINK_VOCAB_BRAIN_DIR || '').trim();
  if (override) return resolve(override);
  return join(getAppDataDir(), 'brain');
}

export function ensureDir(dirPath) {
  mkdirSync(dirPath, { recursive: true });
  return dirPath;
}

export function getStorePaths() {
  const dataDir = ensureDir(getDataDir());
  return {
    dataDir,
    settingsPath: join(dataDir, 'settings.json'),
    vocabPath: join(dataDir, 'vocab.json'),
    cachePath: join(dataDir, 'translation-cache.json'),
    furiganaCachePath: join(dataDir, 'furigana-cache.json'),
    jaGlossCachePath: join(dataDir, 'ja-gloss-cache.json'),
    hookStatePath: join(dataDir, 'hook-state.json'),
    updateStatePath: join(dataDir, 'update-state.json'),
  };
}
