#!/usr/bin/env node
// Agent Web's built-in MCP server (stdio, newline-delimited JSON-RPC 2.0).
//  - share_file: hands files to the user as chat download cards.
//  - note_file / log_change: updates .agentweb/MAP.md notes & change history.
//  - ask_gemini / ask_gpt / gpt_image / ask_qwen: optional multi-agent helpers
//    (listed only when the corresponding CLI is installed and configured).
//  - projects_list / project_read / project_search / project_send /
//    project_reply / shared_memory: cross-project memory and delegation.
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');
const { spawn } = require('child_process');

let memory = null;
let redact = null;
let codexMod = null;
let qwenMod = null;
let crossproject = null;
try {
  memory = require(path.join(__dirname, '..', 'server', 'memory.js'));
  redact = require(path.join(__dirname, '..', 'server', 'redact.js'));
} catch {
  memory = null;
}
try {
  codexMod = require(path.join(__dirname, '..', 'server', 'codex.js'));
} catch {
  codexMod = null;
}
try {
  qwenMod = require(path.join(__dirname, '..', 'server', 'qwen.js'));
} catch {
  qwenMod = null;
}
try {
  crossproject = require(path.join(__dirname, '..', 'server', 'crossproject.js'));
} catch {
  crossproject = null;
}

const SERVER_INFO = { name: 'agentweb', version: '2.0.0' };
const IMAGE_DIR = 'images';
const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;
const MAX_HELPER_ANSWER = 60000;
const MAX_HELPER_FILES = 20;
const MAX_SHARE_FILES = 10;
const MAX_SHARE_BYTES = 50 * 1024 * 1024;
const MAX_SHARE_TOTAL = 100 * 1024 * 1024;
const SYSTEM_PATH_RE = /^\/(proc|sys|dev)(\/|$)/;

const TOOLS = [
  {
    name: 'share_file',
    title: 'Share file',
    description:
      'Send files from this machine to the user: they appear in the Agent Web chat as download cards ' +
      '(images also get a preview). Use it whenever the user asks you to send, share or give them a file, ' +
      'or when a result is better delivered as a file than pasted text. Write the file first, then call this ' +
      'with its path. Archive folders (zip/tar) before sharing. At most 10 files, 50 MB each.',
    inputSchema: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: MAX_SHARE_FILES,
          description: 'File paths, absolute or relative to the current working directory.',
        },
      },
      required: ['paths'],
      additionalProperties: false,
    },
    annotations: { title: 'Share file', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'note_file',
    title: 'Note file',
    description:
      'Save a 1-3 line summary of what a file contains. The note appears next to the file in .agentweb/MAP.md ' +
      'so later conversations understand the file without re-reading it. Pass an empty note to delete it.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path relative to the working directory.' },
        note: { type: 'string', description: 'Short summary, up to ~300 characters.' },
      },
      required: ['path', 'note'],
      additionalProperties: false,
    },
    annotations: { title: 'Note file', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'log_change',
    title: 'Log change',
    description:
      'Record a one-line summary of changes made to files; shown under each file in .agentweb/MAP.md ' +
      '("path ~ date: summary"). Call once after finishing a task with all changed paths.',
    inputSchema: {
      type: 'object',
      properties: {
        paths: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 40, description: 'Changed file paths.' },
        summary: { type: 'string', description: 'Concise one-line summary (~150 chars).' },
      },
      required: ['paths', 'summary'],
      additionalProperties: false,
    },
    annotations: { title: 'Log change', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
];

const GEMINI_TOOL = {
  name: 'ask_gemini',
  title: 'Ask Gemini',
  description:
    'Delegate a question, large-file analysis, or self-contained task to Google Gemini via the Gemini CLI. ' +
    'mode "read" (default) is read-only; mode "work" allows editing files and running commands in the working directory. ' +
    'Long jobs run in the background; if a job id is returned, call ask_gemini again with only `job` to wait for completion.',
  inputSchema: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: 'Question or task for Gemini.' },
      files: { type: 'array', items: { type: 'string' }, maxItems: MAX_HELPER_FILES, description: 'Files or folders to reference.' },
      mode: { type: 'string', enum: ['read', 'work'], description: '"read" (default) or "work".' },
      job: { type: 'string', description: 'Job id from a previous call to wait for its result.' },
      model: { type: 'string', description: 'Optional Gemini model id (e.g. gemini-2.5-pro, gemini-2.5-flash).' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Ask Gemini', readOnlyHint: false, destructiveHint: false, openWorldHint: true },
};

const GPT_TOOL = {
  name: 'ask_gpt',
  title: 'Ask GPT (Codex)',
  description:
    'Delegate a question or self-contained task to OpenAI Codex CLI. mode "read" (default) runs read-only; ' +
    'mode "work" allows editing files and running commands in the working directory. Pass returned session id as `conversation` to continue.',
  inputSchema: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: 'Question or task for GPT.' },
      files: { type: 'array', items: { type: 'string' }, maxItems: MAX_HELPER_FILES, description: 'Files or images to reference.' },
      mode: { type: 'string', enum: ['read', 'work'], description: '"read" (default) or "work".' },
      conversation: { type: 'string', description: 'Session id from an earlier ask_gpt reply.' },
      job: { type: 'string', description: 'Job id from a previous call to wait for its result.' },
      model: { type: 'string', description: 'Optional model slug (optionally with :high or :xhigh).' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Ask GPT (Codex)', readOnlyHint: false, destructiveHint: false, openWorldHint: true },
};

