const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer } = require('ws');

const auth = require('./auth');
const { SessionManager, isValidName } = require('./sessions');
const { ChatManager, eventsToMarkdown } = require('./chat');
const workspace = require('./workspace');
const skills = require('./skills');
const { PushManager } = require('./push');
const memory = require('./memory');
const { Background } = require('./background');

const PORT = parseInt(process.env.PORT || '7860', 10);
const HOME = process.env.HOME || '/home/node';
const WORKSPACE_ROOT = process.env.WORKSPACE_ROOT || path.join(HOME, 'workspace');
const META_FILE = path.join(HOME, '.cc-web-sessions.json');
const DEFAULT_SHELL_CMD = process.env.DEFAULT_SHELL_CMD || 'bash -l';
const NODE_MODULES = path.join(__dirname, '..', 'node_modules');
const STATE_DIR = path.join(HOME, '.cc-web');
const PROMPTS_FILE = path.join(STATE_DIR, 'prompts.json');
const STARTED_AT = Date.now();

if (!auth.APP_PASSWORD) {
  console.error('[fatal] APP_PASSWORD environment variable is not set. Refusing to start.');
  process.exit(1);
}

// Keep web-UI auth secrets out of child shells and agent subprocesses.
const baseEnv = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'agent-web/2.0' };
delete baseEnv.APP_PASSWORD;
delete baseEnv.SESSION_SECRET;
delete baseEnv.SPACE_SIGNING_SECRET;

const childEnv = { ...baseEnv };

const sessionManager = new SessionManager({
  workspaceRoot: WORKSPACE_ROOT,
  metaFile: META_FILE,
  defaultShellCmd: DEFAULT_SHELL_CMD,
  env: childEnv,
});

const publicUrl = process.env.AGENTWEB_PUBLIC_URL || '';
const spaceHost = process.env.SPACE_HOST || '';
const push = new PushManager({ home: HOME, subject: spaceHost ? `https://${spaceHost}` : 'mailto:agentweb@example.invalid' });

const chatManager = new ChatManager({
  home: HOME,
  workspaceRoot: WORKSPACE_ROOT,
  childEnv,
  ensureWorkspace: (name) => sessionManager.ensureWorkspace(name),
  persistent: process.env.AGENTWEB_PERSISTENT === '1',
  publicUrl,
  spaceHost,
  push,
});

