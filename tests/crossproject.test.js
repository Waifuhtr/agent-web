'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xp-'));
const HOME = path.join(tmp, 'home');
const WS = path.join(tmp, 'ws');
process.env.HOME = HOME;
process.env.WORKSPACE_ROOT = WS;
const RELAY = path.join(tmp, 'relay', 'internal.json');

const xp = require('../server/crossproject');

function makeProject(name, { memory = '', handoff = '', map = '', events = [], archive = null } = {}) {
  const dir = path.join(WS, name, '.agentweb');
  fs.mkdirSync(dir, { recursive: true });
  if (memory) fs.writeFileSync(path.join(dir, 'MEMORY.md'), memory);
  if (handoff) fs.writeFileSync(path.join(dir, 'HANDOFF.md'), handoff);
  if (map) fs.writeFileSync(path.join(dir, 'MAP.md'), map);
  const chat = path.join(HOME, '.cc-web', 'chats', name);
  fs.mkdirSync(chat, { recursive: true });
  fs.writeFileSync(path.join(chat, 'state.json'), JSON.stringify({ title: `${name} sohbeti`, lastActivity: Date.now() }));
  fs.writeFileSync(path.join(chat, 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  if (archive) {
    const a = path.join(chat, 'archive', archive.id);
    fs.mkdirSync(a, { recursive: true });
    fs.writeFileSync(path.join(a, 'meta.json'), JSON.stringify({ title: archive.title, endedAt: 5, messages: 2 }));
    fs.writeFileSync(path.join(a, 'events.jsonl'), archive.events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  }
}

makeProject('Alfa', {
  memory: '# Proje hafızası\n- Manga indirici, Python\n- MangaDex API anahtarsız çalışır\n',
  handoff: '# Devir notu\n- Mangadot desteği yarım\n',
  map: 'src/dl.py [40 satır]\n  src/dl.py:3 download\nsrc/ui.py [10 satır]\n',
  events: [
    { t: 'user', text: 'mangadot çalışmıyor', uuid: 'u1', seq: 1 },
    { t: 'tool', name: 'Bash', seq: 2 },
    { t: 'text', text: 'Cloudflare engelliyor.', parent: null, seq: 3 },
    { t: 'result', ok: true, seq: 4 },
    { t: 'user', text: 'devam', uuid: 'u2', seq: 5 },
    { t: 'text', text: 'yarım cevap', parent: null, seq: 6 },
  ],
  archive: { id: '1-abc', title: 'eski', events: [{ t: 'user', text: 'kotlin portu nasıl', uuid: 'a1' }] },
});
makeProject('Beta', { memory: '- Roblox oyunu\n' });

test('listProjects: projects with title and first memory/handoff line', () => {
  const list = xp.listProjects(WS);
  assert.deepStrictEqual(list.map((p) => p.name).sort(), ['Alfa', 'Beta']);
  const a = list.find((p) => p.name === 'Alfa');
  assert.strictEqual(a.title, 'Alfa sohbeti');
  assert.strictEqual(a.memory, 'Manga indirici, Python');
  assert.strictEqual(a.handoff, 'Mangadot desteği yarım');
});

test('readProject: summary, map query, chat, archives, bad names', () => {
  const sum = xp.readProject(WS, 'Alfa');
  assert.match(sum, /MangaDex API/);
  assert.match(sum, /Cloudflare engelliyor/);
  assert.doesNotMatch(sum, /Bash/);
  assert.strictEqual(xp.readProject(WS, 'Alfa', { what: 'map', query: 'download' }), '  src/dl.py:3 download');
  assert.match(xp.readProject(WS, 'Alfa', { what: 'archives' }), /1-abc/);
  assert.match(xp.readProject(WS, 'Alfa', { what: 'chat', archive: '1-abc' }), /kotlin portu/);
  assert.throws(() => xp.readProject(WS, '../etc'), /Geçersiz/);
  assert.throws(() => xp.readProject(WS, 'Yok'), /proje yok/);
});

test('searchProjects: memory, map, chats and archives', () => {
  assert.ok(xp.searchProjects(WS, 'mangadex').some((l) => l.startsWith('Alfa · MEMORY.md')));
  assert.ok(xp.searchProjects(WS, 'kotlin').some((l) => l.includes('arşiv 1-abc')));
  assert.ok(!xp.searchProjects(WS, 'kotlin', { includeArchives: false }).length);
  assert.ok(xp.searchProjects(WS, 'cloudflare').some((l) => l.includes('asistan')));
});

test('replyTo: finished and running answers', () => {
  assert.deepStrictEqual(xp.replyTo('Alfa', 'u1'), { found: true, done: true, ok: true, text: 'Cloudflare engelliyor.' });
  const r = xp.replyTo('Alfa', 'u2');
  assert.strictEqual(r.done, false);
  assert.strictEqual(r.text, 'yarım cevap');
  assert.strictEqual(xp.replyTo('Alfa', 'nope').found, false);
});

test('shared memory: add, read, length limit', () => {
  xp.addShared('Kullanıcı Türkçe yazar', 'Alfa');
  assert.match(xp.readShared(), /Kullanıcı Türkçe yazar \(Alfa, \d{4}-/);
  assert.throws(() => xp.addShared('x'.repeat(700), 'Alfa'), /uzun/);
  assert.ok(xp.searchProjects(WS, 'türkçe')[0].startsWith('ORTAK HAFIZA'));
});

test('relay server: secret required, handler result returned', async () => {
  const got = [];
  const server = xp.startRelayServer({ file: RELAY, handler: async (m) => (got.push(m), { uuid: 'x1', hop: 1 }) });
  for (let i = 0; i < 50 && !fs.existsSync(RELAY); i++) await new Promise((r) => setTimeout(r, 20));
  const res = await xp.relaySend({ from: 'Alfa', to: 'Beta', text: 'selam' }, RELAY);
  assert.deepStrictEqual(res, { uuid: 'x1', hop: 1 });
  assert.deepStrictEqual(got, [{ from: 'Alfa', to: 'Beta', text: 'selam' }]);
  const info = JSON.parse(fs.readFileSync(RELAY, 'utf8'));
  const bad = path.join(tmp, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ port: info.port, secret: 'x'.repeat(info.secret.length) }));
  await assert.rejects(xp.relaySend({}, bad), /yetkisiz/);
  server.close();
});

test('ChatManager.relay: checks names, self, hop limit and marks the message', () => {
  const { ChatManager } = require('../server/chat');
  const mgr = new ChatManager({ home: HOME, workspaceRoot: WS, childEnv: {}, ensureWorkspace: () => {} });
  const calls = [];
  const fake = (name, hop, running) => ({
    name,
    running,
    currentHop: () => hop,
    relay: (m) => (calls.push({ name, ...m }), 'uuid-' + name),
    notify: () => {},
  });
  mgr.sessions.set('Alfa', fake('Alfa', 0, true));
  mgr.sessions.set('Beta', fake('Beta', 0, false));
  assert.deepStrictEqual(mgr.relay({ from: 'Alfa', to: 'Beta', text: 'iş' }), { uuid: 'uuid-Beta', to: 'Beta', hop: 1, running: false });
  assert.deepStrictEqual(calls[0], { name: 'Beta', from: 'Alfa', text: 'iş', hop: 1 });
  assert.throws(() => mgr.relay({ from: 'Alfa', to: 'Alfa', text: 'x' }), /kendine/);
  assert.throws(() => mgr.relay({ from: 'Alfa', to: 'Yok', text: 'x' }), /proje yok/);
  assert.throws(() => mgr.relay({ from: 'Alfa', to: 'Beta', text: '  ' }), /boş/);
  mgr.sessions.set('Alfa', fake('Alfa', xp.MAX_HOPS, true));
  assert.throws(() => mgr.relay({ from: 'Alfa', to: 'Beta', text: 'x' }), /zinciri/);
});

test('replyTo: a start failure ends the wait', () => {
  makeProject('Gama', { events: [{ t: 'user', text: 'x', uuid: 'g1' }, { t: 'error', message: 'başlatılamadı' }] });
  assert.deepStrictEqual(xp.replyTo('Gama', 'g1'), { found: true, done: true, ok: false, text: '⚠️ başlatılamadı' });
});
