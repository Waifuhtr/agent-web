// Cross-project links between Agent Web sessions (each session = one folder in
// WORKSPACE_ROOT with its own chat in ~/.cc-web/chats/<name>/).
//  - Reading is file based (no server needed): another session's
//    .agentweb/MEMORY.md, HANDOFF.md, MAP.md lines, its conversation
//    (events.jsonl, archives) and a search over all of them.
//  - Shared memory: ~/.agentweb/SHARED.md, shown to every new conversation.
//  - Handing work to another session goes through the web server's internal
//    API (127.0.0.1, secret in a 0600 file): the message runs in that session
//    as if the user had typed it, marked with where it came from.
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');

const NAME_RE = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_HOPS = 3;
const MAX_SHARED_CHARS = 6000;
const MAX_SEND_CHARS = 20000;
const RELAY_FILE = process.env.AGENTWEB_RELAY_FILE || '/tmp/agentweb-relay/internal.json';

function home() {
  return process.env.HOME || os.homedir();
}
function chatsRoot() {
  return path.join(home(), '.cc-web', 'chats');
}
function sharedFile() {
  return path.join(home(), '.agentweb', 'SHARED.md');
}
function workspaceRoot(cwd) {
  return process.env.WORKSPACE_ROOT || path.dirname(cwd || process.cwd());
}

function readText(file, max) {
  try {
    const t = fs.readFileSync(file, 'utf8');
    return max && t.length > max ? `${t.slice(0, max)}\n… (devamı dosyada)` : t;
  } catch {
    return '';
  }
}
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}
function validName(name) {
  return typeof name === 'string' && NAME_RE.test(name);
}

