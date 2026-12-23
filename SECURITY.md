# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Agent Web (for example: authentication bypass, path traversal, WebSocket Origin bypass, XSS, or secret leakage), please **do not** open a public GitHub issue.

Instead, report it privately via GitHub's **Security Advisories** ("Report a vulnerability" in the Security tab) with:
- A clear description of the issue and affected files
- Steps to reproduce or a minimal proof of concept
- Any suggested mitigation

We will review and respond as quickly as possible.

## Deployment Security Notes

- Agent Web provides full shell and file access inside the container/host for authenticated users. Always protect it with a strong `APP_PASSWORD` and serve it over HTTPS when exposed on a network.
- Never share `APP_PASSWORD` or session cookies. Use **Settings → Sign out on all devices** to revoke all active sessions immediately.