const background = new Background({ home: HOME });

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function oauthPage(result) {
  const title = result.ok ? 'Sign-in complete' : 'Sign-in could not be completed';
  const parts = [];
  if (result.ok) {
    parts.push(`<p>Connected to MCP server <b>${escapeHtml(result.server)}</b> and refreshed its session.</p>`);
    parts.push('<p>If this tab does not close automatically, you can close it and return to Agent Web.</p>');
  } else {
    parts.push(`<p class="err">${escapeHtml(result.error || 'Unknown error.')}</p>`);
    if (result.unknown) {
      parts.push(
        '<p>Open the model menu → <b>MCP servers</b> in Agent Web and tap <b>Sign in</b> again. ' +
          'If sign-in is still waiting, you can also copy this page URL and paste it there.</p>'
      );
    }
  }
  const close = result.ok ? '<script src="/oauth-close.js"></script>' : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>body{margin:0;background:#0d1117;color:#c9d1d9;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:520px;margin:12vh auto 0;padding:0 20px}h1{font-size:22px;color:#f0f6fc}.err{color:#ff7b72;overflow-wrap:anywhere}
a{display:inline-block;margin-top:8px;padding:10px 16px;border-radius:10px;background:#238636;color:#fff;text-decoration:none;font-weight:600}</style>
</head><body><main><h1>${title}</h1>${parts.join('')}<p><a href="/">Back to Agent Web</a></p></main>${close}</body></html>`;
}

const VENDOR_FILES = {
  'marked.js': 'marked/lib/marked.umd.js',
  'purify.js': 'dompurify/dist/purify.js',
  'highlight.js': '@highlightjs/cdn-assets/highlight.min.js',
  'highlight.css': '@highlightjs/cdn-assets/styles/github-dark.min.css',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "connect-src 'self' ws: wss: blob: data:",
  "font-src 'self' data:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://huggingface.co",
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
}

function htmlHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Cache-Control', 'no-cache');
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);
app.use(securityHeaders);

// Liveness for Docker HEALTHCHECK (no secrets, no login).
app.get('/healthz', (req, res) => {
  res.json({ ok: true, uptime: Math.round((Date.now() - STARTED_AT) / 1000) });
});

app.use('/vendor/xterm', express.static(path.join(NODE_MODULES, '@xterm', 'xterm')));
app.use('/vendor/xterm-addon-fit', express.static(path.join(NODE_MODULES, '@xterm', 'addon-fit')));
app.get('/vendor/lib/:file', (req, res) => {
  const rel = VENDOR_FILES[req.params.file];
  if (!rel) return res.sendStatus(404);
  res.sendFile(path.join(NODE_MODULES, rel));
});
app.use(
  express.static(path.join(__dirname, '..', 'public'), {
    setHeaders: (res, file) => {
      if (file.endsWith('.html')) htmlHeaders(res);
      if (file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

// Chat attachments stream directly to disk before the JSON parser.
app.post('/api/upload/:name', auth.requireAuth, async (req, res) => {
  const { name } = req.params;
  if (!isValidName(name)) {
    return res.status(400).json({ error: 'Invalid session name' });
  }
  let fileName = '';
  try {
    fileName = decodeURIComponent(req.get('X-File-Name') || '');
  } catch {
    fileName = '';
  }
  try {
    res.json(await chatManager.upload(name, req, fileName, req.get('X-File-Type') || ''));
  } catch (err) {
    if (!err.status) console.error('[upload]', err.message);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not save file.' });
  }
});

// Files panel upload: raw body into a workspace folder.
app.post('/api/fs/:name/upload', auth.requireAuth, async (req, res) => {
  const { name } = req.params;
  if (!isValidName(name)) return res.status(400).json({ error: 'Invalid session name' });
  let fileName = '';
  try {
    fileName = decodeURIComponent(req.get('X-File-Name') || '');
  } catch {
    fileName = '';
  }
  try {
    const root = sessionManager.ensureWorkspace(name);
    res.json(await workspace.upload(root, String(req.query.path || ''), fileName, req));
  } catch (err) {
    sendError(res, err);
  }
});

// Custom chat background picture (raw body, before JSON parser).
app.post('/api/background', auth.requireAuth, async (req, res) => {
  try {
    const info = await background.upload(req);
    chatManager.setBackgroundVersion(info ? info.ver : 0);
    res.json({ ok: true, ver: info ? info.ver : 0 });
  } catch (err) {
    sendError(res, err);
  }
});

app.use(express.json({ limit: '4mb' }));

function sendError(res, err) {
  if (!err.status) console.error('[api]', err.message);
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.status(err.status || 500).json({ error: err.status ? err.message : `Error: ${err.message}` });
}

const route = (fn) => (req, res) => {
  Promise.resolve()
    .then(() => fn(req, res))
    .then((out) => {
      if (out !== undefined && !res.headersSent) res.json(out);
    })
    .catch((err) => sendError(res, err));
};

function sessionRoot(name) {
  if (!isValidName(name)) throw Object.assign(new Error('Invalid session name'), { status: 400 });
  return sessionManager.ensureWorkspace(name);
}

app.post('/api/login', async (req, res) => {
  const wait = auth.loginWait(req);
  if (wait > 0) {
    res.setHeader('Retry-After', String(Math.ceil(wait / 1000)));
    return res.status(429).json({ error: 'too many attempts', retryAfter: Math.ceil(wait / 1000) });
  }
  const { password } = req.body || {};
  if (!auth.checkPassword(password)) {
    auth.recordFailure(req);
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 400));
    return res.status(401).json({ error: 'wrong password' });
  }
  auth.recordSuccess(req);
  auth.setAuthCookie(res);
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  auth.clearAuthCookie(res);
  res.json({ ok: true });
});

// OAuth callback for remote MCP servers started from the UI.
app.get('/oauth/callback', async (req, res) => {
  const url = req.originalUrl || '';
  const at = url.indexOf('?');
  let result;
  try {
    result = await chatManager.completeOAuth(req.query, at >= 0 ? url.slice(at) : '');
  } catch (err) {
    result = { ok: false, error: err.message };
  }
  res.set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  res.status(result.ok ? 200 : 400).type('html').send(oauthPage(result));
});

app.use('/api', auth.requireAuth);

app.post('/api/logout-all', (req, res) => {
  auth.logoutEverywhere();
  auth.clearAuthCookie(res);
  res.json({ ok: true });
});

// ---- sessions ----

function sessionPreview(name) {
  const state = readJson(path.join(STATE_DIR, 'chats', name, 'state.json'), null) || {};
  return {
    chatTitle: typeof state.title === 'string' ? state.title : '',
    lastActivity: Number(state.lastActivity) || 0,
  };
}

app.get('/api/sessions', (req, res) => {
  res.json(sessionManager.list().map((s) => ({ ...s, ...sessionPreview(s.name), running: chatManager.isRunning(s.name) })));
});

app.post('/api/sessions', (req, res) => {
  const name = String((req.body || {}).name || '').trim();
  if (!isValidName(name)) {
    return res.status(400).json({ error: 'Invalid name (letters, digits, - and _, max 32 chars)' });
  }
  sessionManager.ensureWorkspace(name);
  sessionManager.touch(name);
  res.json({ ok: true, name });
});

app.patch(
  '/api/sessions/:name',
  route((req) => {
    const { name } = req.params;
    if (!isValidName(name)) throw Object.assign(new Error('Invalid session name'), { status: 400 });
    sessionManager.setTitle(name, String((req.body || {}).title || ''));
    return { ok: true };
  })
);

app.get('/api/terminal-text/:name', (req, res) => {
  const { name } = req.params;
  if (!isValidName(name)) return res.status(400).json({ error: 'Invalid session name' });
  const text = sessionManager.captureText(name);
  if (text === null) return res.status(404).json({ error: 'Terminal is not open.' });
  res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.send(text);
});

app.delete('/api/upload/:name/:id', (req, res) => {
  res.json({ ok: chatManager.deleteUpload(req.params.name, req.params.id) });
});

app.get('/api/media/:name/:file', (req, res) => {
  const file = chatManager.mediaPath(req.params.name, req.params.file);
  if (!file) return res.sendStatus(404);
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.sendFile(file);
});

app.get('/api/files/:name/:id', (req, res) => {
  const file = chatManager.sharedFile(req.params.name, req.params.id);
  if (!file) return res.sendStatus(404);
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-cache',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  if (req.query.view === '1') {
    if (!file.text) return res.sendStatus(415);
    res.type('text/plain; charset=utf-8');
    res.set('Content-Disposition', 'inline');
    return res.sendFile(file.abs);
  }
  res.attachment(file.name);
  res.type('application/octet-stream');
  res.sendFile(file.abs);
});

app.delete('/api/sessions/:name', (req, res) => {
  const { name } = req.params;
  if (!isValidName(name)) {
    return res.status(400).json({ error: 'Invalid session name' });
  }
  sessionManager.killTmux(name);
  chatManager.dispose(name);
  sessionManager.remove(name);
  res.json({ ok: true });
});

// ---- conversations (archive) ----

app.get(
  '/api/chats/:name',
  route((req) => {
    sessionRoot(req.params.name);
    return chatManager.archives(req.params.name);
  })
);

app.get(
  '/api/chats/:name/current/export',
  route((req, res) => {
    sessionRoot(req.params.name);
    const session = chatManager.get(req.params.name);
    const md = eventsToMarkdown(session.events, session.state.title || req.params.name);
    res.attachment(`${req.params.name}-chat.md`);
    res.type('text/markdown; charset=utf-8');
    res.send(md);
  })
);

app.get(
  '/api/chats/:name/:id',
  route((req) => {
    sessionRoot(req.params.name);
    const found = chatManager.archive(req.params.name, req.params.id);
    if (!found) throw Object.assign(new Error('Conversation not found.'), { status: 404 });
    return { meta: { id: found.meta.id, title: found.meta.title, createdAt: found.meta.createdAt, endedAt: found.meta.endedAt, canResume: !!found.meta.sessionId }, events: found.events };
  })
);

app.get(
  '/api/chats/:name/:id/export',
  route((req, res) => {
    sessionRoot(req.params.name);
    const found = chatManager.archive(req.params.name, req.params.id);
    if (!found) throw Object.assign(new Error('Conversation not found.'), { status: 404 });
    res.attachment(`${req.params.name}-${req.params.id}.md`);
    res.type('text/markdown; charset=utf-8');
    res.send(eventsToMarkdown(found.events, found.meta.title));
  })
);

app.post(
  '/api/chats/:name/:id/restore',
  route((req) => {
    sessionRoot(req.params.name);
    chatManager.restoreArchive(req.params.name, req.params.id);
    return { ok: true };
  })
);

app.delete(
  '/api/chats/:name/:id',
  route((req) => {
    sessionRoot(req.params.name);
    return { ok: chatManager.deleteArchive(req.params.name, req.params.id) };
  })
);

// ---- preferences, usage, system ----

app.get('/api/prefs', (req, res) => res.json(chatManager.prefs));
app.post(
  '/api/prefs',
  route((req) => chatManager.setPrefs(req.body || {}))
);

function scanUsage(file, add) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split('\n')) {
    if (!line.includes('"t":"result"')) continue;
    try {
      const e = JSON.parse(line);
      if (e.usage) add(e);
    } catch {
      // partial line
    }
  }
}

app.get(
  '/api/usage',
  route(() => {
    const root = path.join(STATE_DIR, 'chats');
    const sessions = {};
    const days = {};
    const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
    let names = [];
    try {
      names = fs.readdirSync(root).filter(isValidName);
    } catch {
      names = [];
    }
    for (const name of names) {
      const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0, cacheMisses: 0 };
      const add = (e) => {
        const u = e.usage;
        totals.input += u.input || 0;
        totals.output += u.output || 0;
        totals.cacheRead += u.cacheRead || 0;
        totals.cacheWrite += u.cacheWrite || 0;
        totals.turns += 1;
        if ((u.cacheWrite || 0) > 100000) totals.cacheMisses += 1;
        if (e.ts && e.ts >= cutoff) {
          const day = new Date(e.ts).toISOString().slice(0, 10);
          const d = days[day] || (days[day] = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 });
          d.input += u.input || 0;
          d.output += u.output || 0;
          d.cacheRead += u.cacheRead || 0;
          d.cacheWrite += u.cacheWrite || 0;
          d.turns += 1;
        }
      };
      scanUsage(path.join(root, name, 'events.jsonl'), add);
      let archives = [];
      try {
        archives = fs.readdirSync(path.join(root, name, 'archive'));
      } catch {
        archives = [];
      }
      for (const id of archives) scanUsage(path.join(root, name, 'archive', id, 'events.jsonl'), add);
      if (totals.turns) sessions[name] = totals;
    }
    return { sessions, days };
  })
);

app.get(
  '/api/system',
  route(() => {
    const restore = readJson(path.join(STATE_DIR, 'restore-status.json'), null);
    const sdkVersion = readJson(path.join(NODE_MODULES, '@anthropic-ai', 'claude-agent-sdk', 'package.json'), {}).version || '';
    return {
      uptime: Math.round((Date.now() - STARTED_AT) / 1000),
      persistent: process.env.AGENTWEB_PERSISTENT === '1',
      home: HOME,
      workspaceRoot: WORKSPACE_ROOT,
      memory: { rss: process.memoryUsage().rss, free: require('os').freemem(), total: require('os').totalmem() },
      load: require('os').loadavg(),
      sdkVersion,
      node: process.version,
      running: chatManager.allSessions().filter((s) => s.run).map((s) => s.name),
      restore,
      gemini: chatManager.geminiStatus(),
      push: { available: push.available, subscriptions: push.data.subs.length },
    };
  })
);

// ---- saved prompts ----

app.get('/api/prompts', (req, res) => res.json(readJson(PROMPTS_FILE, [])));
app.post(
  '/api/prompts',
  route((req) => {
    const { title, text, id } = req.body || {};
    const t = String(text || '').trim();
    if (!t) throw Object.assign(new Error('Prompt text is empty.'), { status: 400 });
    const list = readJson(PROMPTS_FILE, []);
    const entry = {
      id: typeof id === 'string' && /^[a-f0-9]{12}$/.test(id) ? id : crypto.randomBytes(6).toString('hex'),
      title: String(title || t.split('\n')[0]).slice(0, 80),
      text: t.slice(0, 20000),
    };
    const i = list.findIndex((p) => p.id === entry.id);
    if (i >= 0) list[i] = entry;
    else list.unshift(entry);
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(PROMPTS_FILE, JSON.stringify(list.slice(0, 200), null, 1));
    return list;
  })
);
app.delete(
  '/api/prompts/:id',
  route((req) => {
    const list = readJson(PROMPTS_FILE, []).filter((p) => p.id !== req.params.id);
    fs.writeFileSync(PROMPTS_FILE, JSON.stringify(list, null, 1));
    return list;
  })
);

// ---- files panel ----

app.get(
  '/api/fs/:name/list',
  route((req) => workspace.list(sessionRoot(req.params.name), String(req.query.path || '')))
);
app.get(
  '/api/fs/:name/view',
  route((req) => workspace.view(sessionRoot(req.params.name), String(req.query.path || '')))
);
app.get(
  '/api/fs/:name/raw',
  route(async (req, res) => {
    const file = await workspace.rawFile(sessionRoot(req.params.name), String(req.query.path || ''));
    res.set({ 'Cache-Control': 'private, no-cache', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    if (req.query.download === '1' || (!file.image && !file.audio)) {
      res.attachment(file.name);
      res.type('application/octet-stream');
    } else {
      res.type(file.image || file.audio);
    }
    res.sendFile(file.abs);
  })
);
app.put(
  '/api/fs/:name/save',
  route((req) => {
    const { path: rel, text, mtime } = req.body || {};
    return workspace.save(sessionRoot(req.params.name), String(rel || ''), text, mtime);
  })
);
app.post(
  '/api/fs/:name/mkdir',
  route((req) => workspace.mkdir(sessionRoot(req.params.name), String((req.body || {}).path || '')))
);
app.post(
  '/api/fs/:name/rename',
  route((req) => workspace.rename(sessionRoot(req.params.name), String((req.body || {}).from || ''), String((req.body || {}).to || '')))
);
app.delete(
  '/api/fs/:name',
  route((req) => workspace.remove(sessionRoot(req.params.name), String(req.query.path || '')))
);
app.get(
  '/api/fs/:name/zip',
  route(async (req, res) => {
    await workspace.zipFolder(sessionRoot(req.params.name), String(req.query.path || ''), res);
  })
);

// ---- project memory & map ----

app.get(
  '/api/memory/:name',
  route((req) => {
    const root = sessionRoot(req.params.name);
    return { ...memory.readMemory(root), stats: memory.mapStats(root), mapAge: memory.mapAge(root) };
  })
);
app.get(
  '/api/tree/:name',
  route((req) => {
    const data = memory.treeData(sessionRoot(req.params.name));
    if (req.query.at && Number(req.query.at) === data.at) return { at: data.at, same: true };
    return data;
  })
);
app.post(
  '/api/memory/:name/map',
  route(async (req) => memory.refreshMap(sessionRoot(req.params.name)))
);
app.put(
  '/api/memory/:name/:file',
  route((req) => {
    const root = sessionRoot(req.params.name);
    const file = { memory: 'MEMORY.md', handoff: 'HANDOFF.md' }[req.params.file];
    if (!file) throw Object.assign(new Error('Unknown memory file.'), { status: 400 });
    memory.writeFile(root, file, String((req.body || {}).text || '').slice(0, 100000));
    return { ok: true };
  })
);

// ---- git panel ----

app.get(
  '/api/git/:name/repos',
  route((req) => workspace.repos(sessionRoot(req.params.name)))
);
app.get(
  '/api/git/:name/status',
  route((req) => workspace.status(sessionRoot(req.params.name), String(req.query.repo || '.'), childEnv))
);
app.get(
  '/api/git/:name/diff',
  route((req) => workspace.diff(sessionRoot(req.params.name), String(req.query.repo || '.'), String(req.query.file || ''), childEnv))
);
app.post(
  '/api/git/:name/commit',
  route((req) => {
    const { repo, message, files } = req.body || {};
    return workspace.commit(sessionRoot(req.params.name), String(repo || '.'), message, files, childEnv);
  })
);
app.post(
  '/api/git/:name/sync',
  route((req) => {
    const { repo, action } = req.body || {};
    return workspace.sync(sessionRoot(req.params.name), String(repo || '.'), String(action || ''), childEnv);
  })
);
app.post(
  '/api/git-identity',
  route((req) => workspace.setIdentity((req.body || {}).name, (req.body || {}).email, childEnv))
);

// ---- skills ----

function skillCwd(req) {
  const name = String(req.query.session || (req.body && req.body.session) || '');
  return isValidName(name) ? sessionManager.ensureWorkspace(name) : null;
}

app.get(
  '/api/skills',
  route(async (req) => ({ ...(await skills.list(HOME, skillCwd(req))), commands: chatManager.commands || [] }))
);
app.get(
  '/api/skills/:scope/:id',
  route((req) => skills.readContent(HOME, skillCwd(req), req.params.scope, req.params.id))
);
app.post(
  '/api/skills/install',
  route(async (req) => {
    const { url, scope, replace } = req.body || {};
    const cwd = skillCwd(req);
    if (scope === 'project' && !cwd) throw Object.assign(new Error('No session selected.'), { status: 400 });
    return skills.installFromGitHub(HOME, cwd, url, { scope: scope === 'project' ? 'project' : 'user', replace: !!replace, env: childEnv });
  })
);
app.delete(
  '/api/skills/:scope/:id',
  route((req) => skills.remove(HOME, skillCwd(req), req.params.scope, req.params.id))
);

// ---- MCP: add a remote (HTTPS) server ----

app.post(
  '/api/mcp/add-remote',
  route(async (req) => {
    const { name, url } = req.body || {};
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(String(name || ''))) throw Object.assign(new Error('Invalid server name.'), { status: 400 });
    let parsed;
    try {
      parsed = new URL(String(url || ''));
    } catch {
      parsed = null;
    }
    if (!parsed || parsed.protocol !== 'https:') throw Object.assign(new Error('A valid https:// URL is required.'), { status: 400 });
    const result = await chatManager.addRemoteMcp(String(name), parsed.href);
    if (!result.ok) throw Object.assign(new Error(result.error), { status: 400 });
    return result;
  })
);

// ---- custom chat background ----

app.get('/api/background/image', (req, res) => {
  const cur = background.current();
  if (!cur) return res.status(404).end();
  res.set({ 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff' });
  res.type(cur.type);
  res.sendFile(cur.file);
});
app.delete(
  '/api/background',
  route(() => {
    background.clear();
    chatManager.setBackgroundVersion(0);
    return { ok: true };
  })
);

// ---- push notifications ----

app.get('/api/push/key', (req, res) => res.json({ key: push.publicKey(), available: push.available }));
app.post(
  '/api/push/subscribe',
  route((req) => push.subscribe((req.body || {}).subscription, req.get('user-agent')))
);
app.post(
  '/api/push/unsubscribe',
  route((req) => push.unsubscribe(String((req.body || {}).endpoint || '')))
);
app.post(
  '/api/push/status',
  route((req) => ({ subscribed: push.has(String((req.body || {}).endpoint || '')) }))
);
app.post(
  '/api/push/test',
  route(async () => {
    push.last.clear();
    await push.send({ session: 'test', kind: 'test', title: 'Agent Web', body: 'Push notifications are working!' });
    return { ok: true };
  })
);

// ---- websockets ----

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

// Cross-project task relay (127.0.0.1 with shared secret).
require('./crossproject').startRelayServer({ handler: async (msg) => chatManager.relay(msg || {}) });

function allowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  let host;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const allowed = new Set(
    [req.headers.host, req.headers['x-forwarded-host'], spaceHost, publicUrl ? new URL(publicUrl).host : '']
      .filter(Boolean)
      .flatMap((h) => String(h).toLowerCase().split(','))
      .map((h) => h.trim())
  );
  return allowed.has(host);
}

server.on('upgrade', (req, socket, head) => {
  let pathname;
  try {
    pathname = new URL(req.url, 'http://placeholder').pathname;
  } catch {
    socket.destroy();
    return;
  }
  const match = pathname.match(/^\/ws\/(chat\/)?([A-Za-z0-9_-]{1,32})$/);
  if (!match || !auth.isAuthenticated(req)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  if (!allowedOrigin(req)) {
    console.warn(`[ws] rejected: origin=${req.headers.origin} host=${req.headers.host}`);
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  const isChat = !!match[1];
  const name = match[2];
  wss.handleUpgrade(req, socket, head, (ws) => {
    sessionManager.touch(name);
    if (isChat) chatManager.attach(ws, name, req.headers.origin);
    else attachTerminal(ws, name);
  });
});

function attachTerminal(ws, name) {
  const ptyProcess = sessionManager.spawnPty(name, 80, 24);

  ptyProcess.onData((data) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(data);
    }
  });

  ptyProcess.onExit(() => {
    if (ws.readyState === ws.OPEN) {
      ws.close();
    }
  });

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      ptyProcess.write(Buffer.from(data).toString('utf8'));
      return;
    }
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'resize' && msg.cols > 0 && msg.rows > 0) {
        ptyProcess.resize(msg.cols, msg.rows);
      } else if (msg.type === 'tmux' && typeof msg.action === 'string') {
        sessionManager.tmuxAction(name, msg.action);
      }
    } catch {
      // ignore non-JSON control messages
    }
  });

  ws.on('close', () => {
    try {
      ptyProcess.kill();
    } catch {
      // already closed
    }
  });

  ws.on('error', () => {
    try {
      ptyProcess.kill();
    } catch {
      // ignore
    }
  });
}

server.listen(PORT, () => {
  console.log(`[server] Agent Web listening on port ${PORT}`);
  console.log(`[server] HOME=${HOME} WORKSPACE_ROOT=${WORKSPACE_ROOT}`);
});
