'use strict';
// The Skills panel: skills in ~/.claude/skills (every session) and in the
// session folder's .claude/skills, installed from a GitHub address or
// removed. Skills are plain files, so the Storage Bucket keeps them; only
// the execute bit of their scripts is lost on a restart, which is restored
// here on install and by scripts/agentweb-boot.js at every start.

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_SKILL_BYTES = 50 * 1024 * 1024;
const CLONE_TIMEOUT_MS = 120000;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text || '');
  const out = {};
  if (!m) return out;
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (kv) {
      key = kv[1].toLowerCase();
      out[key] = kv[2].replace(/^["']|["']$/g, '').trim();
    } else if (key && /^\s+\S/.test(line)) {
      out[key] = `${out[key]} ${line.trim()}`.trim();
    }
  }
  return out;
}

async function readSkill(dir, scope) {
  const file = path.join(dir, 'SKILL.md');
  let text;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch {
    return null;
  }
  const meta = parseFrontmatter(text);
  return {
    id: path.basename(dir),
    name: meta.name || path.basename(dir),
    description: (meta.description || '').slice(0, 600),
    scope,
    path: dir,
  };
}

async function listDir(root, scope) {
  let dirents;
  try {
    dirents = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const d of dirents) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const skill = await readSkill(path.join(root, d.name), scope);
    if (skill) out.push(skill);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function userRoot(home) {
  return path.join(home, '.claude', 'skills');
}

function projectRoot(cwd) {
  return path.join(cwd, '.claude', 'skills');
}

async function list(home, cwd) {
  return {
    user: await listDir(userRoot(home), 'user'),
    project: cwd ? await listDir(projectRoot(cwd), 'project') : [],
  };
}

async function readContent(home, cwd, scope, id) {
  if (!NAME_RE.test(String(id))) throw httpError(400, 'Geçersiz skill adı.');
  const root = scope === 'project' ? projectRoot(cwd) : userRoot(home);
  const file = path.join(root, id, 'SKILL.md');
  try {
    const text = await fsp.readFile(file, 'utf8');
    const files = [];
    const walk = async (dir, depth) => {
      if (depth > 4 || files.length > 200) return;
      for (const d of await fsp.readdir(dir, { withFileTypes: true })) {
        const child = path.join(dir, d.name);
        if (d.isDirectory()) await walk(child, depth + 1);
        else files.push(path.relative(path.join(root, id), child));
      }
    };
    await walk(path.join(root, id), 0);
    return { text: text.slice(0, 200000), files };
  } catch {
    throw httpError(404, 'Skill bulunamadı.');
  }
}

async function remove(home, cwd, scope, id) {
  if (!NAME_RE.test(String(id))) throw httpError(400, 'Geçersiz skill adı.');
  const root = scope === 'project' ? projectRoot(cwd) : userRoot(home);
  const dir = path.join(root, id);
  if (!fs.existsSync(path.join(dir, 'SKILL.md'))) throw httpError(404, 'Skill bulunamadı.');
  await fsp.rm(dir, { recursive: true, force: true });
  return { ok: true };
}

// Scripts and files with a shebang get their execute bit back.
async function restoreExecBits(dir) {
  let count = 0;
  const walk = async (d, depth) => {
    if (depth > 6) return;
    let dirents;
    try {
      dirents = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of dirents) {
      const child = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== '.git' && e.name !== 'node_modules') await walk(child, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      let exec = /\.(sh|bash|py|js|mjs|cjs|rb|pl)$/.test(e.name) && /(^|\/)(scripts?|bin|tools)(\/|$)/.test(path.relative(dir, child));
      if (!exec) {
        try {
          const fd = await fsp.open(child, 'r');
          const buf = Buffer.alloc(2);
          await fd.read(buf, 0, 2, 0);
          await fd.close();
          exec = buf.toString() === '#!';
        } catch {
          exec = false;
        }
      }
      if (exec) {
        try {
          const st = await fsp.stat(child);
          if ((st.mode & 0o111) !== 0o111) {
            await fsp.chmod(child, st.mode | 0o755);
            count += 1;
          }
        } catch {
          // izin verilemedi
        }
      }
    }
  };
  await walk(dir, 0);
  return count;
}

// https://github.com/owner/repo[/tree/<branch>/<path>]  (or owner/repo)
function parseGitHub(raw) {
  const value = String(raw || '').trim().replace(/\.git$/, '');
  let m = /^(?:https?:\/\/)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*))?)?\/?$/.exec(value);
  if (!m) m = /^([\w.-]+)\/([\w.-]+)$/.exec(value);
  if (!m) return null;
  const sub = (m[4] || '').replace(/\/SKILL\.md$/i, '').replace(/\/+$/, '');
  if (sub.split('/').includes('..')) return null;
  return { owner: m[1], repo: m[2], branch: m[3] || '', sub };
}

