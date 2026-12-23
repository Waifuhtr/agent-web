# Agent Web container

- In container environments with persistent storage (such as a mounted Docker volume or Hugging Face Space Storage Bucket at `/data`), `$HOME` and `$WORKSPACE_ROOT` survive restarts while `/tmp`, `/usr`, `/opt` and `/app` reset to the image.
- Storage Buckets preserve regular files but NOT symlinks, hard links, or execute permissions. `node_modules/.bin`, Python virtualenvs, `npm install -g` links, and `uv tool` environments stored in `$HOME` can lose their links after restart. Use these persistent workflows:
  - **MCP servers:** install with `agentweb-install mcp <name> --git <url>` (or `--dir <folder>`, `--npm <pkg>`, `--pypi <pkg>`; add `--run "<cmd>"` and `--env K=V` as needed; run `agentweb-install help`). Sources stay in `~/mcp-servers/<name>`, runnable copies rebuild on fast local disk at startup, and the server is registered globally as `agentweb-mcp-run <name>`. Remote HTTP MCP servers need no wrapper.
  - **CLI tools:** `npm install -g`, `pip install --user`, and `uv tool install` work normally; their links and permissions are restored automatically on startup.
  - **Project environments:** keep virtualenvs/caches off the bucket when possible (e.g. `UV_PROJECT_ENVIRONMENT=$AGENTWEB_LOCAL/venvs/<project>`), and put idempotent rebuild steps into `.agentweb/setup.sh` inside the session folder.
- **Skills:** install user-wide skills into `~/.claude/skills/<name>/` (shared across sessions) or project-only skills into `.claude/skills/<name>/`. They appear in the Agent Web Skills panel.
- Register user-scope MCP servers with `claude mcp add --scope user` so every session sees them.
- A running Claude process picks up MCP changes after restart (model menu -> **MCP servers** -> **Restart Claude**).
- **Project memory:** `.agentweb/MEMORY.md`, `.agentweb/HANDOFF.md`, and the auto-generated `.agentweb/MAP.md` keep durable knowledge across conversations so new chats do not re-read the entire project. Keep `MEMORY.md` and `HANDOFF.md` up to date.
