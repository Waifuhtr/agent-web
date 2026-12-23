'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const codex = require('../server/codex');

test('buildArgs: new run, resume, plan, model with effort', () => {
  const a = codex.buildArgs({ model: 'gpt-6.2-astra:xhigh', permissionMode: 'default', cwd: '/w' });
  assert.deepStrictEqual(a, ['exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '-m', 'gpt-6.2-astra', '-c', 'model_reasoning_effort="xhigh"', '-C', '/w', '-']);
  const b = codex.buildArgs({ resumeId: 'abc', permissionMode: 'plan' });
  assert.deepStrictEqual(b, ['exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', 'resume', 'abc', '-']);
  assert.deepStrictEqual(codex.splitModel('bad model!'), { model: '', effort: '' });
});

test('translator: codex exec --json events', () => {
  const t = codex.translator();
  const run = (obj) => t(codex.parseLine(JSON.stringify(obj)));
  assert.deepStrictEqual(run({ type: 'thread.started', thread_id: 't1' }), [{ type: 'init', session_id: 't1', model: '' }]);
  assert.deepStrictEqual(run({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'ls', status: 'in_progress' } })[0].tool_name, 'run_command');
  const r = run({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'ls', aggregated_output: 'a\nb', exit_code: 0, status: 'completed' } });
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'tool_result');
  assert.strictEqual(r[0].status, 'success');
  // A completed MCP call without a started event still shows the tool card.
  const m = run({ type: 'item.completed', item: { id: 'i2', type: 'mcp_tool_call', server: 'agentweb', tool: 'share_file', arguments: { paths: ['/a'] }, result: { content: [{ type: 'text', text: 'not' }, { type: 'text', text: '{"agentwebShare":[]}' }] }, status: 'completed' } });
  assert.strictEqual(m[0].tool_name, 'mcp__agentweb__share_file');
  assert.strictEqual(m[1].output, 'not\n{"agentwebShare":[]}');
  const fail = run({ type: 'item.completed', item: { id: 'i4', type: 'command_execution', command: 'false', aggregated_output: '', exit_code: 1, status: 'failed' } });
  assert.strictEqual(fail[fail.length - 1].status, 'error');
  assert.deepStrictEqual(run({ type: 'item.completed', item: { id: 'i3', type: 'agent_message', text: 'Merhaba' } }), [{ type: 'message', role: 'assistant', content: 'Merhaba' }, { type: 'text_break' }]);
  assert.deepStrictEqual(run({ type: 'error', message: 'Reconnecting... 2/5 (401)' }), []);
  const done = run({ type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 50 } });
  assert.strictEqual(done[0].type, 'usage');
  assert.strictEqual(done[0].input, 600);
  assert.strictEqual(done[0].cacheRead, 400);
  assert.strictEqual(done[1].type, 'result');
  assert.strictEqual(done[1].status, 'success');
  assert.strictEqual(done[1].answer, 'Merhaba');
  assert.strictEqual(run({ type: 'turn.failed', error: { message: 'boom' } })[0].status, 'error');
});

test('errors and missing sessions', () => {
  assert.match(codex.friendlyError('unexpected status 401 Unauthorized'), /codex login --device-auth/);
  assert.match(codex.friendlyError("You've hit your usage limit"), /limit/);
  assert.ok(codex.isMissingSession('thread/resume failed: no rollout found for thread id x'));
  assert.ok(!codex.isMissingSession('something else'));
});