function run(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: CLONE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim().split('\n').slice(-3).join(' ')));
      else resolve(String(stdout || ''));
    });
  });
}

async function findSkillDirs(base, depth = 0, out = []) {
  if (depth > 5 || out.length > 50) return out;
  if (fs.existsSync(path.join(base, 'SKILL.md'))) {
    out.push(base);
    return out;
  }
  let dirents;
  try {
    dirents = await fsp.readdir(base, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of dirents) {
    if (d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules') await findSkillDirs(path.join(base, d.name), depth + 1, out);
  }
  return out;
}

async function dirSize(dir) {
  let total = 0;
  const walk = async (d) => {
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      const child = path.join(d, e.name);
      if (e.isDirectory()) await walk(child);
      else if (e.isFile()) total += (await fsp.stat(child)).size;
    }
  };
  await walk(dir);
  return total;
}

// Installs every skill found at a GitHub address (a repository, or a folder
// in one) into ~/.claude/skills (scope user) or the session's .claude/skills.
async function installFromGitHub(home, cwd, url, { scope = 'user', replace = false, env } = {}) {
  const spec = parseGitHub(url);
  if (!spec) throw httpError(400, 'GitHub adresi anlaşılamadı. Örnek: https://github.com/sahip/repo veya …/tree/main/skills/isim');
  const tmp = path.join(os.tmpdir(), `agentweb-skill-${crypto.randomBytes(6).toString('hex')}`);
  const args = ['clone', '--depth', '1', '--quiet'];
  if (spec.branch) args.push('--branch', spec.branch);
  args.push(`https://github.com/${spec.owner}/${spec.repo}.git`, tmp);
  try {
    await run('git', args, { env: { ...(env || process.env), GIT_TERMINAL_PROMPT: '0' } });
    const base = path.join(tmp, spec.sub);
    if (!base.startsWith(tmp) || !fs.existsSync(base)) throw httpError(404, 'Depoda bu klasör yok.');
    const found = await findSkillDirs(base);
    if (!found.length) throw httpError(404, 'Bu adreste SKILL.md içeren bir skill bulunamadı.');
    const root = scope === 'project' ? projectRoot(cwd) : userRoot(home);
    await fsp.mkdir(root, { recursive: true });
    const installed = [];
    const skipped = [];
    for (const dir of found) {
      const meta = parseFrontmatter(await fsp.readFile(path.join(dir, 'SKILL.md'), 'utf8'));
      let id = (meta.name || path.basename(dir === tmp ? spec.repo : dir)).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+/, '').slice(0, 64);
      if (!NAME_RE.test(id)) id = `skill-${crypto.randomBytes(3).toString('hex')}`;
      if ((await dirSize(dir)) > MAX_SKILL_BYTES) {
        skipped.push({ id, reason: 'çok büyük (50 MB üstü)' });
        continue;
      }
      const dest = path.join(root, id);
      if (fs.existsSync(dest)) {
        if (!replace) {
          skipped.push({ id, reason: 'zaten kurulu' });
          continue;
        }
        await fsp.rm(dest, { recursive: true, force: true });
      }
      await fsp.cp(dir, dest, {
        recursive: true,
        filter: (src) => !/(^|\/)\.git(\/|$)/.test(path.relative(dir, src)),
      });
      await restoreExecBits(dest);
      installed.push({ id, name: meta.name || id, description: (meta.description || '').slice(0, 300) });
    }
    return { installed, skipped, source: `${spec.owner}/${spec.repo}${spec.sub ? `/${spec.sub}` : ''}` };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { list, readContent, remove, installFromGitHub, restoreExecBits, parseGitHub, parseFrontmatter, userRoot };
