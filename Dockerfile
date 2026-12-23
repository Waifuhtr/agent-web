FROM node:22-trixie-slim

ENV DEBIAN_FRONTEND=noninteractive

# Core CLI dependencies: git, tmux (persistent terminal), python3/uv (for Python MCP servers),
# build-essential (node-pty native build), ripgrep (fast code search).
RUN apt-get update && apt-get install -y --no-install-recommends \
        git \
        tmux \
        python3 \
        python3-pip \
        curl \
        ca-certificates \
        build-essential \
        ripgrep \
        openssh-client \
        procps \
    && rm -rf /var/lib/apt/lists/*

RUN pip3 install --no-cache-dir --break-system-packages uv

# GitHub CLI (gh) for repository operations and browserless `gh auth login`.
RUN mkdir -p -m 755 /etc/apt/keyrings \
    && curl -fsSL -o /etc/apt/keyrings/githubcli-archive-keyring.gpg https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    && chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
        > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/*

# Optional headless Chrome for Playwright MCP browser automation.
ARG INSTALL_PLAYWRIGHT=1
RUN if [ "$INSTALL_PLAYWRIGHT" = "1" ]; then \
        curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \
        && apt-get update \
        && apt-get install -y --no-install-recommends /tmp/chrome.deb fonts-noto-color-emoji \
        && rm -f /tmp/chrome.deb \
        && rm -rf /var/lib/apt/lists/* \
        && npm install -g @playwright/mcp \
        && npm cache clean --force; \
    fi

# Coding agent CLIs: Claude Code (required), plus optional Gemini CLI and OpenAI Codex CLI.
RUN npm install -g @anthropic-ai/claude-code @google/gemini-cli @openai/codex \
    && npm cache clean --force

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY server ./server
COPY public ./public
COPY scripts ./scripts

# Managed Claude Code rules & /tmp MCP guard hook.
COPY scripts/claude-managed/ /etc/claude-code/
COPY scripts/agentweb-profile.sh /etc/profile.d/agentweb.sh

RUN chmod +x scripts/entrypoint.sh scripts/agentweb-mcp.js \
        scripts/github-mcp-headers scripts/git-credential-github scripts/git-credential-huggingface \
        scripts/mcp-tmp-guard scripts/mcp-tmp-guard.js \
        scripts/agentweb-install.js scripts/agentweb-boot.js scripts/agentweb-record-hook scripts/agentweb-mcp-run \
    && ln -sf /app/scripts/agentweb-install.js /usr/local/bin/agentweb-install \
    && ln -sf /app/scripts/agentweb-mcp-run /usr/local/bin/agentweb-mcp-run \
    && chmod 644 /etc/claude-code/CLAUDE.md /etc/claude-code/managed-settings.json /etc/profile.d/agentweb.sh

RUN mkdir -p /home/node/workspace /home/node/.agentweb-local \
    && chown -R node:node /app /home/node

USER node
ENV HOME=/home/node
ENV PATH="/home/node/.local/bin:${PATH}"
ENV RTK_TELEMETRY_DISABLED=1

EXPOSE 7860

HEALTHCHECK --interval=60s --timeout=5s --start-period=45s --retries=3 \
    CMD curl -fsS http://127.0.0.1:7860/healthz >/dev/null || exit 1

ENTRYPOINT ["/app/scripts/entrypoint.sh"]
