# Agent Web (/etc/profile.d/agentweb.sh): login shells (the Terminal tab) get
# the same setup as the chat's Claude. The Storage Bucket keeps plain files
# but not symlinks or execute permissions, so runnable copies, caches and uv
# tools live on local disk ($AGENTWEB_LOCAL) and are rebuilt at every start;
# `agentweb-install help` explains how to install things that last.
export AGENTWEB_LOCAL="${AGENTWEB_LOCAL:-/home/node/.agentweb-local}"
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) PATH="$HOME/.local/bin:$PATH" ;;
esac
case ":$PATH:" in
  *":$AGENTWEB_LOCAL/bin:"*) ;;
  *) PATH="$AGENTWEB_LOCAL/bin:$PATH" ;;
esac
export PATH
export NPM_CONFIG_PREFIX="$HOME/.local"
export npm_config_cache="$AGENTWEB_LOCAL/cache/npm"
export UV_CACHE_DIR="$AGENTWEB_LOCAL/cache/uv"
export UV_PYTHON_INSTALL_DIR="$AGENTWEB_LOCAL/uv-python"
export UV_TOOL_DIR="$AGENTWEB_LOCAL/uv-tools"
export UV_TOOL_BIN_DIR="$AGENTWEB_LOCAL/bin"
export PIP_CACHE_DIR="$AGENTWEB_LOCAL/cache/pip"
export COREPACK_HOME="$AGENTWEB_LOCAL/corepack"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# The terminal's `claude` (npm, image) does not update itself: with npm
# writing to ~/.local it would put a few hundred MB on the bucket each
# release. Rebuilding the Space installs the pinned one.
export DISABLE_AUTOUPDATER=1
export AGY_CLI_DISABLE_AUTO_UPDATE="${AGY_CLI_DISABLE_AUTO_UPDATE:-1}"
export PYTHON_KEYRING_BACKEND="${PYTHON_KEYRING_BACKEND:-keyrings.alt.file.PlaintextKeyring}"
