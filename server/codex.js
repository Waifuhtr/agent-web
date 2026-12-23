'use strict';

// OpenAI Codex CLI (`codex`, npm @openai/codex) as the GPT chat engine and as
// Claude's ask_gpt / gpt_image helper. Sign-in with a ChatGPT subscription:
// Terminal → `codex login --device-auth` (kept in ~/.codex/auth.json).
// Headless runs: `codex exec --json [...] [resume <id>] -`, the prompt on stdin.
// translator() turns its JSONL events into the Gemini-style events chat.js
// already handles, so all side engines share one code path.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(:(low|medium|high|xhigh|max|ultra))?$/;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;
const MANAGED_BEGIN = '# >>> agentweb mcp (managed automatically; Agent Web rewrites this block on startup)';
const MANAGED_END = '# <<< agentweb mcp';

const FALLBACK_MODELS = [
  { slug: 'gpt-5.4', name: 'GPT-5.4', description: 'Most capable for complex coding and engineering' },
  { slug: 'gpt-5.3-codex', name: 'GPT-5.3 Codex', description: 'Fast coding and daily development tasks' },
  { slug: 'gpt-5.4-mini', name: 'GPT-5.4 Mini', description: 'Fast and cost-effective for everyday tasks' },
];
const EFFORT_LABEL = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max', ultra: 'ultra' };

let catalog = null; // [{ slug, name, description }]
let catalogLoading = false;

// The model menu: CLI default, every listed model, and higher reasoning
// variants of the first three. Value: "slug" or "slug:effort".
function models() {
  const list = catalog && catalog.length ? catalog : FALLBACK_MODELS;
  const out = [{ value: '', displayName: 'Default', description: 'Codex CLI default model and reasoning effort' }];
  list.forEach((m, i) => {
    out.push({ value: m.slug, displayName: m.name, description: m.description || '' });
    if (i < 3) {
      for (const e of ['high', 'xhigh']) out.push({ value: `${m.slug}:${e}`, displayName: `${m.name} · ${EFFORT_LABEL[e]} reasoning`, description: 'Deeper reasoning; slower and uses more tokens' });
    }
  });
  return out;
}

function parseCatalog(stdout) {
  const d = JSON.parse(stdout);
  const arr = Array.isArray(d) ? d : Array.isArray(d && d.models) ? d.models : [];
  return arr
    .filter((m) => m && typeof m.slug === 'string' && MODEL_RE.test(m.slug) && (m.visibility === undefined || m.visibility === 'list'))
    .map((m) => ({ slug: m.slug, name: String(m.display_name || m.slug), description: String(m.description || '').slice(0, 160) }));
}

// Identifies the installed CLI so a new Codex version refreshes the cached catalog.
function binStamp(bin) {
  try {
    const real = fs.realpathSync(bin);
    return `${real}:${fs.statSync(real).mtimeMs}`;
  } catch {
    return '';
  }
}

// Loads the model catalog once in the background (cached on disk).
function loadCatalog(bin, home, env) {
  if (catalog || catalogLoading || !bin) return;
  const cache = path.join(home, '.cc-web', 'codex-models.json');
  try {
    const saved = JSON.parse(fs.readFileSync(cache, 'utf8'));
    if (Array.isArray(saved.models) && saved.models.length && Date.now() - saved.at < 24 * 3600 * 1000 && saved.bin === binStamp(bin)) {
      catalog = saved.models;
      return;
    }
  } catch {
    // no cache
  }
  catalogLoading = true;
  execFile(bin, ['debug', 'models'], { env, timeout: 30000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
    catalogLoading = false;
    if (err) return;
    try {
      const list = parseCatalog(stdout);
      if (!list.length) return;
      catalog = list;
      fs.mkdirSync(path.dirname(cache), { recursive: true });
      fs.writeFileSync(cache, JSON.stringify({ at: Date.now(), bin: binStamp(bin), models: list }));
    } catch {
      // keep the fallback
    }
  });
}

function splitModel(value) {
  const v = typeof value === 'string' && MODEL_RE.test(value) ? value : '';
  if (!v) return { model: '', effort: '' };
  const [model, effort] = v.split(':');
  return { model, effort: EFFORTS.includes(effort) ? effort : '' };
}

