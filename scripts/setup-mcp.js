#!/usr/bin/env node
// Configures Agent Web's built-in MCP servers at user scope (~/.claude.json)
// so every workspace session gets the same baseline tools (Playwright browser,
// Agent Web file/memory/cross-project tools, and GitHub MCP).
'use strict';

const fs = require('fs');
const path = require('path');
const { tempPathOf } = require(path.join(__dirname, 'temp-paths.js'));

const APP_ROOT = path.resolve(__dirname, '..');

const MANAGED = {
  playwright: {
    entry: {
      type: 'stdio',
      command: 'playwright-mcp',
      args: ['--browser=chrome', '--headless', '--isolated', '--no-sandbox'],
      env: {},
    },
    detect: /@playwright\/mcp|playwright-mcp|mcp-server-playwright/,
  },
  agentweb: {
    entry: {
      type: 'stdio',
      command: 'node',
      args: [path.join(APP_ROOT, 'scripts', 'agentweb-mcp.js')],
      env: {},
    },
    detect: /agentweb-mcp/,
    requires: path.join(APP_ROOT, 'scripts', 'agentweb-mcp.js'),
  },
  github: {
    entry: {
      type: 'http',
      url: 'https://api.githubcopilot.com/mcp/',
      headersHelper: path.join(APP_ROOT, 'scripts', 'github-mcp-headers'),
    },
    detect: /^https:\/\/api\.githubcopilot\.com\//,
    keep: authenticatesOnItsOwn,
    requires: path.join(APP_ROOT, 'scripts', 'github-mcp-headers'),
  },
};

const RETIRED = {};

function authenticatesOnItsOwn(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (typeof entry.headersHelper === 'string' && entry.headersHelper) return true;
  if (entry.oauth && typeof entry.oauth === 'object' && entry.oauth.clientId) return true;
  const headers = entry.headers && typeof entry.headers === 'object' ? entry.headers : {};
  return Object.keys(headers).some((key) => /^authorization$/i.test(key));
}

function defaultManaged() {
  const out = {};
  for (const [name, spec] of Object.entries(MANAGED)) {
    if (spec.requires && !fs.existsSync(spec.requires)) continue;
    out[name] = spec;
  }
  return out;
}

function log(message) {
  console.log(`[setup-mcp] ${message}`);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}

function same(a, b) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function isSameServer(entry, detect) {
  if (!entry || typeof entry !== 'object') return false;
  const parts = [entry.command, entry.url, ...(Array.isArray(entry.args) ? entry.args : [])];
  return parts.some((part) => typeof part === 'string' && detect.test(part));
}

function readState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (state && typeof state.servers === 'object' && state.servers) return state;
  } catch {
    // first run
  }
  return { servers: {} };
}

