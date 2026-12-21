import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getBrainDir } from './paths.mjs';
import { splitParagraphs } from './translator.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function resolveTranscriptPath(conversationId, explicitPath = '') {
  if (explicitPath && existsSync(explicitPath)) {
    // Prefer sibling transcript_full.jsonl so thinking text is never truncated
    const fullSibling = explicitPath.replace(/transcript\.jsonl$/i, 'transcript_full.jsonl');
    if (fullSibling !== explicitPath && existsSync(fullSibling)) {
      return fullSibling;
    }
    return explicitPath;
  }
  if (!conversationId) return '';
  const logsDir = join(getBrainDir(), conversationId, '.system_generated', 'logs');
  const fullPath = join(logsDir, 'transcript_full.jsonl');
  if (existsSync(fullPath)) return fullPath;
  const compactPath = join(logsDir, 'transcript.jsonl');
  if (existsSync(compactPath)) return compactPath;
  return '';
}

/**
 * Parse all PLANNER_RESPONSE steps with non-empty thinking from a transcript file.
 */
export function readThinkingBlocks(conversationId, { transcriptPath = '' } = {}) {
  const filePath = resolveTranscriptPath(conversationId, transcriptPath);
  if (!filePath || !existsSync(filePath)) {
    return { filePath: '', mtimeMs: 0, blocks: [] };
  }

  let mtimeMs = 0;
  try {
    mtimeMs = Math.floor(statSync(filePath).mtimeMs);
  } catch {
    mtimeMs = 0;
  }

  const raw = readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const blocks = [];

  for (const line of lines) {
    if (!line || !line.includes('"thinking"')) continue;
    try {
      const obj = JSON.parse(line);
      if (obj?.type !== 'PLANNER_RESPONSE') continue;
      const thinking = String(obj.thinking || '').trim();
      if (!thinking) continue;

      const paragraphs = splitParagraphs(thinking);
      const wordCount = (thinking.match(/[A-Za-z][A-Za-z'-]*/g) || []).length;
      const toolNames = Array.isArray(obj.tool_calls)
        ? obj.tool_calls.map((tc) => tc?.name || tc?.tool || '').filter(Boolean)
        : [];

      blocks.push({
        stepIndex: Number.isInteger(obj.step_index) ? obj.step_index : blocks.length,
        createdAt: String(obj.created_at || ''),
        model: String(obj.model || ''),
        status: String(obj.status || ''),
        thinking,
        paragraphs,
        wordCount,
        toolNames,
      });
    } catch {
      // ignore partial line currently being flushed
    }
  }

  return { filePath, mtimeMs, blocks };
}

function listConversationsFromDisk(limit = 30) {
  const brainDir = getBrainDir();
  if (!existsSync(brainDir)) return [];
  const entries = [];
  try {
    for (const dirent of readdirSync(brainDir, { withFileTypes: true })) {
      if (!dirent.isDirectory() || !UUID_RE.test(dirent.name)) continue;
      const id = dirent.name;
      const tPath = resolveTranscriptPath(id);
      if (!tPath) continue;
      try {
        const st = statSync(tPath);
        let title = '';
        // Try extracting first user request snippet as fallback title
        try {
          const head = readFileSync(tPath, 'utf8').slice(0, 4096);
          const firstLine = head.split(/\r?\n/)[0];
          if (firstLine) {
            const firstObj = JSON.parse(firstLine);
            const rawContent = String(firstObj?.content || '');
            const m = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i.exec(rawContent);
            const cleaned = (m ? m[1] : rawContent).replace(/\s+/g, ' ').trim();
            if (cleaned) title = cleaned.slice(0, 46);
          }
        } catch {
          // ignore
        }
        entries.push({
          id,
          title: title || `会话 ${id.slice(0, 8)}`,
          runState: 'RUN_STATE_IDLE',
          updatedAtMs: Math.floor(st.mtimeMs),
        });
      } catch {
        // ignore unreadable dir
      }
    }
  } catch {
    return [];
  }
  entries.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return entries.slice(0, limit);
}

/**
 * List recent Antigravity conversations using ConversationService RPC, falling back to brain/ scan.
 */
export async function listRecentConversations(limit = 25) {
  const diskList = listConversationsFromDisk(limit);
  const diskById = new Map(diskList.map((c) => [c.id, c]));

  const lsAddr = String(process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrf = String(process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();

  if (lsAddr && lsAddr !== 'test.invalid' && csrf) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    try {
      const res = await fetch(
        `http://${lsAddr}/product.v1.ConversationService/ListConversations`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-antigravity-csrf-token': csrf,
          },
          body: JSON.stringify({ pageSize: limit, includeArchived: false }),
          signal: controller.signal,
        }
      );
      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data?.conversations) ? data.conversations : [];
        const merged = [];
        const seen = new Set();
        for (const c of items) {
          if (!c?.id) continue;
          seen.add(c.id);
          const disk = diskById.get(c.id);
          const hasTranscript = Boolean(disk || resolveTranscriptPath(c.id));
          if (!hasTranscript) continue;
          const ts = Date.parse(c?.state?.updateTime || c?.metadata?.createTime || '') || disk?.updatedAtMs || 0;
          merged.push({
            id: c.id,
            title:
              String(c?.annotations?.title || '').trim() ||
              String(c?.state?.summary || '').trim().slice(0, 48) ||
              disk?.title ||
              `会话 ${c.id.slice(0, 8)}`,
            runState: String(c?.state?.runState || 'RUN_STATE_IDLE'),
            updatedAtMs: ts,
          });
        }
        for (const d of diskList) {
          if (!seen.has(d.id)) merged.push(d);
        }
        merged.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        return merged.slice(0, limit);
      }
    } catch {
      // fall back to disk list
    } finally {
      clearTimeout(timer);
    }
  }

  return diskList;
}