// The npm launcher is a JS shim; the native binary lives in a sibling
// package and loses its execute bit on the Storage Bucket.
function ensureExecutable(launcher) {
  try {
    const real = fs.realpathSync(launcher);
    let dir = path.dirname(real);
    for (let i = 0; i < 4; i += 1, dir = path.dirname(dir)) {
      for (const sub of ['vendor', path.join('node_modules', '@openai')]) {
        const root = path.join(dir, sub);
        if (!fs.existsSync(root)) continue;
        const stack = [root];
        let seen = 0;
        while (stack.length && seen < 400) {
          const cur = stack.pop();
          seen += 1;
          let entries = [];
          try {
            entries = fs.readdirSync(cur, { withFileTypes: true });
          } catch {
            continue;
          }
          for (const e of entries) {
            const f = path.join(cur, e.name);
            if (e.isDirectory()) stack.push(f);
            else if (/^(codex|rg|bwrap|codex-[a-z-]+)$/.test(e.name)) {
              try {
                fs.accessSync(f, fs.constants.X_OK);
              } catch {
                try { fs.chmodSync(f, 0o755); } catch { /* best effort */ }
              }
            }
          }
        }
      }
    }
  } catch {
    // best effort
  }
}

function findBin(envPath) {
  for (const dir of String(envPath || process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const full = path.join(dir, 'codex');
    try {
      fs.accessSync(full, fs.constants.X_OK);
      ensureExecutable(full);
      return full;
    } catch {
      // next
    }
  }
  return null;
}

function codexHome(home) {
  return process.env.CODEX_HOME || path.join(home, '.codex');
}

function signedIn(home) {
  try {
    const auth = JSON.parse(fs.readFileSync(path.join(codexHome(home), 'auth.json'), 'utf8'));
    return !!(auth && (auth.tokens || auth.OPENAI_API_KEY));
  } catch {
    return false;
  }
}

// "chatgpt" (subscription), "apikey" or null.
function authMode(home) {
  try {
    const auth = JSON.parse(fs.readFileSync(path.join(codexHome(home), 'auth.json'), 'utf8'));
    if (auth && auth.tokens) return 'chatgpt';
    if (auth && auth.OPENAI_API_KEY) return 'apikey';
  } catch {
    // none
  }
  return null;
}

const WORK_RULES = [
  '- Verify changes by running the relevant tests or commands before reporting done.',
  '- Never run destructive git or filesystem commands (reset --hard, force-push, deleting user data) unless explicitly asked.',
  '- Keep diffs minimal and focused on the requested task; never leak secrets or tokens into files, logs, or replies.',
].join('\n');

function workRules() {
  return WORK_RULES;
}

// Codex's sandbox needs unprivileged user namespaces (bubblewrap), which this
// container does not allow: under -s read-only every command fails. So it always
// runs without the sandbox (the container is the sandbox) and read-only modes are
// an instruction instead (READ_ONLY_NOTE), as with Gemini.
const READ_ONLY_NOTE = '[Agent Web: READ-ONLY / plan mode. You may read files and run commands that only inspect (ls, cat, grep, git status, tests that write nothing). Do NOT create, edit, move or delete any file, install anything or run commands that change state. Reading tools and the agentweb share_file / note_file (they change nothing in the project) are allowed. If the task needs changes, describe them as a plan instead.]';

function buildArgs({ resumeId, model, cwd }) {
  const args = ['exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox'];
  const m = splitModel(model);
  if (m.model) args.push('-m', m.model);
  if (m.effort) args.push('-c', `model_reasoning_effort="${m.effort}"`);
  if (resumeId) args.push('resume', resumeId);
  else if (cwd) args.push('-C', cwd);
  args.push('-');
  return args;
}

function parseLine(line) {
  const s = String(line || '').trim();
  if (!s.startsWith('{')) return null;
  try {
    const ev = JSON.parse(s);
    return ev && typeof ev.type === 'string' ? ev : null;
  } catch {
    return null;
  }
}

function mcpResultText(result) {
  if (!result) return '';
  const content = Array.isArray(result.content) ? result.content : [];
  const parts = content.map((b) => (b && b.type === 'text' ? String(b.text || '') : b && b.type === 'image' ? '[görsel]' : '')).filter(Boolean);
  if (parts.length) return parts.join('\n');
  if (result.structured_content !== undefined) return JSON.stringify(result.structured_content).slice(0, 20000);
  return '';
}

// codex events -> Gemini-style events (init, message, text_break, thinking,
// tool_use, tool_result, usage, error, result).
function translator() {
  const started = new Set();
  let calls = 1;
  let lastAnswer = '';
  const use = (item) => {
    started.add(item.id);
    calls += 1;
    switch (item.type) {
      case 'command_execution':
        return { type: 'tool_use', tool_name: 'run_command', tool_id: item.id, parameters: { command: String(item.command || '') } };
      case 'mcp_tool_call': {
        const server = String(item.server || 'mcp').replace(/[^A-Za-z0-9_-]/g, '_');
        const tool = String(item.tool || 'tool').replace(/[^A-Za-z0-9_-]/g, '_');
        const args = item.arguments && typeof item.arguments === 'object' ? item.arguments : {};
        return { type: 'tool_use', tool_name: `mcp__${server}__${tool}`, tool_id: item.id, parameters: args };
      }
      case 'web_search':
        return { type: 'tool_use', tool_name: 'web_search', tool_id: item.id, parameters: { query: String(item.query || '') } };
      case 'file_change': {
        const changes = Array.isArray(item.changes) ? item.changes : [];
        return { type: 'tool_use', tool_name: 'apply_patch', tool_id: item.id, parameters: { files: changes.map((c) => `${c.path} (${c.kind})`).join(', ') } };
      }
      case 'collab_tool_call':
        return { type: 'tool_use', tool_name: `agent_${String(item.tool || 'call')}`, tool_id: item.id, parameters: { prompt: String(item.prompt || '').slice(0, 2000) } };
      default:
        return null;
    }
  };
  const resultOf = (item) => {
    switch (item.type) {
      case 'command_execution': {
        const failed = item.status === 'failed' || (typeof item.exit_code === 'number' && item.exit_code !== 0);
        const out = String(item.aggregated_output || '') + (typeof item.exit_code === 'number' && item.exit_code !== 0 ? `\n(çıkış kodu ${item.exit_code})` : '');
        return { type: 'tool_result', tool_id: item.id, status: failed ? 'error' : 'success', output: out, error: failed ? { message: out || 'Komut başarısız' } : undefined };
      }
      case 'mcp_tool_call': {
        const failed = item.status === 'failed' || !!item.error;
        const out = failed ? String((item.error && item.error.message) || 'Araç hatası') : mcpResultText(item.result);
        return { type: 'tool_result', tool_id: item.id, status: failed ? 'error' : 'success', output: out, error: failed ? { message: out } : undefined };
      }
      case 'file_change': {
        const failed = item.status === 'failed';
        return { type: 'tool_result', tool_id: item.id, status: failed ? 'error' : 'success', output: failed ? 'Değişiklik uygulanamadı' : 'Tamam', error: failed ? { message: 'Değişiklik uygulanamadı' } : undefined };
      }
      case 'web_search':
      case 'collab_tool_call':
        return { type: 'tool_result', tool_id: item.id, status: item.status === 'failed' ? 'error' : 'success', output: 'Tamam' };
      default:
        return null;
    }
  };
  return (ev) => {
    switch (ev.type) {
      case 'thread.started':
        return [{ type: 'init', session_id: String(ev.thread_id || ''), model: '' }];
      case 'item.started': {
        const item = ev.item || {};
        const u = use(item);
        return u ? [u] : [];
      }
      case 'item.completed': {
        const item = ev.item || {};
        if (item.type === 'agent_message') {
          const text = String(item.text || '');
          if (!text.trim()) return [];
          lastAnswer = text;
          return [{ type: 'message', role: 'assistant', content: text }, { type: 'text_break' }];
        }
        if (item.type === 'reasoning') {
          const text = String(item.text || '').trim();
          return text ? [{ type: 'thinking', text }] : [];
        }
        if (item.type === 'error') {
          const msg = String(item.message || '');
          if (/Falling back from WebSockets/i.test(msg)) return [];
          return [{ type: 'error', severity: 'warning', message: msg }];
        }
        if (item.type === 'todo_list') {
          const items = Array.isArray(item.items) ? item.items : [];
          if (!items.length) return [];
          return [{ type: 'thinking', text: items.map((t) => `${t.completed ? '☑' : '☐'} ${t.text}`).join('\n') }];
        }
        const out = [];
        if (!started.has(item.id)) {
          const u = use(item);
          if (u) out.push(u);
        }
        const r = resultOf(item);
        if (r) out.push(r);
        started.delete(item.id);
        return out;
      }
      case 'turn.completed': {
        const u = ev.usage || {};
        const input = Number(u.input_tokens) || 0;
        const cached = Number(u.cached_input_tokens) || 0;
        const output = (Number(u.output_tokens) || 0);
        // input_tokens adds up every model call of the turn: the context is about one call's share.
        return [
          { type: 'usage', input: Math.max(0, input - cached), cacheRead: cached, output, context: Math.round(input / Math.max(1, calls)) + output },
          { type: 'result', status: 'success', answer: lastAnswer },
        ];
      }
      case 'turn.failed':
        return [{ type: 'result', status: 'error', error: { message: String((ev.error && ev.error.message) || 'Codex turu başarısız') } }];
      case 'error': {
        const msg = String(ev.message || '');
        // Retries of a dropped connection: the final failure comes as turn.failed.
        if (/^Reconnecting\.\.\./i.test(msg)) return [];
        return [{ type: 'error', severity: 'error', message: msg }];
      }
      default:
        return [];
    }
  };
}

function friendlyError(message) {
  const m = String(message || '');
  if (/401|Unauthorized|Not logged in|log ?in|authenticat|refresh token|token (is )?expired/i.test(m)) return `Codex (GPT) is not signed in or the session expired: run \`codex login --device-auth\` in the Terminal tab (or set OPENAI_API_KEY). Details: ${m.slice(0, 300)}`;
  if (/usage limit|rate limit|429|quota|You've hit/i.test(m)) return `Codex usage or rate limit reached. Try again later or pick a lighter model. Details: ${m.slice(0, 400)}`;
  if (/model.{0,40}(not supported|does not exist|not found|unavailable)/i.test(m)) return `This model is unavailable for your account; pick another model from the menu. Details: ${m.slice(0, 300)}`;
  return `GPT error: ${m.slice(0, 1500)}`;
}

function isMissingSession(text) {
  return /no rollout found|thread\/resume failed|session.{0,30}not found|No such (thread|session)/i.test(String(text || ''));
}

// Images Codex's built-in image_gen tool saved since `since`
// ($CODEX_HOME/generated_images/<thread>/<file>.png).
function generatedImages(home, since) {
  const root = path.join(codexHome(home), 'generated_images');
  const out = [];
  const walk = (dir, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 3) {
          try {
            if (fs.statSync(f).mtimeMs >= since - 5000) walk(f, depth + 1);
          } catch {
            // gone
          }
        }
      } else if (IMAGE_EXT_RE.test(e.name)) {
        try {
          const st = fs.statSync(f);
          if (st.mtimeMs >= since && st.size > 0) out.push({ file: f, mtime: st.mtimeMs });
        } catch {
          // gone
        }
      }
    }
  };
  walk(root, 0);
  return out.sort((a, b) => a.mtime - b.mtime).map((x) => x.file);
}

