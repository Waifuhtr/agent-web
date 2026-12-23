(function () {
  const $ = (id) => document.getElementById(id);
  const t = (k, v) => (window.AgentI18n ? window.AgentI18n.t(k, v) : k);
  const sessionListEl = $('sessionList');
  const newSessionForm = $('newSessionForm');
  const newSessionName = $('newSessionName');
  const activeSessionLabel = $('activeSessionLabel');
  const runDot = $('runDot');
  const emptyState = $('emptyState');
  const chatView = $('chatView');
  const terminalView = $('terminalView');
  const terminalEl = $('terminal');
  const logoutBtn = $('logoutBtn');
  const sidebarEl = $('sidebar');
  const sidebarBackdrop = $('sidebarBackdrop');
  const menuBtn = $('menuBtn');
  const closeSidebarBtn = $('closeSidebarBtn');
  const keyToolbar = $('keyToolbar');
  const viewSwitch = $('viewSwitch');
  const newChatBtn = $('newChatBtn');
  const toolNav = $('toolNav');

  const KEY_SEQUENCES = {
    esc: '\x1b',
    tab: '\t',
    ctrlc: '\x03',
    up: '\x1b[A',
    down: '\x1b[B',
    left: '\x1b[D',
    right: '\x1b[C',
    enter: '\r',
    pipe: '|',
    tilde: '~',
    slash: '/',
    dash: '-',
  };
  const modifiers = { ctrl: false, alt: false };
  const VIEW_KEY = 'agentweb.view';
  const SESSION_KEY = 'agentweb.session';
  const VIEWS = ['chat', 'terminal'];

  let activeName = null;
  let activeView = VIEWS.includes(readPref(VIEW_KEY)) ? readPref(VIEW_KEY) : 'chat';
  let sessions = [];

  let term = null;
  let fitAddon = null;
  let socket = null;
  let resizeObserver = null;

  function readPref(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writePref(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      // ignore storage errors
    }
  }

  function syncAppHeight() {
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    document.documentElement.style.setProperty('--app-height', `${Math.round(height)}px`);
    if (vv && vv.offsetTop) window.scrollTo(0, 0);
  }

  syncAppHeight();
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncAppHeight);
    window.visualViewport.addEventListener('scroll', syncAppHeight);
  }
  window.addEventListener('resize', syncAppHeight);
  window.addEventListener('orientationchange', () => setTimeout(syncAppHeight, 300));

  function redirectToLogin() {
    window.location.href = '/login.html';
  }

  async function api(url, options) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    if (res.status === 401) {
      redirectToLogin();
      throw new Error('unauthorized');
    }
    return res;
  }

  function relTime(ts) {
    const diff = Math.max(0, Date.now() - ts);
    const min = Math.round(diff / 60000);
    if (min < 1) return t('just_now');
    if (min < 60) return t('min_ago', { n: min });
    const h = Math.round(min / 60);
    if (h < 24) return t('hr_ago', { n: h });
    const d = Math.round(h / 24);
    return d < 30 ? t('day_ago', { n: d }) : new Date(ts).toLocaleDateString();
  }

  function openSidebarDrawer() {
    sidebarEl.classList.add('open');
    sidebarBackdrop.classList.add('open');
    loadSessions().catch(() => {});
  }

  function closeSidebarDrawer() {
    sidebarEl.classList.remove('open');
    sidebarBackdrop.classList.remove('open');
  }

  menuBtn.addEventListener('click', openSidebarDrawer);
  closeSidebarBtn.addEventListener('click', closeSidebarDrawer);
  sidebarBackdrop.addEventListener('click', closeSidebarDrawer);

  async function loadSessions() {
    const res = await api('/api/sessions');
    sessions = await res.json();
    renderSessionList();
    return sessions;
  }

  function renderSessionList() {
    sessionListEl.replaceChildren();
    if (!sessions.length) {
      const hint = document.createElement('div');
      hint.className = 'session-hint';
      hint.textContent = t('no_sessions_hint');
      sessionListEl.appendChild(hint);
      return;
    }
    for (const s of sessions) {
      const item = document.createElement('div');
      item.className = `session-item${s.name === activeName ? ' active' : ''}`;
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      const dot = document.createElement('span');
      dot.className = 'session-dot';
      dot.hidden = !s.running;
      const label = document.createElement('span');
      label.className = 'label';
      const title = document.createElement('span');
      title.className = 'session-title';
      title.textContent = s.title || s.name;
      label.appendChild(title);
      const preview = [];
      if (s.chatTitle) preview.push(s.chatTitle);
      if (s.lastActivity) preview.push(relTime(s.lastActivity));
      if (preview.length || s.title) {
        const sub = document.createElement('span');
        sub.className = 'session-sub';
        sub.textContent = [s.title ? s.name : '', ...preview].filter(Boolean).join(' · ');
        label.appendChild(sub);
      }
      const ren = document.createElement('button');
      ren.type = 'button';
      ren.className = 'del ren';
      ren.textContent = t('rename');
      ren.setAttribute('aria-label', `${t('rename')} ${s.name}`);
      ren.addEventListener('click', async (e) => {
        e.stopPropagation();
        const next = window.prompt(t('rename_prompt'), s.title || '');
        if (next === null) return;
        await api(`/api/sessions/${encodeURIComponent(s.name)}`, { method: 'PATCH', body: JSON.stringify({ title: next }) }).catch(() => {});
        if (activeName === s.name) activeSessionLabel.textContent = next.trim() || s.name;
        loadSessions().catch(() => {});
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = t('delete');
      del.setAttribute('aria-label', `${t('delete')} ${s.name}`);
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!window.confirm(t('delete_session_confirm', { name: s.name }))) return;
        await api(`/api/sessions/${encodeURIComponent(s.name)}`, { method: 'DELETE' });
        if (activeName === s.name) closeSession();
        loadSessions().catch(() => {});
      });
      item.append(dot, label, ren, del);
      item.addEventListener('click', () => openSession(s.name));
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openSession(s.name);
        }
      });
      sessionListEl.appendChild(item);
    }
  }

  function openSession(name) {
    closeSidebarDrawer();
    if (activeName === name) return;
    closeTerminal();
    window.ChatView.close();
    activeName = name;
    writePref(SESSION_KEY, name);
    const entry = sessions.find((x) => x.name === name);
    activeSessionLabel.textContent = (entry && entry.title) || name;
    updateToolNav();
    runDot.hidden = true;
    emptyState.hidden = true;
    viewSwitch.hidden = false;
    renderSessionList();
    window.ChatView.open(name);
    showView(activeView, true);
  }

  function closeSession() {
    closeTerminal();
    window.ChatView.close();
    activeName = null;
    writePref(SESSION_KEY, null);
    activeSessionLabel.textContent = t('select_session');
    updateToolNav();
    runDot.hidden = true;
    viewSwitch.hidden = true;
    newChatBtn.hidden = true;
    chatView.hidden = true;
    terminalView.hidden = true;
    emptyState.hidden = false;
    renderSessionList();
  }

  function showView(view, force) {
    if (!activeName) return;
    if (!VIEWS.includes(view)) view = 'chat';
    if (view === activeView && !force) return;
    activeView = view;
    writePref(VIEW_KEY, view);
    for (const b of viewSwitch.querySelectorAll('button[data-view]')) {
      const on = b.dataset.view === view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    chatView.hidden = view !== 'chat';
    terminalView.hidden = view !== 'terminal';
    newChatBtn.hidden = view !== 'chat';
    if (view === 'terminal') openTerminal(activeName);
    else closeTerminal();
    if (view === 'chat') window.ChatView.open(activeName);
  }

  viewSwitch.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-view]');
    if (b) showView(b.dataset.view);
  });

  newChatBtn.addEventListener('click', () => {
    if (!activeName) return;
    if (window.ChatView.hasMessages() && !window.confirm(t('new_chat_confirm'))) return;
    window.ChatView.newChat();
  });

  function updateToolNav() {
    for (const b of toolNav.querySelectorAll('button[data-panel]')) {
      b.disabled = b.hasAttribute('data-needs-session') && !activeName;
    }
  }

  toolNav.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-panel]');
    if (!b || b.disabled) return;
    closeSidebarDrawer();
    window.AgentPanels.open(b.dataset.panel, { session: activeName });
  });
  updateToolNav();

  window.AgentApp = {
    session: () => activeName,
    showTerminal: (command) => {
      if (!activeName) return;
      showView('terminal');
      if (command) setTimeout(() => sendRaw(command), 800);
    },
    reloadSessions: () => loadSessions().catch(() => {}),
  };

  window.ChatView.onStatus((status) => {
    const running = !!(status && status.running);
    runDot.hidden = !running;
    const entry = sessions.find((s) => s.name === activeName);
    if (entry && entry.running !== running) {
      entry.running = running;
      renderSessionList();
    }
  });

  if (window.AgentI18n) {
    window.AgentI18n.onChange(() => {
      if (!activeName) activeSessionLabel.textContent = t('select_session');
      renderSessionList();
    });
  }

  function sendRaw(str) {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(new TextEncoder().encode(str));
    }
    if (term) term.focus();
  }

  function setModifier(name, on) {
    modifiers[name] = on;
    const b = keyToolbar.querySelector(`button[data-mod="${name}"]`);
    if (b) b.classList.toggle('on', on);
  }

  function withModifiers(data) {
    if (!modifiers.ctrl && !modifiers.alt) return data;
    let out = data;
    if (modifiers.ctrl && data.length === 1) {
      const code = data.toUpperCase().charCodeAt(0);
      if (code >= 64 && code <= 95) out = String.fromCharCode(code - 64);
      else if (data === ' ') out = '\x00';
    }
    if (modifiers.alt) out = `\x1b${out}`;
    setModifier('ctrl', false);
    setModifier('alt', false);
    return out;
  }

  keyToolbar.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mod) {
      setModifier(b.dataset.mod, !modifiers[b.dataset.mod]);
      if (term) term.focus();
      return;
    }
    if (b.dataset.tmux) {
      if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'tmux', action: b.dataset.tmux }));
      if (term) term.focus();
      return;
    }
    if (b.dataset.action === 'copy') {
      if (term && term.hasSelection()) {
        const ok = await copyText(term.getSelection());
        flashButton(b, ok ? '✓' : '✕');
        term.clearSelection();
      } else {
        openCopyView();
      }
      return;
    }
    if (b.dataset.action === 'paste') {
      try {
        const text = await navigator.clipboard.readText();
        if (text) sendRaw(text);
      } catch {
        window.alert(t('clipboard_denied'));
      }
      return;
    }
    const seq = KEY_SEQUENCES[b.dataset.key];
    if (seq) sendRaw(b.dataset.key.length > 1 && seq.length > 1 ? seq : withModifiers(seq));
  });

  keyToolbar.addEventListener('mousedown', (e) => e.preventDefault());

  terminalEl.addEventListener('click', () => {
    if (term) term.focus();
  });

  async function copyText(text) {
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
      return ok;
    }
  }

  function flashButton(b, text) {
    const old = b.textContent;
    b.textContent = text;
    setTimeout(() => {
      b.textContent = old;
    }, 1200);
  }

  async function openCopyView() {
    if (!activeName) return;
    let text = '';
    try {
      const res = await api(`/api/terminal-text/${encodeURIComponent(activeName)}`, { headers: {} });
      text = res.ok ? await res.text() : '';
      if (!res.ok) {
        window.alert(t('terminal_text_failed'));
        return;
      }
    } catch {
      return;
    }
    const overlay = document.createElement('div');
    overlay.className = 'copy-view';
    const bar = document.createElement('div');
    bar.className = 'copy-view-bar';
    const title = document.createElement('span');
    title.className = 'copy-view-title';
    title.textContent = t('select_and_copy');
    const copySel = document.createElement('button');
    copySel.type = 'button';
    copySel.textContent = t('copy_selection');
    const copyAll = document.createElement('button');
    copyAll.type = 'button';
    copyAll.textContent = t('copy_all');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', t('close'));
    bar.append(title, copySel, copyAll, closeBtn);
    const box = document.createElement('textarea');
    box.className = 'copy-view-text';
    box.readOnly = true;
    box.spellcheck = false;
    box.value = text;
    overlay.append(bar, box);
    document.body.appendChild(overlay);
    box.scrollTop = box.scrollHeight;
    const close = () => {
      overlay.remove();
      if (term) term.focus();
    };
    closeBtn.addEventListener('click', close);
    copyAll.addEventListener('click', async () => flashButton(copyAll, (await copyText(box.value)) ? '✓' : '✕'));
    copySel.addEventListener('click', async () => {
      const sel = box.value.slice(box.selectionStart, box.selectionEnd) || String(window.getSelection() || '');
      if (!sel) {
        flashButton(copySel, t('select_first'));
        return;
      }
      flashButton(copySel, (await copyText(sel)) ? '✓' : '✕');
    });
  }

  function sendResize() {
    if (!term || !fitAddon || terminalView.hidden) return;
    try {
      fitAddon.fit();
    } catch {
      return;
    }
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
    }
  }

  function openTerminal(name) {
    closeTerminal();
    const small = window.matchMedia('(max-width: 600px)').matches;
    term = new Terminal({
      cursorBlink: true,
      macOptionClickForcesSelection: true,
      rightClickSelectsWord: true,
      fontSize: small ? 13 : 14,
      fontFamily: 'Menlo, Consolas, "Courier New", monospace',
      theme: document.documentElement.dataset.theme === 'light'
        ? { background: '#ffffff', foreground: '#1f2328', cursor: '#1f2328', selectionBackground: '#b6d7ff' }
        : { background: '#0d1117', foreground: '#c9d1d9' },
    });
    fitAddon = new FitAddon.FitAddon();
    term.loadAddon(fitAddon);
    term.open(terminalEl);
    const current0 = term;
    current0.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      const key = e.key.toLowerCase();
      if (((e.ctrlKey && e.shiftKey) || e.metaKey) && key === 'c' && current0.hasSelection()) {
        copyText(current0.getSelection());
        return false;
      }
      return true;
    });
    if (!window.matchMedia('(pointer: coarse)').matches) {
      current0.onSelectionChange(() => {
        if (current0.hasSelection()) copyText(current0.getSelection());
      });
    }
    sendResize();
    if (!window.matchMedia('(pointer: coarse)').matches) term.focus();

    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const sock = new WebSocket(`${proto}://${window.location.host}/ws/${encodeURIComponent(name)}`);
    sock.binaryType = 'arraybuffer';
    socket = sock;
    const current = term;

    sock.addEventListener('open', sendResize);
    sock.addEventListener('message', (event) => {
      if (socket !== sock) return;
      current.write(typeof event.data === 'string' ? event.data : new Uint8Array(event.data));
    });
    sock.addEventListener('close', () => {
      if (socket === sock) current.write(`\r\n\r\n${t('terminal_closed')}\r\n`);
    });

    current.onData((data) => {
      if (sock.readyState === WebSocket.OPEN) sock.send(new TextEncoder().encode(withModifiers(data)));
    });

    resizeObserver = new ResizeObserver(() => sendResize());
    resizeObserver.observe(terminalEl);
  }

  function closeTerminal() {
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (socket) {
      const sock = socket;
      socket = null;
      sock.close();
    }
    if (term) {
      term.dispose();
      term = null;
    }
    fitAddon = null;
  }

  newSessionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = newSessionName.value.trim();
    if (!name) return;
    const res = await api('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    if (res.ok) {
      newSessionName.value = '';
      newSessionName.blur();
      await loadSessions();
      openSession(name);
    } else {
      const body = await res.json().catch(() => ({}));
      window.alert(body.error || t('create_session_failed'));
    }
  });

  logoutBtn.addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    redirectToLogin();
  });

  setInterval(() => {
    if (!document.hidden) loadSessions().catch(() => {});
  }, 120000);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'open-session' && e.data.session && sessions.some((s) => s.name === e.data.session)) openSession(e.data.session);
    });
  }

  loadSessions()
    .then((list) => {
      const fromUrl = new URLSearchParams(window.location.search).get('s');
      if (fromUrl) window.history.replaceState(null, '', '/');
      const saved = fromUrl || readPref(SESSION_KEY);
      const target = list.find((s) => s.name === saved) || (list.length === 1 ? list[0] : null);
      if (target) openSession(target.name);
      else if (!list.length && window.matchMedia('(max-width: 768px)').matches) openSidebarDrawer();
    })
    .catch(() => {});
})();
