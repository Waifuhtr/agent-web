#!/bin/bash
set -euo pipefail

DATA_DIR="/data"
PERSIST=0

# Detect whether /data is a real mounted volume or Storage Bucket by comparing
# its device ID against the root filesystem.
if [ -d "$DATA_DIR" ]; then
  root_dev="$(stat -c %d / 2>/dev/null || echo root)"
  data_dev="$(stat -c %d "$DATA_DIR" 2>/dev/null || echo data)"
  if [ "$root_dev" != "$data_dev" ]; then
    PERSIST=1
  fi
fi

if [ "$PERSIST" = "1" ]; then
  export HOME="${HOME_OVERRIDE:-$DATA_DIR/home}"
  export WORKSPACE_ROOT="${WORKSPACE_ROOT:-$DATA_DIR/workspace}"
  mkdir -p "$HOME" "$WORKSPACE_ROOT"
  echo "[entrypoint] Persistent storage detected at $DATA_DIR (HOME=$HOME)"
else
  export HOME="${HOME:-/home/node}"
  export WORKSPACE_ROOT="${WORKSPACE_ROOT:-$HOME/workspace}"
  mkdir -p "$WORKSPACE_ROOT"
  echo "[entrypoint] Notice: /data is not mounted. Running with local container storage (HOME=$HOME)."
fi

mkdir -p "$HOME/.claude"

# Fast local disk for caches, symlinks, and rebuilt MCP runtimes (useful when
# $HOME sits on a Storage Bucket that strips symlinks/exec bits).
export AGENTWEB_LOCAL="${AGENTWEB_LOCAL:-/home/node/.agentweb-local}"
mkdir -p "$AGENTWEB_LOCAL/bin" "$AGENTWEB_LOCAL/cache"

export PATH="$AGENTWEB_LOCAL/bin:$HOME/.local/bin:$PATH"
export NPM_CONFIG_PREFIX="$HOME/.local"
export AGENTWEB_PERSISTENT="$PERSIST"
export npm_config_cache="$AGENTWEB_LOCAL/cache/npm"
export UV_CACHE_DIR="$AGENTWEB_LOCAL/cache/uv"
export UV_PYTHON_INSTALL_DIR="$AGENTWEB_LOCAL/uv-python"
export UV_TOOL_DIR="$AGENTWEB_LOCAL/uv-tools"
export UV_TOOL_BIN_DIR="$AGENTWEB_LOCAL/bin"
export PIP_CACHE_DIR="$AGENTWEB_LOCAL/cache/pip"
export COREPACK_HOME="$AGENTWEB_LOCAL/corepack"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export MCP_TIMEOUT="${MCP_TIMEOUT:-120000}"
mkdir -p "$HOME/.local/bin" "$HOME/mcp-servers"

if ! grep -q "Agent Web terminal" "$HOME/.bashrc" 2>/dev/null; then
  cat >> "$HOME/.bashrc" <<'EOF'
echo "Agent Web terminal ready. Run 'claude' to sign in or start Claude Code."
EOF
fi

# Configure git credential helpers for github.com and huggingface.co unless
# the user already configured custom helpers.
for spec in "github.com|!/app/scripts/git-credential-github" "huggingface.co|!/app/scripts/git-credential-huggingface"; do
  host="${spec%%|*}"
  helper="${spec#*|}"
  current_helpers="$(git config --global --get-all "credential.https://$host.helper" 2>/dev/null || true)"
  if [ -z "$current_helpers" ]; then
    git config --global "credential.https://$host.helper" "$helper" \
      || echo "[entrypoint] Warning: could not configure git credential helper for $host."
  fi
done

# Apply managed user-scope MCP servers (Playwright, Agent Web tools, GitHub),
# optional rtk hook, and startup symlink/MCP repair.
node /app/scripts/setup-mcp.js || echo "[entrypoint] Warning: could not apply default MCP config."
node /app/scripts/setup-rtk.js || echo "[entrypoint] Warning: could not apply rtk config."
node /app/scripts/agentweb-boot.js || echo "[entrypoint] Warning: startup restore did not finish cleanly."

exec node /app/server/index.js