test('syncMcp writes a managed block and keeps user servers', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cx-'));
  const prev = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  try {
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({
      mcpServers: {
        agentweb: { command: 'node', args: ['/app/scripts/agentweb-mcp.js'] },
        github: { type: 'http', url: 'https://x', headersHelper: '/h' },
        remote: { type: 'http', url: 'https://r', headers: { Authorization: 'Bearer t' } },
        mine: { command: 'echo' },
      },
    }));
    fs.mkdirSync(path.join(home, '.codex'));
    const cfg = path.join(home, '.codex', 'config.toml');
    fs.writeFileSync(cfg, 'model = "gpt-6.2-sol"\n\n[mcp_servers.mine]\ncommand = "own"\n');
    const names = codex.syncMcp(home);
    assert.deepStrictEqual(names, ['agentweb', 'remote']);
    const text = fs.readFileSync(cfg, 'utf8');
    assert.ok(text.startsWith('model = "gpt-6.2-sol"'));
    assert.match(text, /\[mcp_servers\.agentweb\]\ncommand = "node"\nargs = \["\/app\/scripts\/agentweb-mcp\.js"\]\nenv = \{ AGENTWEB_MCP_NO_GPT = "1" \}\nstartup_timeout_sec = 25\ntool_timeout_sec = 1800/);
    assert.match(text, /\[mcp_servers\.remote\]\nurl = "https:\/\/r"\nhttp_headers = \{ Authorization = "Bearer t" \}\nstartup_timeout_sec = 15\ntool_timeout_sec = 600/);
    assert.ok(!/headersHelper|https:\/\/x/.test(text));
    // Idempotent: a second run changes nothing and keeps one block.
    codex.syncMcp(home);
    const again = fs.readFileSync(cfg, 'utf8');
    assert.strictEqual(again, text);
    assert.strictEqual(again.split(codex.MANAGED_BEGIN).length, 2);
  } finally {
    if (prev !== undefined) process.env.CODEX_HOME = prev;
  }
});

test('agentweb-install fast startup check skips bucket scan when build is stamped', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'awi-home-'));
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'awi-local-'));
  const src = path.join(home, 'mcp-servers', 'demo');
  const build = path.join(local, 'mcp', 'demo');
  fs.mkdirSync(src, { recursive: true });
  fs.mkdirSync(build, { recursive: true });
  const manifest = { name: 'demo', kind: 'node', run: ['node', '{build}/server.js'], env: {} };
  fs.writeFileSync(path.join(src, 'agentweb.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(build, 'server.js'), 'console.log(1);\n');
  const script = path.join(__dirname, '..', 'scripts', 'agentweb-install.js');
  const runCheck = (extraEnv = {}) => require('child_process').execFileSync(
    process.execPath,
    ['-e', `const m = require(${JSON.stringify(script)}); console.log(m.isPreparedFast('demo', m.manifestOf('demo')));`],
    { env: { ...process.env, HOME: home, AGENTWEB_LOCAL: local, ...extraEnv }, encoding: 'utf8' }
  ).trim();
  // No stamp yet -> must prepare.
  assert.strictEqual(runCheck(), 'false');
  // Valid stamp + target exists -> fast path skips recursive bucket scan.
  fs.writeFileSync(path.join(build, '.agentweb-stamp'), 'abc123\n');
  assert.strictEqual(runCheck(), 'true');
  // Forced recheck disables fast path.
  assert.strictEqual(runCheck({ AGENTWEB_RECHECK_MCP: '1' }), 'false');
  // Manifest newer than stamp -> must prepare.
  const future = (Date.now() + 5000) / 1000;
  fs.utimesSync(path.join(src, 'agentweb.json'), future, future);
  assert.strictEqual(runCheck(), 'false');
});

test('generatedImages finds new images only', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cxi-'));
  const dir = path.join(home, '.codex', 'generated_images', 'thread1');
  fs.mkdirSync(dir, { recursive: true });
  const old = path.join(dir, 'old.png');
  fs.writeFileSync(old, 'x');
  const past = (Date.now() - 60000) / 1000;
  fs.utimesSync(old, past, past);
  const since = Date.now() - 1000;
  fs.writeFileSync(path.join(dir, 'new.png'), 'y');
  fs.writeFileSync(path.join(dir, 'note.txt'), 'z');
  const found = codex.generatedImages(home, since);
  assert.deepStrictEqual(found.map((f) => path.basename(f)), ['new.png']);
  const copied = codex.copyInto(found[0], path.join(home, 'out'), 'kedi');
  assert.strictEqual(path.basename(copied), 'kedi.png');
  assert.strictEqual(path.basename(codex.copyInto(found[0], path.join(home, 'out'), 'kedi')), 'kedi-2.png');
});

test('models menu and catalog parsing', () => {
  const list = codex.parseCatalog(JSON.stringify({ models: [{ slug: 'gpt-x', display_name: 'GPT X', visibility: 'list' }, { slug: 'hidden', visibility: 'hide' }] }));
  assert.deepStrictEqual(list.map((m) => m.slug), ['gpt-x']);
  const menu = codex.models();
  assert.strictEqual(menu[0].value, '');
  assert.ok(menu.some((m) => /:xhigh$/.test(m.value)));
  for (const m of menu) assert.ok(m.value === '' || codex.MODEL_RE.test(m.value));
});
