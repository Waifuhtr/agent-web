# Contributing to Agent Web

Thank you for your interest in contributing to **Agent Web**!

## Getting Started

1. Fork the repository and create a feature branch from `main`.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run syntax checks and unit tests before opening a pull request:
   ```bash
   for f in server/*.js scripts/*.js public/*.js; do node -c "$f"; done
   npm test
   ```

## Guidelines

- **Keep dependencies minimal:** Agent Web intentionally avoids heavy frontend build steps and unnecessary runtime dependencies so it stays fast and easy to self-host.
- **Security first:** Never expose `APP_PASSWORD`, `SESSION_SECRET`, or user tokens to client logs, chat history, or subprocesses. Always validate session names and resolve paths inside workspace boundaries (`server/workspace.js`).
- **Respect upstream ToS:** Do not add undocumented/internal API scrapers or credential-bypass hooks for third-party services. Integrate only via official SDKs, CLIs, and documented APIs.
- **Translations (`public/i18n.js`):** New UI strings should default to English (`en`) and keep keys synchronized across the supported languages in `public/i18n.js`.
- **Tests:** Add or update unit tests in `tests/` for server logic, MCP tools, memory/map parsing, and i18n coverage.

## Good First Contributions

- Expanding full i18n coverage to additional modal/panel sub-strings in `public/panels.js` and `public/chat.js`
- Adding new color themes in `public/style.css` and `public/theme.js`
- Improving language symbol extractors in `server/memory.js` (e.g. Rust, Go, C#, Swift)
- Adding unit tests for `server/skills.js` and `server/workspace.js`