// Every session folder (with a chat or project memory).
function listProjects(root) {
  let names;
  try {
    names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && validName(d.name)).map((d) => d.name);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    const dir = path.join(root, name);
    const chat = path.join(chatsRoot(), name);
    const hasMemory = fs.existsSync(path.join(dir, '.agentweb'));
    if (!hasMemory && !fs.existsSync(chat)) continue;
    const state = readJson(path.join(chat, 'state.json')) || {};
    const memory = readText(path.join(dir, '.agentweb', 'MEMORY.md'), 4000);
    const handoff = readText(path.join(dir, '.agentweb', 'HANDOFF.md'), 4000);
    const firstLine = (t) => (t.split('\n').map((l) => l.replace(/^[#\-\s*]+/, '').trim()).find((l) => l && !/^Proje hafızası|^Devir notu|^Project memory/i.test(l)) || '');
    out.push({
      name,
      title: typeof state.title === 'string' ? state.title.slice(0, 120) : '',
      lastActivity: Number(state.lastActivity) || 0,
      memory: firstLine(memory).slice(0, 160),
      handoff: firstLine(handoff).slice(0, 160),
    });
  }
  return out.sort((a, b) => b.lastActivity - a.lastActivity);
}

function eventsOf(name, archive) {
  const base = path.join(chatsRoot(), name);
  const file = archive ? path.join(base, 'archive', archive, 'events.jsonl') : path.join(base, 'events.jsonl');
  const out = [];
  for (const line of readText(file).split('\n')) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      /* yarım satır */
    }
  }
  return out;
}

function archivesOf(name) {
  const dir = path.join(chatsRoot(), name, 'archive');
  let ids = [];
  try {
    ids = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return ids
    .map((id) => ({ id, ...(readJson(path.join(dir, id, 'meta.json')) || {}) }))
    .map((m) => ({ id: m.id, title: String(m.title || '').slice(0, 120), endedAt: Number(m.endedAt) || 0, messages: Number(m.messages) || 0 }))
    .sort((a, b) => b.endedAt - a.endedAt);
}

// The conversation as plain "user / assistant" lines (no tool calls).
function transcript(events, { last = 20, maxChars = 1500 } = {}) {
  const msgs = [];
  for (const e of events) {
    if (e.t === 'user' && typeof e.text === 'string') msgs.push({ who: e.from ? `kullanıcı (${e.from} oturumundan)` : 'kullanıcı', text: e.text });
    else if (e.t === 'text' && typeof e.text === 'string' && !e.parent) msgs.push({ who: e.engine && e.engine !== 'claude' ? e.engine : 'asistan', text: e.text });
  }
  return msgs.slice(-last).map((m) => `[${m.who}] ${m.text.length > maxChars ? `${m.text.slice(0, maxChars)} …` : m.text}`).join('\n\n');
}

function mapLines(dir, query, limit = 60) {
  const text = readText(path.join(dir, '.agentweb', 'MAP.md'));
  if (!text) return '';
  const lines = text.split('\n');
  if (!query) return lines.slice(0, limit).join('\n');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return lines.filter((l) => words.every((w) => l.toLowerCase().includes(w))).slice(0, limit).join('\n');
}

function readProject(root, name, { what = 'summary', query = '', archive = '', last = 20 } = {}) {
  if (!validName(name)) throw new Error('Geçersiz proje adı.');
  const dir = path.join(root, name);
  if (!fs.existsSync(dir)) throw new Error(`"${name}" adında proje yok.`);
  const mem = () => readText(path.join(dir, '.agentweb', 'MEMORY.md'), 8000).trim() || '(MEMORY.md boş)';
  const hand = () => readText(path.join(dir, '.agentweb', 'HANDOFF.md'), 4000).trim() || '(HANDOFF.md yok)';
  switch (what) {
    case 'memory':
      return mem();
    case 'handoff':
      return hand();
    case 'map':
      return mapLines(dir, query) || (query ? `MAP.md'de "${query}" geçen satır yok.` : 'MAP.md yok.');
    case 'chat': {
      const t = transcript(eventsOf(name, archive || null), { last: Math.min(Math.max(Number(last) || 20, 1), 100) });
      return t || '(sohbet boş)';
    }
    case 'archives': {
      const list = archivesOf(name);
      return list.length ? list.map((a) => `${a.id}  ${new Date(a.endedAt).toISOString().slice(0, 16)}  ${a.messages} mesaj  ${a.title}`).join('\n') : '(eski sohbet yok)';
    }
    default: {
      const state = readJson(path.join(chatsRoot(), name, 'state.json')) || {};
      return [
        `# ${name}${state.title ? ` — ${state.title}` : ''}`,
        '',
        '## MEMORY.md',
        mem(),
        '',
        '## HANDOFF.md',
        hand(),
        '',
        '## Son mesajlar',
        transcript(eventsOf(name), { last: 6, maxChars: 600 }) || '(sohbet boş)',
      ].join('\n');
    }
  }
}

// Search memories, handoffs, map lines and conversations of every project.
function searchProjects(root, query, { limit = 40, includeArchives = true } = {}) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) throw new Error('Aranacak kelime gerekli.');
  const hit = (s) => {
    const l = s.toLowerCase();
    return words.every((w) => l.includes(w));
  };
  const snip = (s) => {
    const l = s.toLowerCase();
    const i = Math.max(0, l.indexOf(words[0]) - 80);
    return s.slice(i, i + 240).replace(/\s+/g, ' ');
  };
  const out = [];
  for (const p of listProjects(root)) {
    const dir = path.join(root, p.name);
    for (const f of ['MEMORY.md', 'HANDOFF.md']) {
      for (const line of readText(path.join(dir, '.agentweb', f)).split('\n')) if (line && hit(line)) out.push(`${p.name} · ${f}: ${snip(line)}`);
    }
    for (const line of mapLines(dir, query, 5).split('\n')) if (line) out.push(`${p.name} · MAP: ${line.slice(0, 240)}`);
    const sources = [{ id: null, label: 'sohbet' }];
    if (includeArchives) for (const a of archivesOf(p.name).slice(0, 30)) sources.push({ id: a.id, label: `arşiv ${a.id}` });
    for (const src of sources) {
      for (const e of eventsOf(p.name, src.id)) {
        if ((e.t === 'user' || (e.t === 'text' && !e.parent)) && typeof e.text === 'string' && hit(e.text)) {
          out.push(`${p.name} · ${src.label} · ${e.t === 'user' ? 'kullanıcı' : 'asistan'}: ${snip(e.text)}`);
        }
      }
    }
    if (out.length >= limit * 3) break;
  }
  const shared = readText(sharedFile());
  for (const line of shared.split('\n')) if (line && hit(line)) out.unshift(`ORTAK HAFIZA: ${line.slice(0, 240)}`);
  return out.slice(0, limit);
}