// Copies a generated image into <dir> with a free name; returns the new path.
function copyInto(file, dir, base) {
  fs.mkdirSync(dir, { recursive: true });
  const ext = (path.extname(file) || '.png').toLowerCase();
  const stem = String(base || path.basename(file, path.extname(file))).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'gpt-gorsel';
  let target = path.join(dir, `${stem}${ext}`);
  for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `${stem}-${i}${ext}`);
  fs.copyFileSync(file, target);
  return target;
}

// GitHub token for the GitHub MCP server, given only to Codex processes
// (GH_TOKEN / GITHUB_TOKEN secret, or the `gh auth login` sign-in). Never written to disk.
let ghCache = null;
function githubEnv() {
  const direct = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (direct) return { GH_TOKEN: direct };
  if (ghCache && Date.now() - ghCache.at < 10 * 60 * 1000) return ghCache.env;
  let env = {};
  try {
    const out = require('child_process').execFileSync('gh', ['auth', 'token', '--hostname', 'github.com'], { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (/^[A-Za-z0-9_.-]{20,}$/.test(out)) env = { GH_TOKEN: out };
  } catch {
    // no gh sign-in
  }
  ghCache = { at: Date.now(), env };
  return env;
}

// ---- MCP servers: Claude's user-scope servers (~/.claude.json) are written
// into a managed block of ~/.codex/config.toml so GPT sees the same tools.

function tomlKey(k) {
  return /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
}

function tomlValue(v) {
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (Array.isArray(v)) return `[${v.map(tomlValue).join(', ')}]`;
  if (v && typeof v === 'object') return `{ ${Object.entries(v).map(([k, x]) => `${tomlKey(k)} = ${tomlValue(x)}`).join(', ')} }`;
  return '""';
}

// Server names already defined by the user outside the managed block.
function userServers(text) {
  const names = new Set();
  for (const m of text.matchAll(/^\s*\[mcp_servers\.("?)([^\]."]+)\1(\.[^\]]*)?\]\s*$/gm)) names.add(m[2]);
  return names;
}