const GPT_IMAGE_TOOL = {
  name: 'gpt_image',
  title: 'Generate image (Codex)',
  description:
    'Generate or edit an image using Codex CLI built-in image generation. Files are saved under images/ ' +
    'in the working directory and posted to the user as image cards.',
  inputSchema: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: 'Full image brief.' },
      files: { type: 'array', items: { type: 'string' }, maxItems: 6, description: 'Optional reference images.' },
      name: { type: 'string', description: 'Output base file name without extension.' },
      transparent: { type: 'boolean', description: 'Request a transparent PNG background.' },
      size: { type: 'string', enum: ['square', 'portrait', 'landscape'], description: 'Preferred aspect ratio.' },
      count: { type: 'integer', minimum: 1, maximum: 4, description: 'Number of variants (default 1).' },
    },
    required: ['prompt'],
    additionalProperties: false,
  },
  annotations: { title: 'Generate image (Codex)', readOnlyHint: false, destructiveHint: false, openWorldHint: true },
};

const QWEN_TOOL = {
  name: 'ask_qwen',
  title: 'Ask OpenCode',
  description:
    'Delegate a coding question or self-contained task to an OpenAI-compatible local/custom model via OpenCode CLI. ' +
    'mode "read" (default) uses the read-only plan agent; mode "work" edits files and runs commands.',
  inputSchema: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: 'Question or task.' },
      files: { type: 'array', items: { type: 'string' }, maxItems: MAX_HELPER_FILES, description: 'Files to reference.' },
      mode: { type: 'string', enum: ['read', 'work'], description: '"read" (default) or "work".' },
      conversation: { type: 'string', description: 'OpenCode session id (ses_...).' },
      job: { type: 'string', description: 'Job id from a previous call to wait for its result.' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Ask OpenCode', readOnlyHint: false, destructiveHint: false, openWorldHint: true },
};

const PROJECT_TOOLS = [
  {
    name: 'projects_list',
    title: 'List projects',
    description: 'List all Agent Web projects (sessions) with their chat title, last activity, and memory/handoff summary.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'List projects', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'project_read',
    title: 'Read project',
    description:
      "Read another project's memory, handoff, MAP.md lines, or recent chat without re-reading its full codebase.",
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project (session) name from projects_list.' },
        what: { type: 'string', enum: ['summary', 'memory', 'handoff', 'map', 'chat', 'archives'] },
        query: { type: 'string', description: 'For what=map: filter words.' },
        archive: { type: 'string', description: 'For what=chat: archive id.' },
        last: { type: 'integer', minimum: 1, maximum: 100, description: 'For what=chat: number of recent messages.' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    annotations: { title: 'Read project', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'project_search',
    title: 'Search projects',
    description: 'Search shared memory, MEMORY.md, HANDOFF.md, MAP.md, and chats across all projects at once.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search words (all must match, case-insensitive).' },
        archives: { type: 'boolean', description: 'Include archived chats (default true).' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: { title: 'Search projects', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'project_send',
    title: 'Send task to project',
    description:
      'Delegate a self-contained task or question to another project session. Returns a message id; optionally waits for the reply.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Target project (session) name.' },
        message: { type: 'string', description: 'Self-contained task or question.' },
        wait: { type: 'integer', minimum: 0, maximum: 30, description: 'Minutes to wait for the reply (0 = do not wait).' },
      },
      required: ['project', 'message'],
      additionalProperties: false,
    },
    annotations: { title: 'Send task to project', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'project_reply',
    title: 'Read project reply',
    description: 'Read the reply from another project for a message sent with project_send.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string' },
        id: { type: 'string', description: 'Message id returned by project_send.' },
        wait: { type: 'integer', minimum: 0, maximum: 30 },
      },
      required: ['project', 'id'],
      additionalProperties: false,
    },
    annotations: { title: 'Read project reply', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'shared_memory',
    title: 'Shared memory',
    description:
      'Read or update ~/.agentweb/SHARED.md shared across all projects (durable user preferences, tools, conventions; never secrets).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['read', 'add', 'replace'] },
        text: { type: 'string', description: 'Fact to add (one line) or full replacement text.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    annotations: { title: 'Shared memory', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
];

class ToolError extends Error {}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function text(value) {
  return { type: 'text', text: value };
}

function shareBlock(paths) {
  return text(JSON.stringify({ agentwebShare: paths.map((p) => ({ path: p, name: path.basename(p), size: fs.statSync(p).size })) }));
}

function safeBase(name, fallback) {
  const base = String(name || '').trim().replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return base || fallback;
}

function shareFile(args) {
  let raw = args.paths;
  if (typeof raw === 'string') raw = [raw];
  if (!Array.isArray(raw) || !raw.length) throw new ToolError('paths must contain at least one file path.');
  if (raw.length > MAX_SHARE_FILES) throw new ToolError(`At most ${MAX_SHARE_FILES} files can be shared at once.`);
  const files = [];
  let total = 0;
  for (const value of raw) {
    if (typeof value !== 'string' || !value.trim() || value.includes('\0')) throw new ToolError('Invalid file path.');
    const expanded = value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value;
    const abs = path.resolve(process.cwd(), expanded);
    let stat;
    try {
      stat = fs.statSync(abs);
    } catch {
      throw new ToolError(`File not found: ${value}`);
    }
    if (stat.isDirectory()) throw new ToolError(`${value} is a folder; archive it (zip/tar) first.`);
    if (!stat.isFile()) throw new ToolError(`${value} is not a regular file.`);
    if (SYSTEM_PATH_RE.test(fs.realpathSync(abs))) throw new ToolError(`${value} is a system file and cannot be shared.`);
    if (stat.size > MAX_SHARE_BYTES) throw new ToolError(`${value} is too large (${formatBytes(stat.size)}; max 50 MB).`);
    try {
      fs.accessSync(abs, fs.constants.R_OK);
    } catch {
      throw new ToolError(`${value} is not readable.`);
    }
    total += stat.size;
    if (total > MAX_SHARE_TOTAL) throw new ToolError('Total size exceeds 100 MB; share fewer files.');
    files.push({ path: fs.realpathSync(abs), name: path.basename(abs), size: stat.size });
  }
  const summary = files.map((f) => `${f.name} (${formatBytes(f.size)})`).join(', ');
  return [
    text(`Shared: ${summary}. Appears as a download card in Agent Web chat.`),
    text(JSON.stringify({ agentwebShare: files })),
  ];
}

function noteFile(args) {
  if (!memory) throw new ToolError('Memory module unavailable.');
  if (typeof args.path !== 'string' || !args.path.trim()) throw new ToolError('path is required.');
  if (typeof args.note !== 'string') throw new ToolError('note is required.');
  let key;
  try {
    key = memory.saveNote(process.cwd(), args.path.trim(), args.note);
  } catch (err) {
    throw new ToolError(err.message);
  }
  return [text(args.note.trim() ? `Note saved: ${key}` : `Note deleted: ${key}`)];
}

function logChange(args) {
  if (!memory || !memory.logChange) throw new ToolError('Memory module unavailable.');
  if (!Array.isArray(args.paths) || !args.paths.length) throw new ToolError('paths is required.');
  if (typeof args.summary !== 'string' || !args.summary.trim()) throw new ToolError('summary is required.');
  let keys;
  try {
    keys = memory.logChange(process.cwd(), args.paths.map(String), args.summary);
  } catch (err) {
    throw new ToolError(err.message);
  }
  return [text(`Logged change for: ${keys.join(', ')}`)];
}

function onPath(name) {
  for (const dir of String(process.env.PATH || '').split(':')) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // not found
    }
  }
  return null;
}