// The answer a session gave to one message (found by its uuid).
function replyTo(name, uuid) {
  const events = eventsOf(name);
  const at = events.findIndex((e) => e.t === 'user' && e.uuid === uuid);
  if (at < 0) return { found: false };
  const texts = [];
  let done = false;
  let ok = true;
  let started = false;
  for (const e of events.slice(at + 1)) {
    if (e.t === 'user' && e.uuid !== uuid) break;
    if (e.t === 'text' && !e.parent && typeof e.text === 'string') texts.push(e.text);
    if (e.t === 'error' && e.message) {
      texts.push(`⚠️ ${e.message}`);
      // The engine could not even start: no answer will come.
      if (!started) {
        done = true;
        ok = false;
        break;
      }
    }
    if (e.t === 'tool' || e.t === 'text' || e.t === 'thinking') started = true;
    if (e.t === 'result') {
      done = true;
      ok = e.ok !== false;
      break;
    }
  }
  return { found: true, done, ok, text: texts.join('\n\n') };
}

// ---- shared memory ----

function readShared(max = MAX_SHARED_CHARS) {
  return readText(sharedFile(), max).trim();
}

function addShared(note, from) {
  const clean = String(note || '').replace(/\r/g, '').trim();
  if (!clean) throw new Error('Not boş.');
  if (clean.length > 600) throw new Error('Not çok uzun (en çok 600 karakter); kısa ve kalıcı bilgi yaz.');
  const file = sharedFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let text = readText(file);
  if (!text.trim()) text = '# Ortak hafıza (tüm projeler)\n\n';
  const day = new Date().toISOString().slice(0, 10);
  text = `${text.replace(/\n*$/, '\n')}- ${clean.replace(/\n+/g, ' ')} (${from || '?'}, ${day})\n`;
  if (text.length > MAX_SHARED_CHARS * 2) throw new Error('Ortak hafıza dolu: eski satırları "replace" ile temizle.');
  fs.writeFileSync(file, text);
  return text;
}

function replaceShared(text) {
  const clean = String(text || '').replace(/\r/g, '');
  if (clean.length > MAX_SHARED_CHARS * 2) throw new Error('Çok uzun.');
  const file = sharedFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, clean.endsWith('\n') ? clean : `${clean}\n`);
}

// ---- relay (web server side) ----

function startRelayServer({ handler, logger = console, file = RELAY_FILE } = {}) {
  const secret = crypto.randomBytes(24).toString('hex');
  const server = http.createServer((req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const given = String(req.headers['x-relay-secret'] || '');
    if (given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return reply(401, { error: 'yetkisiz' });
    if (req.method !== 'POST' || req.url !== '/relay/send') return reply(404, { error: 'yok' });
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > MAX_SEND_CHARS * 2) req.destroy();
    });
    req.on('end', async () => {
      try {
        reply(200, await handler(JSON.parse(body || '{}')));
      } catch (err) {
        reply(400, { error: err && err.message ? err.message : String(err) });
      }
    });
  });
  server.listen(0, '127.0.0.1', () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify({ port: server.address().port, secret }), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (err) {
      logger.error(`[relay] internal.json yazılamadı: ${err.message}`);
    }
  });
  server.on('error', (err) => logger.error(`[relay] ${err.message}`));
  return server;
}

// ---- relay (MCP side) ----

function relaySend(payload, file = RELAY_FILE) {
  const info = readJson(file);
  if (!info || !info.port || !info.secret) return Promise.reject(new Error('Agent Web sunucusuna ulaşılamadı (iç API dosyası yok).'));
  const body = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: info.port, path: '/relay/send', method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Relay-Secret': info.secret, 'Content-Length': Buffer.byteLength(body) }, timeout: 15000 },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let parsed = {};
          try {
            parsed = JSON.parse(data);
          } catch {
            /* */
          }
          if (res.statusCode !== 200) reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
          else resolve(parsed);
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('zaman aşımı')));
    req.on('error', reject);
    req.end(body);
  });
}

module.exports = {
  NAME_RE,
  MAX_HOPS,
  MAX_SEND_CHARS,
  validName,
  workspaceRoot,
  sharedFile,
  listProjects,
  readProject,
  searchProjects,
  archivesOf,
  replyTo,
  readShared,
  addShared,
  replaceShared,
  startRelayServer,
  relaySend,
};