function writeFileAtomic(file, text, mode) {
  const tmp = `${file}.agentweb-tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, mode);
  } catch {
    // storage bucket may ignore chmod
  }
}

function reportTempServers(config) {
  const lists = [['all sessions', config.mcpServers]];
  const projects = config.projects && typeof config.projects === 'object' ? config.projects : {};
  for (const [folder, project] of Object.entries(projects)) {
    if (project && project.mcpServers && typeof project.mcpServers === 'object') lists.push([folder, project.mcpServers]);
  }
  for (const [where, servers] of lists) {
    for (const [name, entry] of Object.entries(servers || {})) {
      const temp = tempPathOf(entry);
      if (!temp) continue;
      const gone = fs.existsSync(temp) ? '' : '; files missing';
      log(`WARNING: "${name}" (${where}) runs from ${temp}: /tmp resets on restart${gone}. Use "Install permanently" in the MCP panel or agentweb-install.`);
    }
  }
}

function apply(home, managed = defaultManaged()) {
  const configFile = path.join(home, '.claude.json');
  const stateFile = path.join(home, '.cc-web', 'managed-mcp.json');

  let config = {};
  let mode = 0o600;
  if (fs.existsSync(configFile)) {
    try {
      config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      mode = fs.statSync(configFile).mode & 0o777;
    } catch (err) {
      log(`Could not read ~/.claude.json (${err.message}); skipped.`);
      return;
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      log('Unexpected ~/.claude.json format; skipped.');
      return;
    }
  }
  if (!config.mcpServers || typeof config.mcpServers !== 'object') config.mcpServers = {};
  reportTempServers(config);

  const state = readState(stateFile);
  let configChanged = false;
  let stateChanged = false;

  for (const [name, spec] of Object.entries(managed)) {
    const wanted = spec.entry;
    const current = config.mcpServers[name];
    const previous = state.servers[name];
    const keep = typeof spec.keep === 'function' ? spec.keep : () => false;

    if (previous === undefined) {
      if (current !== undefined && !isSameServer(current, spec.detect)) {
        log(`Custom server "${name}" already exists; kept as is.`);
        continue;
      }
      if (current !== undefined && keep(current)) {
        log(`Keeping user-managed auth for "${name}".`);
        state.servers[name] = { userOwned: true };
        stateChanged = true;
        continue;
      }
      if (!same(current, wanted)) {
        config.mcpServers[name] = wanted;
        configChanged = true;
        log(`Configured user-scope MCP server "${name}".`);
      }
      const projects = config.projects && typeof config.projects === 'object' ? config.projects : {};
      for (const [folder, project] of Object.entries(projects)) {
        const servers = project && project.mcpServers;
        if (servers && isSameServer(servers[name], spec.detect) && !keep(servers[name])) {
          delete servers[name];
          configChanged = true;
          log(`Removed duplicate project-scope "${name}" in ${folder}.`);
        }
      }
      state.servers[name] = wanted;
      stateChanged = true;
    } else if (current === undefined) {
      // Removed by user; respect it.
    } else if (same(current, previous)) {
      if (!same(current, wanted)) {
        config.mcpServers[name] = wanted;
        configChanged = true;
        log(`Updated default config for "${name}".`);
      }
      if (!same(previous, wanted)) {
        state.servers[name] = wanted;
        stateChanged = true;
      }
    }
  }

  for (const [name, spec] of Object.entries(RETIRED)) {
    const previous = state.servers[name];
    if (previous === undefined) continue;
    const current = config.mcpServers[name];
    if (current !== undefined && (same(current, previous) || spec.brokenIf(current))) {
      delete config.mcpServers[name];
      configChanged = true;
      log(`Removed retired server "${name}".`);
    }
    delete state.servers[name];
    stateChanged = true;
  }

  if (configChanged) {
    const backup = `${configFile}.agentweb-backup`;
    if (fs.existsSync(configFile) && !fs.existsSync(backup)) fs.copyFileSync(configFile, backup);
    writeFileAtomic(configFile, `${JSON.stringify(config, null, 2)}\n`, mode);
  }
  if (stateChanged) {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    writeFileAtomic(stateFile, `${JSON.stringify(state, null, 2)}\n`, 0o600);
  }
}

function applyCodex(home) {
  if (!fs.existsSync(path.join(home, '.codex'))) return;
  const names = require('../server/codex').syncMcp(home);
  if (names && names.length) log(`Synced Codex MCP servers: ${names.join(', ')}`);
}

function restore(home, name, managed = defaultManaged()) {
  if (!Object.prototype.hasOwnProperty.call(managed, name)) {
    log(`"${name}" is not a built-in server (${Object.keys(managed).join(', ')}).`);
    return false;
  }
  const stateFile = path.join(home, '.cc-web', 'managed-mcp.json');
  const state = readState(stateFile);
  if (state.servers[name] !== undefined) {
    delete state.servers[name];
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    writeFileAtomic(stateFile, `${JSON.stringify(state, null, 2)}\n`, 0o600);
  }
  apply(home, { [name]: managed[name] });
  return true;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (!process.env.HOME) {
    log('HOME is not set; skipped.');
  } else if (args[0] === '--restore') {
    if (!args[1]) {
      log(`Usage: setup-mcp.js --restore <${Object.keys(defaultManaged()).join('|')}>`);
      process.exitCode = 2;
    } else if (restore(process.env.HOME, args[1])) {
      log('Restart Claude from the MCP servers panel to load the restored server.');
    } else {
      process.exitCode = 1;
    }
  } else {
    apply(process.env.HOME);
    try {
      applyCodex(process.env.HOME);
    } catch (err) {
      log(`Could not sync Codex MCP servers: ${err.message}`);
    }
  }
}

module.exports = { apply, applyCodex, restore, MANAGED, RETIRED };