const MCP_STDIO_STARTUP_TIMEOUT_SEC = 25;
const MCP_HTTP_STARTUP_TIMEOUT_SEC = 15;

function mcpBlock(servers, skip) {
  const lines = [MANAGED_BEGIN];
  const names = [];
  for (const [name, entry] of Object.entries(servers || {})) {
    if (!entry || typeof entry !== 'object' || skip.has(name) || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) continue;
    if (entry.disabled) continue;
    const t = {};
    if (entry.headersHelper) {
      // Agent Web's GitHub helper only sends "Authorization: Bearer <GH_TOKEN|GITHUB_TOKEN>":
      // Codex reads the same token from the environment itself. Other helper scripts cannot be copied.
      const tokenVar = githubEnv().GH_TOKEN ? 'GH_TOKEN' : null;
      if (!entry.url || !/github-mcp-headers$/.test(String(entry.headersHelper)) || !tokenVar) continue;
      t.url = String(entry.url);
      t.bearer_token_env_var = tokenVar;
      t.startup_timeout_sec = MCP_HTTP_STARTUP_TIMEOUT_SEC;
      t.tool_timeout_sec = 600;
    } else if (entry.command) {
      t.command = String(entry.command);
      if (Array.isArray(entry.args) && entry.args.length) t.args = entry.args.map(String);
      const env = { ...(entry.env && typeof entry.env === 'object' ? entry.env : {}) };
      // GPT need not ask itself through Agent Web's own server.
      if (name === 'agentweb') env.AGENTWEB_MCP_NO_GPT = '1';
      if (Object.keys(env).length) t.env = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)]));
      t.startup_timeout_sec = MCP_STDIO_STARTUP_TIMEOUT_SEC;
      t.tool_timeout_sec = 1800;
    } else if (entry.url) {
      t.url = String(entry.url);
      if (entry.headers && typeof entry.headers === 'object' && Object.keys(entry.headers).length) t.http_headers = Object.fromEntries(Object.entries(entry.headers).map(([k, v]) => [k, String(v)]));
      t.startup_timeout_sec = MCP_HTTP_STARTUP_TIMEOUT_SEC;
      t.tool_timeout_sec = 600;
    } else continue;
    lines.push('', `[mcp_servers.${tomlKey(name)}]`);
    for (const [k, v] of Object.entries(t)) lines.push(`${k} = ${tomlValue(v)}`);
    names.push(name);
  }
  lines.push(MANAGED_END);
  return { text: lines.join('\n'), names };
}

