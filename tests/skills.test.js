'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const skills = require('../server/skills');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aw-skills-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const cwd = path.join(root, 'project');
  async function add(base, name, text) {
    const dir = path.join(base, '.claude', 'skills', name);
    await fs.mkdir(dir, { recursive: true });
    if (text !== undefined) await fs.writeFile(path.join(dir, 'SKILL.md'), text);
    return dir;
  }
  return { home, cwd, add };
}

test('list separates scopes, parses folded metadata and skips incomplete skills', async (t) => {
  const { home, cwd, add } = await fixture(t);
  await add(home, 'notes', '---\r\nname: "Notes"\r\ndescription: Save\r\n  a note\r\n---\r\nBody');
  await add(home, '.hidden', 'Hidden');
  await add(home, 'incomplete');
  await add(cwd, 'notes', 'No frontmatter');

  const { user, project } = await skills.list(home, cwd);
  assert.equal(user.length, 1);
  assert.equal(user[0].name, 'Notes');
  assert.equal(user[0].scope, 'user');
  assert.equal(user[0].description, 'Save a note');
  assert.equal(project.length, 1);
  assert.equal(project[0].name, 'notes');
  assert.equal(project[0].scope, 'project');
  assert.equal(project[0].description, '');
});

test('remove requires a valid skill and affects only the requested scope', async (t) => {
  const { home, cwd, add } = await fixture(t);
  await add(home, 'notes', 'User notes');
  await add(cwd, 'notes', 'Project notes');
  const incomplete = await add(cwd, 'incomplete');
  await assert.rejects(skills.readContent(home, cwd, 'user', '../notes'), { status: 400 });
  await assert.rejects(skills.remove(home, cwd, 'project', 'bad name'), { status: 400 });
  await assert.rejects(skills.remove(home, cwd, 'project', 'incomplete'), { status: 404 });
  assert.ok((await fs.stat(incomplete)).isDirectory());

  await skills.remove(home, cwd, 'project', 'notes');
  await assert.rejects(skills.readContent(home, cwd, 'project', 'notes'), { status: 404 });
  assert.equal((await skills.readContent(home, cwd, 'user', 'notes')).text, 'User notes');
});
