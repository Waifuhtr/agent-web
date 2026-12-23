// The Gemini chat engine: one headless Gemini CLI (`gemini`) process per turn.
// Requires GEMINI_API_KEY / GOOGLE_API_KEY or a signed-in Gemini CLI session.
'use strict';

const fs = require('fs');
const path = require('path');

const MODEL_RE = /^[A-Za-z0-9._-]{1,64}$/;

const MODELS = [
  { value: '', displayName: 'Auto', description: 'Gemini CLI picks the default model for the task' },
  { value: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', description: 'Most capable; complex coding and planning' },
  { value: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', description: 'Fast and cost-effective for daily tasks' },
  { value: 'gemini-2.5-flash-lite', displayName: 'Gemini 2.5 Flash Lite', description: 'Lightest and fastest' },
];

// Headless Gemini cannot ask for approval: what would need it is refused.
function approvalFor(permissionMode) {
  if (permissionMode === 'plan') return 'plan';
  if (permissionMode === 'bypassPermissions' || permissionMode === 'auto') return 'yolo';
  return 'auto_edit';
}

// The prompt goes on stdin (no argv length limit); -p switches to headless mode.
function buildArgs({ sessionId, resume, model, approval }) {
  const args = ['-p', ' ', '--output-format', 'stream-json', '--skip-trust', '--approval-mode', approval];
  if (model && MODEL_RE.test(model)) args.push('-m', model);
  args.push(resume ? '--resume' : '--session-id', sessionId);
  return args;
}

// Claude loads the user's instruction files and skills automatically; other
// CLI engines receive them in the first message of a new conversation.
const INSTRUCTION_MAX_CHARS = 12000;
const SKILL_MAX = 60;

function readCapped(file, max = INSTRUCTION_MAX_CHARS) {
  try {
    const text = fs.readFileSync(file, 'utf8').trim();
    if (!text) return '';
    return text.length > max ? `${text.slice(0, max)}\n[... truncated]` : text;
  } catch {
    return '';
  }
}

function listSkillsSync(root, scope) {
  let names = [];
  try {
    names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() || d.isSymbolicLink()).map((d) => d.name);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names.sort()) {
    const file = path.join(root, name, 'SKILL.md');
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8').slice(0, 4000);
    } catch {
      continue;
    }
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    let desc = '';
    if (m) {
      const d = /^description:\s*([\s\S]*?)(?=^\w[\w-]*:|$(?![\s\S]))/m.exec(m[1]);
      desc = d ? d[1].replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim() : '';
    }
    out.push({ name, scope, file, description: desc.length > 220 ? `${desc.slice(0, 220)}…` : desc });
  }
  return out;
}

function buildInstructions(home, cwd, { skills: withSkills = true } = {}) {
  const parts = [];
  const files = [
    ['/etc/claude-code/CLAUDE.md', 'Container / system rules'],
    [path.join(home, '.claude', 'CLAUDE.md'), 'User global rules'],
    [path.join(cwd, 'CLAUDE.md'), 'Project rules (CLAUDE.md)'],
    [path.join(cwd, 'AGENTS.md'), 'Project rules (AGENTS.md)'],
  ];
  for (const [file, label] of files) {
    const text = readCapped(file);
    if (text) parts.push(`<instructions source="${file}" label="${label}">\n${text}\n</instructions>`);
  }
  const skills = withSkills ? [...listSkillsSync(path.join(home, '.claude', 'skills'), 'user'), ...listSkillsSync(path.join(cwd, '.claude', 'skills'), 'project')].slice(0, SKILL_MAX) : [];
  if (skills.length) {
    parts.push(
      [
        '<skills>',
        'Installed user and project skills. When a task matches a skill description, read its SKILL.md first and follow its instructions.',
        ...skills.map((k) => `- ${k.name} (${k.scope}): ${k.description || '(no description)'} -> ${k.file}`),
        '</skills>',
      ].join('\n')
    );
  }
  return parts.join('\n\n');
}

function parseLine(line) {
  const s = line.trim();
  if (!s.startsWith('{')) return null;
  try {
    const ev = JSON.parse(s);
    return ev && (typeof ev.type === 'string' || typeof ev.event === 'string') ? ev : null;
  } catch {
    return null;
  }
}

function usageFromStats(stats) {
  if (!stats || typeof stats !== 'object') return null;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const cached = n(stats.cached);
  const usage = {
    input: Math.max(0, n(stats.input_tokens) - cached),
    output: n(stats.output_tokens),
    cacheRead: cached,
    cacheWrite: 0,
  };
  const models = stats.models && typeof stats.models === 'object' ? Object.keys(stats.models) : [];
  return { usage, models, toolCalls: n(stats.tool_calls), durationMs: n(stats.duration_ms) };
}

function friendlyError(message) {
  const m = String(message || '');
  if (/exhausted your daily quota|quota/i.test(m)) return `Gemini quota reached for this model. Choose another model or try again later. Details: ${m.slice(0, 300)}`;
  if (/503|high demand|UNAVAILABLE/i.test(m)) return 'Gemini is currently overloaded (503). Try again shortly or pick another model.';
  if (/auth method|login|credentials|API key/i.test(m)) return `Gemini is not authenticated or the API key is invalid (check GEMINI_API_KEY). Details: ${m.slice(0, 300)}`;
  if (/no longer available|not found for API version|is not found/i.test(m)) return `This Gemini model is unavailable; select another model from the menu. Details: ${m.slice(0, 300)}`;
  return `Gemini error: ${m.slice(0, 1500)}`;
}

function isMissingSession(text) {
  return /Invalid session identifier|Session not found|No previous sessions found|conversation\s+["']?[^"'\s]+["']?\s+not found|conversation\s+not\s+found|database disk image is malformed|no such table/i.test(String(text || ''));
}

function findBin(envPath, name = 'gemini') {
  for (const dir of String(envPath || '').split(':')) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // not found
    }
  }
  return null;
}

module.exports = {
  MODELS,
  MODEL_RE,
  approvalFor,
  buildArgs,
  buildInstructions,
  parseLine,
  usageFromStats,
  friendlyError,
  isMissingSession,
  findBin,
};
