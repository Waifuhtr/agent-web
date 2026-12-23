# Agent Web

**A self-hosted, mobile-first web workspace & live `tmux` terminal for AI coding agents** — built around the [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk), with optional support for **OpenAI Codex CLI**, **Google Gemini CLI**, and **OpenCode**, complete with a built-in **Skill Manager**, **MCP Server Manager**, and **automatic project memory (`MAP.md`)**.

Run it on **[Hugging Face Spaces](https://huggingface.co/spaces) (recommended — the best environment for Agent Web)**, on your own server with Docker Compose, or locally with Node.js — and control your coding agents seamlessly from a desktop browser or your phone (PWA).

<p align="center">
  <img src="docs/screenshots/desktop-chat.png" alt="Agent Web desktop workspace showing Claude chat, inline code diff, test run, shared file download card, and context bar" width="100%" />
</p>

---

## Screenshots

### Mobile-First PWA — Chat & Live `tmux` Terminal

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/mobile-chat.png" alt="Agent Web mobile PWA chat view with file download card, markdown table, token summary, and model controls" width="320" /><br />
      <sub><b>Mobile Chat UI</b> — streaming replies, diffs, <code>share_file</code> cards &amp; context meter</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/mobile-terminal.png" alt="Agent Web mobile live tmux terminal with touch key toolbar" width="320" /><br />
      <sub><b>Live <code>tmux</code> Terminal</b> — touch toolbar (<code>Esc</code>, <code>Tab</code>, <code>Ctrl</code>, <code>Alt</code>, <code>^C</code>, arrows, tmux)</sub>
    </td>
  </tr>
</table>

### Built-In Engineering Tools

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/skills-manager.png" alt="Skill Manager panel installing skills from GitHub across user and project scopes" width="100%" /><br />
      <sub><b>Skill Manager</b> — install <code>SKILL.md</code> skills from GitHub (user or project scope)</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/project-memory-tree.png" alt="Automatic Project Memory and File Tree panel showing dependency badges and line counts" width="100%" /><br />
      <sub><b>Automatic Project Memory (<code>MAP.md</code>)</b> — live dependency graph &amp; symbol index (zero tokens)</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/multi-agent-sheet.png" alt="Multi-Agent Engine and Model selector supporting Claude, Gemini, Claude + Gemini, GPT, and OpenCode" width="100%" /><br />
      <sub><b>Multi-Agent Engine Picker</b> — Claude, Gemini, Claude + Gemini, Codex (GPT), OpenCode &amp; MCP</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/settings-i18n.png" alt="Settings panel with 11-language UI selector, dark/light themes, and Read Guard toggle" width="100%" /><br />
      <sub><b>11-Language UI &amp; Guardrails</b> — live language switcher, themes, Web Push &amp; &gt;400-line Read Guard</sub>
    </td>
  </tr>
</table>

---

## Why Agent Web?

CLI coding agents are powerful, but using them remotely from a phone, managing multiple project sessions, keeping MCP servers and Skills alive across container restarts, and preventing agents from wasting tokens re-reading entire codebases every chat are constant friction points.

**Agent Web** wraps official coding agent CLIs in a secure, persistent web application designed specifically for real daily engineering workflows.

---

## Features — What Each One Does & How It Helps You

| Feature | What It Does | Key Benefit |
|---|---|---|
| **Multi-Agent Chat UI** | Streams responses, thinking blocks, tool cards, file diffs, and interactive approval prompts for **Claude**, **Codex (GPT)**, **Gemini CLI**, and **OpenCode** — including a **Claude + Gemini** shared-context mode. | Work from any phone or laptop with a full-featured UI; switch models, reasoning effort, and permission modes mid-conversation without losing context. |
| **Skill Manager** | Install `SKILL.md` skills directly from GitHub URLs, browse/inspect installed skills, and delete them from the sidebar at either **user scope** (`~/.claude/skills`) or **project scope** (`.claude/skills`). | Reuse repeatable engineering workflows across all projects (or keep project-specific rules isolated) in seconds, without manual file wrangling. |
| **MCP Server Manager & `agentweb-install`** | Inspect live MCP server health, connect remote HTTPS MCP servers with built-in **OAuth callback handling**, reconnect/toggle/remove servers from the UI, and install local stdio MCP servers (`--git`, `--npm`, `--pypi`, `--dir`) cleanly. | Add or authenticate MCP tools even from a phone; `agentweb-install` keeps sources in persistent storage and rebuilds runtimes on fast local disk so servers never break after container restarts. |
| **Automatic Project Memory & `MAP.md`** | Maintains `.agentweb/MAP.md` (symbols, line numbers, file dependency graph, recent changes), `MEMORY.md`, and `HANDOFF.md` per workspace, plus a **>400-line full-file Read Guard**. | Dramatically reduces wasted tokens and cold-start overhead — new conversations immediately know your architecture instead of re-reading the entire repo. |
| **Cross-Project Memory & Delegation** | Built-in `agentweb` MCP tools (`projects_list`, `project_read`, `project_search`, `project_send`, `project_reply`, `shared_memory`) connect all your workspace sessions. | Search lessons learned across all projects at once, keep global conventions in `~/.agentweb/SHARED.md`, and hand off self-contained tasks to another project session. |
| **Mobile-First `tmux` Terminal** | Real `xterm.js` + `node-pty` + `tmux` terminal per session with a touch-friendly key bar (`Esc`, `Tab`, sticky `Ctrl`/`Alt`, `^C`, arrows, copy/paste drawer, `tmux` window buttons). | Interactive CLI logins (`claude`, `codex login --device-auth`, `gh auth login`), long-running builds, and shell debugging work smoothly on mobile screens and survive browser disconnects. |
| **Workspace Files, Visual Git & `share_file`** | Browse, preview, edit, upload, rename, delete, or ZIP-download workspace files; inspect Git status/diffs, commit, pull, and push; receive agent-generated artifacts directly in chat via `share_file`. | Review diffs, grab build artifacts/reports/logs as chat download cards, and manage your repo without leaving the browser. |
| **Chat Archives, Search & Markdown Export** | Archives conversations when you start a new chat (with optional handoff summary), lets you restore/resume past chats, and exports any conversation as clean Markdown. | Never lose prior context or decisions; start fresh to keep context windows lean while preserving full history. |
| **11-Language UI & Reply Language Control** | Ships in **English (default)** plus **10 major languages**: Turkish, Chinese (Simplified), Spanish, French, German, Japanese, Korean, Portuguese, Russian, and Hindi. | Switch UI language live in Settings, and optionally configure the agent's reply language (`auto` or any supported language). |
| **Security & Secret Redaction** | Password-protected login with rate limiting & HTTP-only signed cookies, strict CSP headers, isolated child environment (`APP_PASSWORD` stripped from shells/agents), and automatic token/password masking (`server/redact.js`). | Prevents accidental secret leaks into chat history or browser logs and keeps your self-hosted instance locked down. |
| **PWA & Web Push Notifications** | Installable Progressive Web App with optional Web Push alerts when an agent finishes a long task or asks for tool permission. | Kick off a long refactor, lock your phone, and get notified the moment your input is needed. |

---

## Best Environment: Why Run Agent Web on Hugging Face Spaces?

While Agent Web runs anywhere Docker or Node.js does, **[Hugging Face Spaces](https://huggingface.co/spaces) (Docker SDK)** is the best environment for daily use — and Agent Web is natively engineered around it:

- **Blazing-Fast Data-Center Internet Speed:** Cloning large repositories, running `npm`/`pip`/`uv` installs, fetching SDKs, pulling packages, or downloading large files/datasets runs at cloud data-center bandwidth rather than your home Wi-Fi or mobile cellular connection. Your phone only sends and receives lightweight chat/terminal streams while heavy network I/O happens in the cloud.
- **Scalable, Persistent Cloud Storage (`/data` Storage Buckets):** Attach a Hugging Face **Storage Bucket** (mounted at `/data`) so all your project workspaces, Git checkouts, chat archives, CLI credentials, Skills, and MCP server sources persist across Space restarts and rebuilds — without filling up your laptop or phone storage. Agent Web's `scripts/entrypoint.sh` and `agentweb-install` are built specifically for this setup, automatically keeping source files on `/data` while rebuilding fast runtimes (`node_modules`, virtualenvs, MCP binaries) on local disk (`$AGENTWEB_LOCAL`) on startup.
- **Affordable Cloud Compute (~$0.03/hr) & Headless-First Efficiency:** You can run an **8 vCPU / 32 GB RAM** Space for around **$0.03/hour** — plenty of power for multiple coding agents, builds, test suites, and background automation. Heavier visual/3D workloads (such as giving an AI agent a virtual display to drive **Blender** or other GUI apps) may require upgrading to a **GPU** Space, so for the best cost-efficiency on CPU Spaces, stick to **headless (no-display) CLI tools** whenever possible.
- **Zero-Ops HTTPS, WebSockets & Mobile PWA Access:** Every Space gets a managed `https://<space>.hf.space` endpoint with TLS, WebSocket support, and an encrypted Secrets panel out of the box. No VPS provisioning, Nginx/Caddy reverse-proxy config, SSL renewals, or firewall tweaks — just deploy, set `APP_PASSWORD`, and install it to your phone's home screen.
- **Clean, Isolated Sandbox:** Running autonomous coding agents (especially in `bypassPermissions` mode) inside a dedicated cloud container keeps your personal machine completely safe from accidental shell commands, global dependency conflicts, or OS clutter.

---

## Quick Start

### Option 1: Hugging Face Spaces (Recommended — Best Environment)

1. Create a new **Docker** Space on [huggingface.co/spaces](https://huggingface.co/spaces) (you can keep it **Private** or **Public** — Agent Web protects both UI and terminal behind `APP_PASSWORD`).
2. Push this repository to your Space.
3. In **Space Settings → Variables and secrets**, add `APP_PASSWORD` as a Secret (plus optional `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GITHUB_TOKEN`, `HF_TOKEN`).
4. *(Highly Recommended)* Attach a **Storage Bucket** mounted at `/data` in Space Settings so all sessions, logins, skills, and MCP servers persist seamlessly across restarts.
5. Open your Space URL (or install it as a mobile PWA), sign in with `APP_PASSWORD`, create a workspace session, and start coding.

### Option 2: Docker Compose (Self-Hosted Server / VPS)

```bash
git clone https://github.com/Waifuhtr/agent-web.git
cd agent-web
cp .env.example .env
# Edit .env and set a strong APP_PASSWORD (and optional API keys)
docker compose up -d --build
```

Open `http://localhost:7860`, sign in with your `APP_PASSWORD`, create a session, and either:
- Set `ANTHROPIC_API_KEY` in `.env`, **or**
- Open the **Terminal** tab and run `claude` to sign in interactively.

> **Lightweight build:** Set `INSTALL_PLAYWRIGHT=0` build arg if you do not need headless Chrome / Playwright MCP.

### Option 3: Run Locally with Node.js (≥ 20)

Make sure `git`, `tmux`, and `@anthropic-ai/claude-code` are installed on your machine:

```bash
git clone https://github.com/Waifuhtr/agent-web.git
cd agent-web
npm install
APP_PASSWORD=change-me npm start
```

---

## Managing Skills & MCP Servers

### Installing Skills
- **From the UI:** Open the sidebar → **Skills** → paste any GitHub repository or subfolder URL containing a `SKILL.md` → choose **User (all sessions)** or **Project (this session)** → install.
- **From the filesystem:** Place skills in `~/.claude/skills/<name>/SKILL.md` (global) or `<session>/.claude/skills/<name>/SKILL.md` (project-only).

### Installing & Managing MCP Servers
- **Remote HTTPS / OAuth MCP servers:** Open the model pill → **MCP servers** → add a remote `https://` server → tap **Sign in** to complete OAuth directly in the browser.
- **Local stdio MCP servers (restart-safe):** Run `agentweb-install` in the Terminal tab or let Claude run it:
  ```bash
  agentweb-install mcp filesystem --npm @modelcontextprotocol/server-filesystem \
    --run "npx -y @modelcontextprotocol/server-filesystem $HOME"

  agentweb-install mcp my-server --git https://github.com/org/my-mcp-server.git
  agentweb-install help
  ```
- **Guardrail against `/tmp` installs:** Managed Claude Code hooks (`scripts/mcp-tmp-guard.js`) warn and block accidentally registering MCP servers from `/tmp` so servers don't vanish on restart.
- **Multi-engine sync:** User-scope MCP servers configured in `~/.claude.json` are automatically synced to OpenAI Codex (`~/.codex/config.toml`) when Codex is used.

---

## Architecture Overview

```text
Browser / Mobile PWA (public/)
  ├── index.html, chat.js, panels.js, app.js, i18n.js (11 languages), theme.js
  └── WebSocket /ws/chat/:session & /ws/:session (xterm.js)
         │
Express + WebSocket Server (server/)
  ├── index.js        HTTP API, Auth, CSP, WebSocket routing
  ├── chat.js         Claude Agent SDK + Codex / Gemini / OpenCode orchestration
  ├── sessions.js     Per-workspace tmux + node-pty terminals
  ├── memory.js       Automatic MAP.md symbol/dependency graph & Read Guard
  ├── crossproject.js Cross-project search, SHARED.md & localhost task relay
  ├── skills.js       GitHub Skill installer & user/project skill manager
  ├── workspace.js    Sandboxed file explorer, editor, zip & Git operations
  ├── auth.js         Signed cookies, rate limiting, logout-all
  └── redact.js       Secret & token masking across logs and chat history
         │
Built-in MCP & Lifecycle Scripts (scripts/)
  ├── agentweb-mcp.js     Built-in MCP server (share_file, note_file, log_change, project_*, ask_*)
  ├── agentweb-install.js Restart-safe MCP & CLI installer for containers/buckets
  ├── setup-mcp.js        Managed baseline MCP config (agentweb, playwright, github)
  └── entrypoint.sh       Storage detection, credential helpers, startup repair
```

---

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `APP_PASSWORD` | **Yes** | — | Web UI & terminal login password (stripped from child shells/agents). |
| `PORT` | No | `7860` | HTTP server port. |
| `SESSION_SECRET` | No | random | Cookie HMAC signing secret (set for stable cookies across restarts). |
| `WORKSPACE_ROOT` | No | `$HOME/workspace` | Root folder where session workspaces are created. |
| `AGENTWEB_LANGUAGE` | No | `auto` | Default agent reply language (`auto`, `en`, `tr`, `zh`, `es`, `fr`, `de`, `ja`, `ko`, `pt`, `ru`, `hi`). |
| `AGENTWEB_PUBLIC_URL` | No | — | Public HTTPS origin when behind a reverse proxy (for MCP OAuth callbacks). |
| `ANTHROPIC_API_KEY` | No | — | Anthropic API key (optional if signing into Claude Code interactively). |
| `GEMINI_API_KEY` | No | — | Enables Google Gemini CLI engine and `ask_gemini` helper. |
| `OPENAI_API_KEY` | No | — | Enables OpenAI Codex CLI (optional if signing in via `codex login --device-auth`). |
| `GITHUB_TOKEN` / `GH_TOKEN` | No | — | Used by Git credential helper and GitHub MCP server. |
| `HF_TOKEN` | No | — | Used by Hugging Face Git credential helper. |

See [docs/SETUP.md](docs/SETUP.md) for reverse-proxy, HTTPS, and advanced storage notes.

---

## Standalone Memory MCP Server

Want only the automatic `MAP.md` symbol/dependency map and project memory for **Claude Code, Cursor, Codex, or Gemini CLI** without running the full web app? Check out **[agentweb-memory](https://github.com/Waifuhtr/agentweb-memory)** — a zero-dependency MCP server & CLI extracted from Agent Web (`npx -y github:Waifuhtr/agentweb-memory`).

---

## Development & Tests

```bash
npm test
```

All core unit tests run with Node's built-in `node:test` runner and require zero network access or external credentials.

---

## Contributing & Security

- Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines and good starter ideas.
- Found a security issue? Please read [SECURITY.md](SECURITY.md) before opening a public issue.
- Licensed under the [MIT License](LICENSE).
