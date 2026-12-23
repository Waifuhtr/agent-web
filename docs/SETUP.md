# Agent Web — Setup & Deployment Guide

This guide covers deploying on **Hugging Face Spaces (recommended)**, Docker Compose on a VPS, local Node.js installation, reverse-proxy HTTPS setup, and multi-engine configuration.

---

## 1. Hugging Face Spaces (Recommended — Best Environment)

[Hugging Face Spaces](https://huggingface.co/spaces) (Docker SDK) is the best place to run Agent Web:
- **Fast cloud internet:** Git clones, `npm`/`pip`/`uv` installs, and large downloads run at data-center speeds instead of your home/mobile network.
- **Persistent cloud storage:** A Storage Bucket mounted at `/data` keeps all your workspaces, chat history, logins, skills, and MCP servers across container restarts without consuming local device disk space.
- **Affordable cloud compute (~$0.03/hr) + ready-to-use HTTPS:** An **8 vCPU / 32 GB RAM** Space costs around **$0.03/hour**, easily handling multi-agent coding and builds, while `*.hf.space` provides automatic HTTPS + WebSockets for mobile PWA access and MCP OAuth callbacks. Heavier workloads — such as giving an AI agent a virtual display to run **Blender** — may require a **GPU** Space, so prefer **headless (no-display) tools** for everyday CPU-tier work.
- **Isolated sandbox:** Keeps autonomous agent commands cleanly separated from your personal laptop.

### Setup Steps
1. Create a new Space on [huggingface.co/spaces](https://huggingface.co/spaces) with **SDK: Docker**.
2. Push this repository to your Space.
3. In **Settings → Variables and secrets**, add:
   - `APP_PASSWORD` (Secret — required)
   - `SESSION_SECRET` (Secret — optional, keeps login cookies valid across restarts)
   - Optional API keys: `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GITHUB_TOKEN`, `HF_TOKEN`
4. *(Recommended)* Attach a **Storage Bucket** mounted at `/data`.
   - `scripts/entrypoint.sh` automatically detects `/data` and sets `HOME=/data/home` and `WORKSPACE_ROOT=/data/workspace`.
   - Because Storage Buckets do not preserve symlinks or execute bits, use `agentweb-install` to install stdio MCP servers and keep caches/venvs under `$AGENTWEB_LOCAL`.

---

## 2. Docker Compose (Self-Hosted Server / VPS)

```bash
git clone https://github.com/Waifuhtr/agent-web.git
cd agent-web
cp .env.example .env
```

Edit `.env`:
- Set a strong `APP_PASSWORD`.
- Optionally set `SESSION_SECRET` (e.g., `openssl rand -hex 32`) so browser sessions survive container restarts.
- If serving behind Caddy / Nginx / Cloudflare Tunnel at `https://agent.example.com`, set `AGENTWEB_PUBLIC_URL=https://agent.example.com` so remote MCP OAuth callbacks return to the right URL.

Build and run:

```bash
docker compose up -d --build
```

### Reverse Proxy Notes (WebSockets)
Make sure your reverse proxy forwards `Upgrade` and `Connection` headers for `/ws/*` paths and preserves `Host` / `X-Forwarded-Host` so WebSocket Origin verification succeeds.

---

## 3. Local Node.js Installation

Prerequisites:
- Node.js ≥ 20
- `git` and `tmux`
- `@anthropic-ai/claude-code` installed globally (`npm install -g @anthropic-ai/claude-code`)
- Optional: `@google/gemini-cli`, `@openai/codex`, `opencode-ai`

```bash
npm install
export APP_PASSWORD="your-strong-password"
npm start
```

---

## 4. Signing In to Coding Agent CLIs

- **Claude Code:** Set `ANTHROPIC_API_KEY` or open the **Terminal** tab and run `claude` to sign in with your account.
- **OpenAI Codex CLI (GPT):** Set `OPENAI_API_KEY` or run `codex login --device-auth` in the **Terminal** tab.
- **Google Gemini CLI:** Set `GEMINI_API_KEY` in `.env` / Secrets.
- **OpenCode (custom/local OpenAI-compatible server):** Install `opencode-ai`, configure OpenCode, and set `OPENCODE_API_KEY` or place keys in `~/.agentweb/secrets/opencode.env`.
- **GitHub CLI (`gh`):** Set `GITHUB_TOKEN` or run `gh auth login` in the **Terminal** tab.

---

## 5. Security Checklist

- Always run behind HTTPS when exposed beyond `localhost`.
- Never commit `.env` files or API keys to git.
- Use **Settings → Sign out on all devices** (`POST /api/logout-all`) to immediately invalidate all active browser cookies if a device is lost.
- Remember that `bypassPermissions` mode allows the agent to run shell commands without asking — use it only inside isolated containers.
