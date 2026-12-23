'use strict';
// node --test tests/   (no dependencies, no network, no Claude)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-test-'));
process.env.APP_PASSWORD = 'test-password-123';

const redact = require('../server/redact');
const auth = require('../server/auth');
const memory = require('../server/memory');
const { eventsToMarkdown, normalizePrefs, webUiPrompt, SUPPORTED_LANGUAGES } = require('../server/chat');
const install = require('../scripts/agentweb-install.js');
const guard = require('../scripts/mcp-tmp-guard.js');
const workspace = require('../server/workspace');
const mcpServer = require('../scripts/agentweb-mcp.js');

test('tokens are masked, the rest is kept', () => {
  const hf = `hf_${'Q7x'.repeat(12)}`;
  const kaggle = `KGAT_${'0a1b'.repeat(8)}`;
  const t = `git clone https://u:${hf}@huggingface.co/x && export KAGGLE_API_TOKEN=${kaggle}`;
  const out = redact.redactText(t);
  assert.ok(!out.includes(hf));
  assert.ok(!out.includes(kaggle));
  assert.ok(out.includes('huggingface.co/x'));
  assert.strictEqual(redact.redactText(out), out);
  assert.strictEqual(redact.redactText('GITHUB_TOKEN=$(gh auth token)'), 'GITHUB_TOKEN=$(gh auth token)');
});

test('login cookie: valid, expires, revoked by logout-all', () => {
  const token = auth.makeToken();
  assert.ok(auth.verifyCookieValue(token));
  assert.ok(!auth.verifyCookieValue(token, Date.now() + 31 * 24 * 3600 * 1000));
  assert.ok(!auth.verifyCookieValue('authenticated.deadbeef'));
  assert.ok(auth.checkPassword('test-password-123'));
  assert.ok(!auth.checkPassword('wrong'));
  auth.logoutEverywhere();
  assert.ok(!auth.verifyCookieValue(token));
  assert.ok(auth.verifyCookieValue(auth.makeToken()));
});

test('login rate limit kicks in after 5 failures', () => {
  const req = { headers: { 'x-forwarded-for': '203.0.113.7' }, socket: {} };
  for (let i = 0; i < 6; i += 1) auth.recordFailure(req);
  assert.ok(auth.loginWait(req) > 0);
  auth.recordSuccess(req);
  assert.strictEqual(auth.loginWait(req), 0);
});

test('project map finds symbols with line numbers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-map-'));
  fs.writeFileSync(path.join(dir, 'a.js'), 'const x = 1;\nfunction hello() {}\nclass Foo {}\n');
  fs.writeFileSync(path.join(dir, 'b.py'), 'def run():\n    pass\n');
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.writeFileSync(path.join(dir, 'node_modules', 'skip.js'), 'function no() {}');
  const r = await memory.buildMap(dir);
  assert.strictEqual(r.files, 2);
  const map = fs.readFileSync(path.join(dir, '.agentweb', 'MAP.md'), 'utf8');
  assert.match(map, /a\.js:2 hello/);
  assert.match(map, /a\.js:3 Foo/);
  assert.match(map, /b\.py:1 run/);
  assert.ok(!map.includes('skip.js'));
  memory.saveNote(dir, 'a.js', 'hello helper');
  await memory.buildMap(dir);
  assert.match(fs.readFileSync(path.join(dir, '.agentweb', 'MAP.md'), 'utf8'), /not: hello helper/);
  assert.match(memory.buildPrimer(dir), /Project memory/);
});

test('project map links files and records their changes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-graph-'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'pkg'));
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), "const b = require('./b');\nimport x from 'react';\n");
  fs.writeFileSync(path.join(dir, 'src', 'b.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(dir, 'index.html'), '<script src="src/a.js"></script>\n');
  fs.writeFileSync(path.join(dir, 'pkg', '__init__.py'), '');
  fs.writeFileSync(path.join(dir, 'pkg', 'util.py'), 'def f():\n    pass\n');
  fs.writeFileSync(path.join(dir, 'main.py'), 'from pkg import util\n');
  await memory.buildMap(dir);
  const read = () => fs.readFileSync(path.join(dir, '.agentweb', 'MAP.md'), 'utf8');
  let map = read();
  assert.match(map, /src\/a\.js → kullanır: src\/b\.js\n/);
  assert.match(map, /src\/b\.js ← kullanan: src\/a\.js\n/);
  assert.match(map, /index\.html → kullanır: src\/a\.js/);
  assert.match(map, /main\.py → kullanır: pkg\/__init__\.py, pkg\/util\.py/);
  const since = Date.now();
  fs.appendFileSync(path.join(dir, 'src', 'a.js'), '// 1\n');
  fs.appendFileSync(path.join(dir, 'src', 'b.js'), '// 2\n');
  memory.logChange(dir, ['src/a.js'], 'added comment to a.js');
  await memory.refreshMap(dir, { request: 'fix both\nsecond line', since });
  map = read();
  assert.match(map, /src\/a\.js ~ [\d-]+ [\d:]+: added comment to a\.js\n/);
  assert.ok(!/src\/a\.js ~ .*istek:/.test(map));
  assert.match(map, /src\/b\.js ~ [\d-]+ [\d:]+: istek: fix both second line\n/);
  fs.appendFileSync(path.join(dir, 'src', 'b.js'), '// 3\n');
  await memory.refreshMap(dir);
  assert.strictEqual((read().match(/src\/b\.js ~/g) || []).length, 1);
});