function resolveInput(f) {
  const abs = path.resolve(process.cwd(), f.startsWith('~/') ? path.join(os.homedir(), f.slice(2)) : f);
  if (!fs.existsSync(abs)) throw new ToolError(`File not found: ${f}`);
  if (SYSTEM_PATH_RE.test(fs.realpathSync(abs))) throw new ToolError(`${f} is a system file.`);
  return abs;
}

// ---- Detached background job helpers ----

function jobPath(dir, id, ext) {
  return path.join(dir, `${id}.${ext}`);
}

function readJob(dir, id) {
  try {
    return JSON.parse(fs.readFileSync(jobPath(dir, id, 'json'), 'utf8'));
  } catch {
    return null;
  }
}

function writeJob(dir, id, meta) {
  try {
    fs.writeFileSync(jobPath(dir, id, 'json'), JSON.stringify(meta));
  } catch {
    // best effort
  }
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function startJob(dir, prefix, maxMs, bin, argv, input, extraEnv = null) {
  fs.mkdirSync(dir, { recursive: true });
  try {
    const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    for (const f of fs.readdirSync(dir)) {
      const fp = path.join(dir, f);
      if (fs.statSync(fp).mtimeMs < cutoff) fs.unlinkSync(fp);
    }
  } catch {
    // best effort
  }
  const id = `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const outFd = fs.openSync(jobPath(dir, id, 'out'), 'w');
  const errFd = fs.openSync(jobPath(dir, id, 'err'), 'w');
  let child;
  try {
    child = spawn(bin, argv, { cwd: process.cwd(), env: extraEnv ? { ...process.env, ...extraEnv } : process.env, detached: true, stdio: ['pipe', outFd, errFd] });
  } finally {
    fs.closeSync(outFd);
    fs.closeSync(errFd);
  }
  const meta = { id, pid: child.pid, started: Date.now(), cwd: process.cwd(), done: false };
  writeJob(dir, id, meta);
  const killer = setTimeout(() => {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // already gone
    }
    writeJob(dir, id, { ...meta, done: true, timedOut: true, ended: Date.now() });
  }, maxMs);
  child.on('error', (err) => {
    clearTimeout(killer);
    writeJob(dir, id, { ...meta, done: true, error: err.message, ended: Date.now() });
  });
  child.on('exit', (code, signal) => {
    clearTimeout(killer);
    const cur = readJob(dir, id) || meta;
    if (!cur.done) writeJob(dir, id, { ...cur, done: true, code, signal, ended: Date.now() });
  });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  child.unref();
  return id;
}

// ---- Gemini CLI helper ----

const GEMINI_JOB_DIR = path.join(os.homedir(), '.cc-web', 'gemini-jobs');
const GEMINI_WAIT_MS = Math.max(1, Number(process.env.AGENTWEB_GEMINI_WAIT_MIN) || 10) * 60 * 1000;
const GEMINI_MAX_MS = Math.max(5, Number(process.env.AGENTWEB_GEMINI_MAX_MIN) || 240) * 60 * 1000;

function geminiReady() {
  if (process.env.AGENTWEB_MCP_NO_GEMINI === '1') return false;
  try {
    const prefs = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.cc-web', 'prefs.json'), 'utf8'));
    if (prefs && prefs.gemini === false) return false;
  } catch {
    // enabled by default
  }
  if (!onPath('gemini')) return false;
  return !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
}

function parseGeminiOutput(stdout) {
  let parsed = null;
  const raw = String(stdout || '');
  const from = raw.search(/^\{/m);
  const to = raw.lastIndexOf('}');
  try {
    parsed = from >= 0 && to > from ? JSON.parse(raw.slice(from, to + 1)) : null;
  } catch {
    parsed = null;
  }
  if (parsed && parsed.error) {
    const msg = parsed.error.message || String(parsed.error);
    return { error: new ToolError(`Gemini error: ${msg}`) };
  }
  if (parsed && typeof parsed.response === 'string') return { parsed };
  return null;
}

function usageText(parsed) {
  let usage = parsed.stats && parsed.stats.models ? Object.entries(parsed.stats.models).map(([m, st]) => `${m}: ${(st.tokens && st.tokens.total) || '?'} tokens`).join(', ') : '';
  if (!usage && parsed.usage && parsed.usage.total_tokens) usage = `${parsed.usage.total_tokens} tokens`;
  return usage;
}

async function askGemini(args) {
  const bin = onPath('gemini');
  if (!bin) throw new ToolError('Gemini CLI is not installed (`npm i -g @google/gemini-cli`).');
  const job = typeof args.job === 'string' ? args.job.trim() : '';
  if (job) {
    if (!/^g[a-z0-9]{6,20}$/.test(job)) throw new ToolError('Invalid job id.');
    return waitGeminiJob(job);
  }
  let prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
  if (!prompt) throw new ToolError('prompt is required.');
  if (redact) prompt = redact.redactText(prompt);
  const work = args.mode === 'work';
  const files = Array.isArray(args.files) ? args.files.filter((f) => typeof f === 'string' && f.trim()).slice(0, MAX_HELPER_FILES) : [];
  const refs = files.map((f) => `@${resolveInput(f).replace(/ /g, '\\ ')}`);
  const full = [
    'You are assisting another AI coding agent. Answer precisely and concisely.',
    work
      ? `You may create, edit and delete files and run shell commands inside the working directory (${process.cwd()}) as needed. List changed files and commands at the end.`
      : 'Do not modify any files.',
    '',
    prompt,
    refs.length ? `\nFiles: ${refs.join(' ')}` : '',
  ].join('\n');
  const model = typeof args.model === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(args.model) ? args.model : '';
  const argv = ['-p', full, '--approval-mode', work ? 'yolo' : 'plan', '--output-format', 'json', '--skip-trust'];
  if (model) argv.push('-m', model);
  const id = startJob(GEMINI_JOB_DIR, 'g', GEMINI_MAX_MS, bin, argv, '');
  return waitGeminiJob(id);
}

function finishGeminiJob(id, meta) {
  let raw = '';
  let stderr = '';
  try { raw = fs.readFileSync(jobPath(GEMINI_JOB_DIR, id, 'out'), 'utf8'); } catch { /* none */ }
  try { stderr = fs.readFileSync(jobPath(GEMINI_JOB_DIR, id, 'err'), 'utf8'); } catch { /* none */ }
  const r = parseGeminiOutput(raw);
  if (r && r.error) throw r.error;
  let parsed = r && r.parsed;
  if (!parsed) {
    if (meta.timedOut) throw new ToolError(`Gemini timed out after ${Math.round(GEMINI_MAX_MS / 60000)} min.`);
    if (meta.error) throw new ToolError(`Gemini failed: ${meta.error}`);
    if (!raw.trim()) throw new ToolError(`Gemini failed: ${String(stderr).trim().split('\n').slice(-3).join(' ') || 'no output'}`);
    parsed = { response: raw.trim() };
  }
  let answer = String(parsed.response || '').trim();
  if (answer.length > MAX_HELPER_ANSWER) answer = `${answer.slice(0, MAX_HELPER_ANSWER)}\n… (truncated)`;
  const out = [text(answer || '(empty response)')];
  const usage = usageText(parsed);
  const info = [];
  if (usage) info.push(`usage: ${usage}`);
  if (meta.started) info.push(`duration: ${Math.round(((meta.ended || Date.now()) - meta.started) / 60000)}m`);
  if (info.length) out.push(text(`[${info.join(' · ')}]`));
  return out;
}

async function waitGeminiJob(id, waitMs = GEMINI_WAIT_MS) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const meta = readJob(GEMINI_JOB_DIR, id);
    if (!meta) throw new ToolError(`Gemini job not found: ${id}`);
    if (meta.done || !pidAlive(meta.pid)) return finishGeminiJob(id, meta);
    if (Date.now() >= deadline) {
      const mins = Math.round((Date.now() - meta.started) / 60000);
      return [text(`Gemini is still running (${mins}m). Call ask_gemini with only job: "${id}" to check again.`)];
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

// ---- OpenCode (optional custom/local model) ----

const QWEN_JOB_DIR = path.join(os.homedir(), '.cc-web', 'opencode-jobs');
const QWEN_WAIT_MS = Math.max(1, Number(process.env.AGENTWEB_QWEN_WAIT_MIN) || 10) * 60 * 1000;
const QWEN_MAX_MS = Math.max(5, Number(process.env.AGENTWEB_QWEN_MAX_MIN) || 120) * 60 * 1000;

function qwenReady() {
  if (process.env.AGENTWEB_MCP_NO_QWEN === '1' || !qwenMod) return false;
  return !!onPath('opencode') && qwenMod.hasKey(os.homedir());
}

async function askQwen(args) {
  const bin = onPath('opencode');
  if (!bin || !qwenMod) throw new ToolError('OpenCode CLI is not installed (`npm i -g opencode-ai`).');
  if (!qwenMod.hasKey(os.homedir())) throw new ToolError('OpenCode API key not configured (~/.agentweb/secrets/opencode.env).');
  const job = typeof args.job === 'string' ? args.job.trim() : '';
  if (job) {
    if (!/^q[a-z0-9]{6,20}$/.test(job)) throw new ToolError('Invalid job id.');
    return waitQwenJob(job);
  }
  let prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
  if (!prompt) throw new ToolError('prompt is required.');
  if (redact) prompt = redact.redactText(prompt);
  const work = args.mode === 'work';
  const conversation = typeof args.conversation === 'string' ? args.conversation.trim() : '';
  if (conversation && !qwenMod.SESSION_RE.test(conversation)) throw new ToolError('Invalid conversation id.');
  const files = Array.isArray(args.files) ? args.files.filter((f) => typeof f === 'string' && f.trim()).slice(0, MAX_HELPER_FILES) : [];
  const refs = files.map(resolveInput);
  const full = [
    conversation ? 'Continuing previous session.' : 'You are assisting another AI coding agent. Answer precisely and concisely.',
    work ? `You may edit files and run commands in ${process.cwd()}. List changes at the end.` : 'Do not modify any files.',
    '',
    prompt,
    refs.length ? `\nFiles: ${refs.join(', ')}` : '',
  ].join('\n');
  const argv = qwenMod.buildArgs({ sessionId: conversation || null, permissionMode: work ? 'bypassPermissions' : 'plan', message: full });
  const env = { ...qwenMod.childEnv(process.env, os.homedir(), {}), PWD: process.cwd() };
  const id = startJob(QWEN_JOB_DIR, 'q', QWEN_MAX_MS, bin, argv, '', env);
  return waitQwenJob(id);
}

function finishQwenJob(id, meta) {
  let raw = '';
  let stderr = '';
  try { raw = fs.readFileSync(jobPath(QWEN_JOB_DIR, id, 'out'), 'utf8'); } catch { /* none */ }
  try { stderr = fs.readFileSync(jobPath(QWEN_JOB_DIR, id, 'err'), 'utf8'); } catch { /* none */ }
  const t = qwenMod.translator();
  const texts = [];
  let session = '';
  let tools = 0;
  for (const line of raw.split('\n')) {
    const ev = qwenMod.parseLine(line);
    if (!ev) continue;
    for (const e of t(ev)) {
      if (e.type === 'message') texts.push(e.content);
      else if (e.type === 'init') session = e.session_id;
      else if (e.type === 'tool_use') tools += 1;
    }
  }
  const [res] = t.end(meta.code === undefined ? 0 : meta.code);
  if (meta.timedOut) throw new ToolError(`OpenCode timed out after ${Math.round(QWEN_MAX_MS / 60000)} min.`);
  if (meta.error) throw new ToolError(`OpenCode failed: ${meta.error}`);
  if (!texts.length && res.status !== 'success') throw new ToolError(qwenMod.friendlyError((res.error && res.error.message) || String(stderr).trim().split('\n').slice(-3).join(' ')));
  let answer = texts.join('\n\n').trim();
  if (answer.length > MAX_HELPER_ANSWER) answer = `${answer.slice(0, MAX_HELPER_ANSWER)}\n… (truncated)`;
  const out = [text(answer || '(empty response)')];
  const info = [];
  if (session) info.push(`session: ${session}`);
  if (tools) info.push(`tools: ${tools}`);
  if (meta.started) info.push(`duration: ${Math.round(((meta.ended || Date.now()) - meta.started) / 1000)}s`);
  if (info.length) out.push(text(`[${info.join(' · ')}]`));
  return out;
}

async function waitQwenJob(id, waitMs = QWEN_WAIT_MS) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const meta = readJob(QWEN_JOB_DIR, id);
    if (!meta) throw new ToolError(`OpenCode job not found: ${id}`);
    if (meta.done || !pidAlive(meta.pid)) return finishQwenJob(id, meta);
    if (Date.now() >= deadline) {
      const mins = Math.round((Date.now() - meta.started) / 60000);
      return [text(`OpenCode is still running (${mins}m). Call ask_qwen with only job: "${id}" to check again.`)];
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// ---- GPT (OpenAI Codex CLI) ----

const GPT_JOB_DIR = path.join(os.homedir(), '.cc-web', 'gpt-jobs');
const GPT_WAIT_MS = Math.max(1, Number(process.env.AGENTWEB_GPT_WAIT_MIN) || 10) * 60 * 1000;
const GPT_MAX_MS = Math.max(5, Number(process.env.AGENTWEB_GPT_MAX_MIN) || 240) * 60 * 1000;
const GPT_IMAGE_TIMEOUT_MS = 10 * 60 * 1000;
const gptJobPath = (id, ext) => jobPath(GPT_JOB_DIR, id, ext);

function gptBin() {
  const bin = onPath('codex');
  if (bin && codexMod) codexMod.ensureExecutable(bin);
  return bin;
}

function gptReady() {
  if (process.env.AGENTWEB_MCP_NO_GPT === '1' || !codexMod) return false;
  return !!onPath('codex') && codexMod.signedIn(os.homedir());
}

function syncGptMcp() {
  try {
    codexMod.syncMcp(os.homedir());
  } catch {
    // best effort
  }
}

function readGptOutput(raw) {
  const t = codexMod.translator();
  const res = { answer: '', thread: '', usage: null, error: '', steps: 0, lastText: '' };
  for (const line of String(raw || '').split('\n')) {
    const ev = codexMod.parseLine(line);
    if (!ev) continue;
    for (const e of t(ev)) {
      if (e.type === 'init' && e.session_id) res.thread = e.session_id;
      else if (e.type === 'message') res.lastText = e.content;
      else if (e.type === 'tool_use') res.steps += 1;
      else if (e.type === 'usage') res.usage = e;
      else if (e.type === 'error' && e.severity !== 'warning') res.error = e.message;
      else if (e.type === 'result') {
        if (e.status === 'success') {
          res.answer = e.answer || res.lastText;
          res.error = '';
        } else res.error = (e.error && e.error.message) || 'GPT turn failed';
      }
    }
  }
  if (!res.answer && !res.error) res.answer = res.lastText;
  return res;
}

function gptImagesInto(started, base) {
  const dir = path.join(process.cwd(), IMAGE_DIR);
  return codexMod.generatedImages(os.homedir(), started).slice(0, 8).map((f, i) => codexMod.copyInto(f, dir, i ? `${base}-${i + 1}` : base));
}

async function askGpt(args) {
  if (!codexMod) throw new ToolError('Codex module unavailable.');
  const bin = gptBin();
  if (!bin) throw new ToolError('Codex CLI is not installed (`npm i -g @openai/codex`).');
  const job = typeof args.job === 'string' ? args.job.trim() : '';
  if (job) {
    if (!/^x[a-z0-9]{6,20}$/.test(job)) throw new ToolError('Invalid job id.');
    return waitGptJob(job);
  }
  if (!codexMod.signedIn(os.homedir())) throw new ToolError('Codex CLI is not signed in. Run `codex login --device-auth` in the Terminal tab.');
  let prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
  if (!prompt) throw new ToolError('prompt is required.');
  if (redact) prompt = redact.redactText(prompt);
  const work = args.mode === 'work';
  const conversation = typeof args.conversation === 'string' ? args.conversation.trim() : '';
  if (conversation && !/^[A-Za-z0-9-]{8,64}$/.test(conversation)) throw new ToolError('Invalid conversation id.');
  const files = Array.isArray(args.files) ? args.files.filter((f) => typeof f === 'string' && f.trim()).slice(0, MAX_HELPER_FILES) : [];
  const refs = files.map(resolveInput);
  const full = [
    conversation ? 'Continuing previous session.' : 'You are assisting another AI coding agent. Answer precisely and concisely.',
    work
      ? `You may create, edit and delete files and run shell commands inside ${process.cwd()} as needed. List changed files and commands at the end.`
      : codexMod.READ_ONLY_NOTE,
    conversation ? '' : codexMod.workRules(),
    '',
    prompt,
    refs.length ? `\nFiles: ${refs.join(', ')}` : '',
  ].filter((x) => x !== null).join('\n');
  const model = typeof args.model === 'string' && codexMod.MODEL_RE.test(args.model) ? args.model : '';
  const argv = codexMod.buildArgs({ resumeId: conversation || null, model, cwd: process.cwd() });
  const images = refs.filter((r) => IMAGE_EXT_RE.test(r) && fs.existsSync(r)).slice(0, 6);
  if (images.length) argv.splice(1, 0, ...images.flatMap((f) => ['-i', f]));
  syncGptMcp();
  const id = startJob(GPT_JOB_DIR, 'x', GPT_MAX_MS, bin, argv, full, codexMod.githubEnv());
  return waitGptJob(id);
}

function finishGptJob(id, meta) {
  let raw = '';
  let stderr = '';
  try { raw = fs.readFileSync(gptJobPath(id, 'out'), 'utf8'); } catch { /* none */ }
  try { stderr = fs.readFileSync(gptJobPath(id, 'err'), 'utf8'); } catch { /* none */ }
  const r = readGptOutput(raw);
  if (r.error && !r.answer) throw new ToolError(codexMod.friendlyError(r.error));
  if (!r.answer) {
    if (meta.timedOut) throw new ToolError(`GPT timed out after ${Math.round(GPT_MAX_MS / 60000)} min.`);
    if (meta.error) throw new ToolError(`GPT failed: ${meta.error}`);
    const tail = String(stderr).split('\n').filter((l) => l.trim() && !/ INFO | DEBUG /.test(l)).slice(-3).join(' ');
    throw new ToolError(codexMod.friendlyError(tail || 'no output'));
  }
  let answer = r.answer.trim();
  if (answer.length > MAX_HELPER_ANSWER) answer = `${answer.slice(0, MAX_HELPER_ANSWER)}\n… (truncated)`;
  const out = [text(answer)];
  let images = [];
  try { images = gptImagesInto(meta.started - 1000, `gpt-${id}`); } catch { images = []; }
  if (images.length) {
    out.push(text(`Generated images: ${images.map((f) => path.relative(process.cwd(), f)).join(', ')}`));
    out.push(shareBlock(images));
  }
  const info = [];
  if (r.thread) info.push(`session: ${r.thread}`);
  if (r.usage) info.push(`tokens: ${r.usage.input + r.usage.cacheRead} in (${r.usage.cacheRead} cached), ${r.usage.output} out`);
  if (r.steps) info.push(`${r.steps} steps`);
  if (meta.started) info.push(`duration: ${Math.round(((meta.ended || Date.now()) - meta.started) / 60000)}m`);
  if (info.length) out.push(text(`[${info.join(' · ')}]`));
  return out;
}

async function waitGptJob(id, waitMs = GPT_WAIT_MS) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const meta = readJob(GPT_JOB_DIR, id);
    if (!meta) throw new ToolError(`GPT job not found: ${id}`);
    if (meta.done || !pidAlive(meta.pid)) return finishGptJob(id, meta);
    if (Date.now() >= deadline) {
      const mins = Math.round((Date.now() - meta.started) / 60000);
      return [text(`GPT is still running (${mins}m). Call ask_gpt with only job: "${id}" to check again.`)];
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

function runCodexOnce(bin, argv, input, { cwd, timeout }) {
  return new Promise((resolve) => {
    const child = spawn(bin, argv, { cwd, env: { ...process.env, NO_COLOR: '1' }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch { /* gone */ }
    }, timeout);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => {
      err += d;
      if (err.length > 20000) err = err.slice(-20000);
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ out, err: `${err}\n${e.message}`, code: -1 });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ out, err, code });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function gptImage(args) {
  if (!codexMod) throw new ToolError('Codex module unavailable.');
  const bin = gptBin();
  if (!bin) throw new ToolError('Codex CLI is not installed (`npm i -g @openai/codex`).');
  if (!codexMod.signedIn(os.homedir())) throw new ToolError('Codex CLI is not signed in. Run `codex login --device-auth` in the Terminal tab.');
  let prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
  if (!prompt) throw new ToolError('prompt is required.');
  if (redact) prompt = redact.redactText(prompt);
  const refs = (Array.isArray(args.files) ? args.files : []).filter((f) => typeof f === 'string' && f.trim()).slice(0, 6).map(resolveInput);
  const count = Math.min(4, Math.max(1, Math.round(Number(args.count) || 1)));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const base = safeBase(args.name, `image-${stamp}`);
  const brief = [
    `Use your built-in image generation tool (image_gen) to create ${count === 1 ? 'exactly one image' : `exactly ${count} variants`} for the brief below.`,
    `Brief: ${prompt}`,
    args.transparent ? 'Background: fully transparent PNG with alpha channel.' : '',
    args.size === 'portrait' ? 'Aspect: portrait.' : args.size === 'landscape' ? 'Aspect: landscape.' : args.size === 'square' ? 'Aspect: square.' : '',
    refs.length ? `Reference images attached: ${refs.map((r) => path.basename(r)).join(', ')}.` : '',
    'Reply with one short line describing the result.',
  ].filter(Boolean).join('\n');
  const argv = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '--dangerously-bypass-approvals-and-sandbox'];
  for (const r of refs.filter((f) => IMAGE_EXT_RE.test(f) && fs.existsSync(f))) argv.push('-i', r);
  argv.push('-C', process.cwd(), '-');
  const started = Date.now() - 1000;
  const res = await runCodexOnce(bin, argv, brief, { cwd: process.cwd(), timeout: GPT_IMAGE_TIMEOUT_MS });
  const parsed = readGptOutput(res.out);
  const files = gptImagesInto(started, base);
  if (!files.length) {
    const why = parsed.error || parsed.answer || String(res.err).split('\n').filter((l) => l.trim() && !/ INFO | DEBUG /.test(l)).slice(-3).join(' ') || '(empty)';
    throw new ToolError(`No image was saved. ${parsed.error ? codexMod.friendlyError(why) : String(why).slice(0, 600)}`);
  }
  return [text(`Image ready: ${files.map((f) => path.relative(process.cwd(), f)).join(', ')}`), shareBlock(files)];
}

// ---- Cross-project handlers ----

const thisProject = () => path.basename(process.cwd());
const projectRoot = () => crossproject.workspaceRoot(process.cwd());
const masked = (t) => (redact ? redact.redactText(t) : t);

async function waitReply(project, id, minutes) {
  const until = Date.now() + Math.min(Math.max(Number(minutes) || 0, 0), 30) * 60000;
  for (;;) {
    const r = crossproject.replyTo(project, id);
    if (!r.found) throw new ToolError(`No message with id "${id}" found in project "${project}".`);
    if (r.done || Date.now() >= until) return r;
    await new Promise((res) => setTimeout(res, 3000));
  }
}

function replyText(project, id, r) {
  if (r.done) return masked(`Reply from ${project} (${r.ok ? 'done' : 'error/stopped'}):\n\n${r.text || '(no text)'}`);
  return masked(`${project} is still running (id ${id}). Output so far:\n\n${r.text || '(none yet)'}\n\nCheck again later with project_reply.`);
}

const projectHandlers = {
  async projects_list() {
    const me = thisProject();
    const list = crossproject.listProjects(projectRoot());
    if (!list.length) return [text('No other projects found.')];
    const fmt = (p) => {
      const when = p.lastActivity ? new Date(p.lastActivity).toISOString().slice(0, 16).replace('T', ' ') : '—';
      return [`- ${p.name}${p.name === me ? ' (current)' : ''} · last: ${when}${p.title ? ` · chat: ${p.title}` : ''}`, p.handoff ? `  status: ${p.handoff}` : null, p.memory && p.memory !== p.handoff ? `  memory: ${p.memory}` : null].filter(Boolean).join('\n');
    };
    return [text(masked(list.map(fmt).join('\n')))];
  },
  async project_read(args) {
    return [text(masked(crossproject.readProject(projectRoot(), String(args.project || ''), args)))];
  },
  async project_search(args) {
    const hits = crossproject.searchProjects(projectRoot(), String(args.query || ''), { includeArchives: args.archives !== false });
    return [text(masked(hits.length ? hits.join('\n') : 'No results.'))];
  },
  async project_send(args) {
    const project = String(args.project || '');
    let res;
    try {
      res = await crossproject.relaySend({ from: thisProject(), to: project, text: String(args.message || '') });
    } catch (err) {
      throw new ToolError(`Could not send: ${err.message}`);
    }
    const head = `Sent to "${project}" (id ${res.uuid}, hop ${res.hop}${res.running ? '; queued while busy' : ''}).`;
    if (!args.wait) return [text(`${head} Read the reply with project_reply.`)];
    await new Promise((r) => setTimeout(r, 1500));
    const r = await waitReply(project, res.uuid, args.wait);
    return [text(`${head}\n\n${replyText(project, res.uuid, r)}`)];
  },
  async project_reply(args) {
    const project = String(args.project || '');
    const id = String(args.id || '');
    if (!crossproject.validName(project)) throw new ToolError('Invalid project name.');
    return [text(replyText(project, id, await waitReply(project, id, args.wait)))];
  },
  async shared_memory(args) {
    const action = args.action;
    if (action === 'add') {
      if (redact && redact.containsSecret(String(args.text || ''))) throw new ToolError('Secrets must not be written to shared memory.');
      crossproject.addShared(args.text, thisProject());
      return [text('Added to shared memory; new chats in all projects will see it.')];
    }
    if (action === 'replace') {
      if (redact && redact.containsSecret(String(args.text || ''))) throw new ToolError('Secrets must not be written to shared memory.');
      crossproject.replaceShared(args.text);
      return [text('Shared memory updated.')];
    }
    return [text(crossproject.readShared() || '(shared memory is empty)')];
  },
};

const HANDLERS = {
  share_file: shareFile,
  note_file: noteFile,
  log_change: logChange,
  ask_gemini: askGemini,
  ask_gpt: askGpt,
  ask_qwen: askQwen,
  gpt_image: gptImage,
};
for (const [name, fn] of Object.entries(projectHandlers)) {
  HANDLERS[name] = async (args) => {
    try {
      return await fn(args || {});
    } catch (err) {
      if (err instanceof ToolError) throw err;
      throw new ToolError(err && err.message ? err.message : String(err));
    }
  };
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function listedTools() {
  const tools = memory ? TOOLS : TOOLS.filter((t) => t.name !== 'note_file' && t.name !== 'log_change');
  const out = [...tools];
  if (geminiReady()) out.push(GEMINI_TOOL);
  if (gptReady()) out.push(GPT_TOOL, GPT_IMAGE_TOOL);
  if (qwenReady()) out.push(QWEN_TOOL);
  if (crossproject && process.env.AGENTWEB_MCP_NO_PROJECTS !== '1') out.push(...PROJECT_TOOLS);
  return out;
}

async function handle(message) {
  const { id, method, params } = message;
  const isRequest = id !== undefined && id !== null;
  if (!method || !isRequest) return;
  try {
    switch (method) {
      case 'initialize': {
        const requested = params && params.protocolVersion;
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: /^\d{4}-\d{2}-\d{2}$/.test(requested || '') ? requested : '2025-06-18',
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions:
              'Agent Web built-in tools: share_file delivers files as chat download cards; note_file and log_change update .agentweb/MAP.md; ' +
              'projects_list/project_read/project_search/project_send/project_reply/shared_memory connect all workspace sessions; ' +
              'optional ask_gemini/ask_gpt/gpt_image/ask_qwen delegate work to secondary CLIs when installed.',
          },
        });
        return;
      }
      case 'ping':
        send({ jsonrpc: '2.0', id, result: {} });
        return;
      case 'tools/list':
        send({ jsonrpc: '2.0', id, result: { tools: listedTools() } });
        return;
      case 'tools/call': {
        const name = params && params.name;
        const listed = listedTools().some((tool) => tool.name === name);
        const handler = listed && Object.prototype.hasOwnProperty.call(HANDLERS, name) ? HANDLERS[name] : null;
        if (!handler) {
          send({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${name}` } });
          return;
        }
        try {
          const content = await handler((params && params.arguments) || {});
          send({ jsonrpc: '2.0', id, result: { content } });
        } catch (err) {
          const messageText = err instanceof ToolError ? err.message : `Error: ${err && err.message ? err.message : String(err)}`;
          send({ jsonrpc: '2.0', id, result: { content: [text(messageText)], isError: true } });
        }
        return;
      }
      default:
        send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: err && err.message ? err.message : String(err) } });
  }
}

if (require.main === module) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    for (const item of Array.isArray(message) ? message : [message]) {
      if (item && typeof item === 'object') handle(item);
    }
  });
  rl.on('close', () => process.exit(0));
}

module.exports = { TOOLS, HANDLERS, listedTools };
