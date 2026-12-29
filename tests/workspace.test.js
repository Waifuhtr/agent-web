'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const workspace = require('../server/workspace');

async function fixture(t) {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'aw-workspace-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'project');
  await fs.mkdir(root);
  return root;
}

test('list puts directories first and a stale save preserves the newer edit', async (t) => {
  const root = await fixture(t);
  const file = path.join(root, 'a.txt');
  await fs.mkdir(path.join(root, 'docs'));
  await fs.writeFile(file, 'first');
  // Pin the initial timestamp so the test also works on coarse filesystems.
  await fs.utimes(file, 1000000000, 1000000000);
  const { entries } = await workspace.list(root, '');
  assert.deepEqual(entries.map((e) => [e.type, e.name]), [['dir', 'docs'], ['file', 'a.txt']]);

  const preview = await workspace.view(root, 'a.txt');
  assert.equal(preview.kind, 'text');
  assert.equal(preview.text, 'first');
  assert.equal(preview.editable, true);
  const saved = await workspace.save(root, 'a.txt', 'newer', preview.mtime);
  assert.equal(saved.mtime, (await workspace.view(root, 'a.txt')).mtime);
  await assert.rejects(workspace.save(root, 'a.txt', 'stale', preview.mtime), { status: 409 });
  assert.equal(await fs.readFile(file, 'utf8'), 'newer');
});

test('rename and remove protect the workspace root and existing destinations', async (t) => {
  const root = await fixture(t);
  await fs.writeFile(path.join(root, 'a'), 'first');
  await fs.writeFile(path.join(root, 'b'), 'second');
  await assert.rejects(workspace.rename(root, 'a', 'b'), { status: 409 });
  await assert.rejects(workspace.rename(root, '', 'moved'), { status: 400 });
  await assert.rejects(workspace.remove(root, ''), { status: 400 });
  await workspace.rename(root, 'a', 'docs/a');
  assert.equal(await fs.readFile(path.join(root, 'docs', 'a'), 'utf8'), 'first');
  await workspace.remove(root, 'docs/a');
  assert.deepEqual(await fs.readdir(path.join(root, 'docs')), []);
  assert.equal(await fs.readFile(path.join(root, 'b'), 'utf8'), 'second');
});

test('workspace operations reject paths outside the project', async (t) => {
  const root = await fixture(t);
  const sibling = path.join(path.dirname(root), 'other.txt');
  await fs.writeFile(sibling, 'unchanged');

  const rel = path.relative(root, sibling);
  await assert.rejects(workspace.view(root, rel), { status: 400 });
  await assert.rejects(workspace.save(root, rel, 'changed'), { status: 400 });
  await assert.rejects(workspace.remove(root, rel), { status: 400 });
  assert.equal(await fs.readFile(sibling, 'utf8'), 'unchanged');
});
