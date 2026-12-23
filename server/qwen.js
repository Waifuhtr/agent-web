'use strict';

// Optional OpenCode CLI engine (`opencode run --format json`) for custom or
// self-hosted OpenAI-compatible models (e.g. Qwen, vLLM, Ollama, Llama.cpp).
// Reads API keys from ~/.agentweb/secrets/opencode.env or process.env.

const fs = require('fs');
const os = require('os');
const path = require('path');

const MODELS = [{ value: '', displayName: 'Default', description: 'Default model configured in OpenCode' }];
const SESSION_RE = /^ses_[A-Za-z0-9]{8,64}$/;
const MCP_CHOICES = ['agentweb', 'playwright', 'github'];

function keyFile(home) {
  return path.join(home, '.agentweb', 'secrets', 'opencode.env');
}

function loadSecrets(home) {
  const out = {};
  let text = '';
  try {
    text = fs.readFileSync(keyFile(home), 'utf8');
  } catch {
    return out;
  }
  for (const raw of text.split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(raw);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

function hasKey(home) {
  const secrets = loadSecrets(home);
  return !!(secrets.LLAMA_API_KEY || secrets.OPENCODE_API_KEY || process.env.LLAMA_API_KEY || process.env.OPENCODE_API_KEY);
}

function findBin(envPath) {
  for (const dir of String(envPath || '').split(':')) {
    if (!dir) continue;
    const candidate = path.join(dir, 'opencode');
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // not found
    }
  }
  return null;
}

function localDir() {
  const base = process.env.AGENTWEB_LOCAL || path.join(os.tmpdir(), 'agentweb-local');
  const dir = path.join(base, 'opencode');
  for (const d of ['data', 'cache', 'primers']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  return dir;
}

function writePrimer(name, text) {
  const file = path.join(localDir(), 'primers', `${String(name).replace(/[^A-Za-z0-9._-]/g, '_') || 'chat'}.md`);
  fs.writeFileSync(file, text, { mode: 0o600 });
  return file;
}

function childEnv(baseEnv, home, { mcp = [], instructions = null } = {}) {
  const secrets = loadSecrets(home);
  const dir = localDir();
  const conf = { snapshot: false };
  const on = (Array.isArray(mcp) ? mcp : []).filter((m) => /^[A-Za-z0-9_-]{1,40}$/.test(m));
  if (on.length) conf.mcp = Object.fromEntries(on.map((m) => [m, { enabled: true }]));
  if (instructions) conf.instructions = [instructions];
  const env = { ...baseEnv, XDG_DATA_HOME: path.join(dir, 'data'), XDG_CACHE_HOME: path.join(dir, 'cache'), NO_COLOR: '1' };
  for (const [k, v] of Object.entries(secrets)) env[k] = v;
  env.AGENTWEB_MCP_NO_QWEN = '1';
  if (!env.GH_TOKEN && env.GITHUB_TOKEN) env.GH_TOKEN = env.GITHUB_TOKEN;
  env.OPENCODE_CONFIG_CONTENT = JSON.stringify(conf);
  return env;
}

function buildArgs({ sessionId, permissionMode, message }) {
  const args = ['run', '--format', 'json'];
  if (permissionMode === 'plan') args.push('--agent', 'plan');
  else args.push('--auto');
  if (sessionId && SESSION_RE.test(sessionId)) args.push('--session', sessionId);
  args.push('--', String(message).slice(0, 120000));
  return args;
}

function parseLine(line) {
  const s = line.trim();
  if (!s.startsWith('{')) return null;
  try {
    const ev = JSON.parse(s);
    return ev && typeof ev.type === 'string' ? ev : null;
  } catch {
    return null;
  }
}

function toolName(name) {
  const n = String(name || 'tool');
  const m = /^agentweb_(\w+)$/.exec(n);
  return m ? `mcp__agentweb__${m[1]}` : n;
}

function errorText(e) {
  if (!e) return 'Error';
  if (typeof e === 'string') return e;
  const d = e.data || {};
  return String(d.message || e.message || e.name || JSON.stringify(e)).slice(0, 2000);
}

function translator() {
  let sessionId = '';
  let failed = null;
  let sawText = false;
  const fn = (ev) => {
    const out = [];
    if (typeof ev.sessionID === 'string' && ev.sessionID && ev.sessionID !== sessionId) {
      sessionId = ev.sessionID;
      out.push({ type: 'init', session_id: sessionId, model: 'opencode' });
    }
    const part = ev.part || {};
    switch (ev.type) {
      case 'text': {
        const text = typeof part.text === 'string' ? part.text : '';
        if (text.trim()) {
          sawText = true;
          out.push({ type: 'message', role: 'assistant', content: text }, { type: 'text_break' });
        }
        break;
      }
      case 'reasoning': {
        const text = typeof part.text === 'string' ? part.text.trim() : '';
        if (text) out.push({ type: 'thinking', text });
        break;
      }
      case 'tool_use': {
        const st = part.state || {};
        const id = String(part.callID || part.id || `q${Date.now()}`);
        out.push({ type: 'tool_use', tool_id: id, tool_name: toolName(part.tool), parameters: st.input && typeof st.input === 'object' ? st.input : {} });
        const bad = st.status === 'error';
        out.push({ type: 'tool_result', tool_id: id, status: bad ? 'error' : 'success', output: typeof st.output === 'string' ? st.output : '', error: bad ? { message: String(st.error || 'Error') } : undefined });
        break;
      }
      case 'step_finish': {
        const t = part.tokens || {};
        const cache = t.cache || {};
        const input = Number(t.input) || 0;
        const read = Number(cache.read) || 0;
        const output = (Number(t.output) || 0) + (Number(t.reasoning) || 0);
        out.push({ type: 'usage', input, cacheRead: read, output, context: input + read + output });
        if (part.reason === 'length') out.push({ type: 'error', severity: 'warning', message: 'Model hit its output token limit. Reply "continue" or start a new conversation.' });
        break;
      }
      case 'error':
        failed = errorText(ev.error || part.error || ev);
        break;
      default:
        break;
    }
    return out;
  };
  fn.end = (code) => {
    const ok = !failed && code === 0;
    return [{ type: 'result', status: ok ? 'success' : 'error', session_id: sessionId || undefined, error: ok ? undefined : { message: failed || `OpenCode exited with code ${code}` }, empty: !sawText }];
  };
  return fn;
}

function friendlyError(message) {
  const m = String(message || '');
  if (/Loading model|503/i.test(m)) return 'Model server is still starting up (503). Try again in a moment.';
  if (/401|unauthor|api key/i.test(m)) return `OpenCode server rejected the API key. Check ~/.agentweb/secrets/opencode.env or OPENCODE_API_KEY. Details: ${m.slice(0, 300)}`;
  if (/ECONNREFUSED|ENOTFOUND|fetch failed|timeout|timed out/i.test(m)) return `Could not reach the OpenCode model server. Details: ${m.slice(0, 300)}`;
  if (/context|too long|exceed/i.test(m)) return `Context window full: start a new conversation or disable extra MCP servers. Details: ${m.slice(0, 300)}`;
  return `OpenCode error: ${m.slice(0, 1500)}`;
}

function isMissingSession(text) {
  return /session.{0,30}(not found|no such|unknown|missing)|NotFoundError/i.test(String(text || ''));
}

module.exports = { MODELS, MCP_CHOICES, SESSION_RE, keyFile, loadSecrets, hasKey, findBin, localDir, writePrimer, childEnv, buildArgs, parseLine, translator, friendlyError, isMissingSession };