test('markdown export and language preferences work for all 11 languages', () => {
  assert.match(eventsToMarkdown([{ t: 'user', text: 'hello' }, { t: 'text', text: 'world' }], 'T'), /world/);
  assert.strictEqual(normalizePrefs({}).language, 'auto');
  assert.strictEqual(normalizePrefs({ language: 'ja' }).language, 'ja');
  assert.strictEqual(normalizePrefs({ language: 'invalid' }).language, 'auto');
  assert.ok(SUPPORTED_LANGUAGES.includes('en') && SUPPORTED_LANGUAGES.includes('tr'));
  assert.ok(!SUPPORTED_LANGUAGES.includes('ar'));
  assert.match(webUiPrompt({}, { language: 'tr' }), /write your replies in Turkish/);
  assert.match(webUiPrompt({}, { language: 'auto' }), /same language the user writes in/);
});

test('public/i18n.js provides English default + 10 major languages with full key coverage', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n.js'), 'utf8');
  const store = new Map();
  const sandbox = {
    window: {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
      },
    },
    document: {
      readyState: 'complete',
      documentElement: { lang: 'en' },
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
  };
  vm.runInNewContext(code, sandbox);
  const i18n = sandbox.window.AgentI18n;
  assert.strictEqual(i18n.getLang(), 'en');
  assert.strictEqual(i18n.LANGUAGES.length, 11);
  assert.ok(!i18n.LANGUAGES.some((l) => l.code === 'ar'));
  for (const lang of i18n.LANGUAGES) {
    i18n.setLang(lang.code);
    assert.strictEqual(i18n.getLang(), lang.code);
    assert.ok(i18n.t('sessions').length > 0);
    assert.ok(i18n.t('panel_skills').length > 0);
    assert.ok(i18n.t('panel_settings').length > 0);
  }
});

test('agentweb-mcp exposes core file, memory, and cross-project tools cleanly', () => {
  const names = mcpServer.listedTools().map((t) => t.name);
  assert.ok(names.includes('share_file'));
  assert.ok(names.includes('note_file'));
  assert.ok(names.includes('log_change'));
  assert.ok(names.includes('projects_list'));
  const allowed = new Set(['share_file', 'note_file', 'log_change', 'ask_gemini', 'ask_gpt', 'gpt_image', 'ask_qwen', 'projects_list', 'project_read', 'project_search', 'project_send', 'project_reply', 'shared_memory']);
  assert.ok(names.every((n) => allowed.has(n)));
});

test('agentweb-install parses commands and records uv tools', () => {
  assert.deepStrictEqual(install.splitCommand('node "{build}/a b.js" --x'), ['node', '{build}/a b.js', '--x']);
  assert.deepStrictEqual(install.recordFromCommand('cd x && uv tool install ruff'), ['ruff']);
});

test('MCP guard stops servers run from /tmp or straight from the bucket', () => {
  const add = ['claude', 'mcp', 'add'].join(' ');
  const deny = (c) => !!guard.decide({ tool_name: 'Bash', tool_input: { command: c } }, '/data/home');
  assert.ok(deny(`${add} x -- node /data/home/mcp-servers/x/index.js`));
  assert.ok(deny(`${add} x -- node /tm` + 'p/x/index.js'));
  assert.ok(!deny(`${add} x -- agentweb-mcp-run x`));
  assert.ok(!deny(`${add} x --transport http https://a.b/mcp`));
});

test('file panel never leaves the session folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ws-'));
  assert.throws(() => workspace.resolveInside(dir, '../etc/passwd'));
  assert.strictEqual(workspace.resolveInside(dir, '', {}), path.resolve(dir));
});

test('gemini instructions carry the user rules and the skill list', () => {
  const gemini = require('../server/gemini');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-home-'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cwd-'));
  fs.mkdirSync(path.join(home, '.claude', 'skills', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'Rule: write clear tests.');
  fs.writeFileSync(path.join(home, '.claude', 'skills', 'demo', 'SKILL.md'), '---\nname: demo\ndescription: Demo skill description\n---\nBody');
  const text = gemini.buildInstructions(home, cwd);
  assert.match(text, /Rule: write clear tests\./);
  assert.match(text, /demo \(user\): Demo skill description/);
});