// Rewrites the managed block when Claude's server list changed. Returns the
// server names written (or null when nothing could be read).
function syncMcp(home) {
  let servers;
  try {
    servers = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).mcpServers;
  } catch {
    return null;
  }
  if (!servers || typeof servers !== 'object') return null;
  const file = path.join(codexHome(home), 'config.toml');
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    // new file
  }
  const begin = text.indexOf(MANAGED_BEGIN);
  const end = text.indexOf(MANAGED_END);
  let outside = text;
  if (begin >= 0 && end > begin) outside = text.slice(0, begin) + text.slice(end + MANAGED_END.length);
  outside = outside.replace(/\n{3,}/g, '\n\n').trim();
  const block = mcpBlock(servers, userServers(outside));
  // TOML: top-level keys must come before the first table, so the block goes last.
  const next = `${outside ? `${outside}\n\n` : ''}${block.text}\n`;
  if (next !== text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, next, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  return block.names;
}

module.exports = {
  READ_ONLY_NOTE,
  EFFORTS,
  MODEL_RE,
  FALLBACK_MODELS,
  models,
  parseCatalog,
  loadCatalog,
  splitModel,
  ensureExecutable,
  findBin,
  codexHome,
  signedIn,
  authMode,
  workRules,
  buildArgs,
  parseLine,
  translator,
  friendlyError,
  isMissingSession,
  generatedImages,
  copyInto,
  mcpBlock,
  syncMcp,
  githubEnv,
  MANAGED_BEGIN,
  MANAGED_END,
};
