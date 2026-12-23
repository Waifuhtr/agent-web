(function () {
  const $ = (id) => document.getElementById(id);
  const els = {
    scroll: $('chatScroll'),
    list: $('chatList'),
    jump: $('jumpBtn'),
    composer: $('composer'),
    input: $('promptInput'),
    send: $('sendBtn'),
    modelPill: $('modelPill'),
    targetPill: $('targetPill'),
    modePill: $('modePill'),
    rate: $('rateBanner'),
    live: $('liveNote'),
    sheet: $('settingsSheet'),
    sheetBackdrop: $('sheetBackdrop'),
    view: $('chatView'),
    attachBtn: $('attachBtn'),
    fileInput: $('fileInput'),
    attachList: $('attachList'),
    turnStatus: $('turnStatus'),
    contextBar: $('contextBar'),
    slashPop: $('slashPop'),
    editBanner: $('editBanner'),
    mic: $('micBtn'),
  };

  const ALL_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
  const EFFORT_LABEL = { '': 'Default', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
  const EFFORT_SHORT = { low: 'Low', medium: 'Med', high: 'High', xhigh: 'XHigh', max: 'Max' };
  const EFFORT_DESC = {
    '': "Model's default reasoning level",
    low: 'Fastest; for simple tasks',
    medium: 'Balanced speed and depth',
    high: 'Deep reasoning',
    xhigh: 'Recommended for coding and long tasks',
    max: 'When accuracy matters more than cost',
  };
  const MODE_LABEL = {
    default: 'Ask before actions',
    acceptEdits: 'Auto-accept file edits',
    plan: 'Plan mode',
    auto: 'Auto (safety classifier)',
    bypassPermissions: 'Bypass all permissions',
  };
  const MODE_SHORT = { default: 'Ask', acceptEdits: 'Auto-edit', plan: 'Plan', auto: 'Auto', bypassPermissions: 'Bypass' };
  const MODE_DESC = {
    default: 'Asks for approval before file edits and shell commands',
    acceptEdits: 'Applies file edits automatically; still asks before commands',
    plan: 'Read-only planning; prepares a plan and asks for approval first',
    auto: 'A safety classifier approves or denies permissions on your behalf',
    bypassPermissions: 'Runs every tool without prompting. Use only in trusted sandboxes.',
  };
  const TOOL_LABEL = {
    Bash: 'Command',
    Read: 'Read',
    Write: 'Write',
    Edit: 'Edit',
    MultiEdit: 'Edit',
    NotebookEdit: 'Notebook',
    Glob: 'Find files',
    Grep: 'Search',
    WebFetch: 'Web',
    WebSearch: 'Web search',
    TodoWrite: 'Tasks',
    Task: 'Subagent',
    Agent: 'Subagent',
    Skill: 'Skill',
    mcp__agentweb__share_file: 'Share file',
    mcp__agentweb__note_file: 'File note',
    mcp__agentweb__log_change: 'Log change',
    mcp__agentweb__ask_gemini: 'Gemini',
    run_shell_command: 'Command',
    read_file: 'Read',
    read_many_files: 'Read',
    write_file: 'Write',
    replace: 'Edit',
    glob: 'Find files',
    grep_search: 'Search',
    search_file_content: 'Search',
    list_directory: 'Folder',
    google_web_search: 'Web search',
    web_fetch: 'Web',
    save_memory: 'Memory',
    write_todos: 'Tasks',
    run_command: 'Command',
    edit_file: 'Edit',
    manage_task: 'Task',
    ask_question: 'Question',
    generate_image: 'Image',
    view_file: 'Read',
    write_to_file: 'Write',
    replace_file_content: 'Edit',
    multi_replace_file_content: 'Edit',
    sed_file: 'Edit',
    find_by_name: 'Find files',
    list_dir: 'Folder',
    search_web: 'Web search',
    read_url_content: 'Web',
    notebook_edit: 'Notebook',
  };
  const t = (k, v) => (window.AgentI18n ? window.AgentI18n.t(k, v) : k);
  const ENGINE_LABEL = { claude: 'Claude', gemini: 'Gemini', mixed: 'Claude + Gemini', gpt: 'GPT', qwen: 'OpenCode' };
  const SIDE_ENGINES = ['gemini', 'gpt', 'qwen'];
  const ENGINE_DESC = {
    claude: () => t('engine_claude_desc'),
    gemini: () => t('engine_gemini_desc'),
    mixed: () => t('engine_mixed_desc'),
    qwen: () => t('engine_qwen_desc'),
    gpt: () => t('engine_gpt_desc'),
  };
  let mixTarget = 'claude';
  const EMOTION_PREFIX = /^$/;
  const MCP_STATUS = { connected: 'Connected', failed: 'Error', 'needs-auth': 'Sign-in required', pending: 'Connecting', disabled: 'Disabled' };
  const GITHUB_HOST_RE = /(^|\.)githubcopilot\.com$/i;
  // MCP servers defined in these places can be removed for good from the sheet.
  const REMOVABLE_SOURCES = new Set(['user', 'local', 'project']);
  const REMOVE_WHERE = {
    user: 'Removed from all sessions.',
    local: 'Removed only from this session folder.',
    project: 'Removed from this folder\'s .mcp.json.',
  };
  const REMOVE_EFFECT = {
    agentweb: 'Claude will no longer be able to share files in chat.',
    playwright: 'Claude will no longer be able to drive headless Chrome.',
    github: 'GitHub MCP tools will be removed; gh and git continue to work.',
  };
  const AUTH_ERROR_RE = /401|403|unauthori[sz]ed|forbidden|auth|registration|token/i;
  const MCP_SCOPE = {
    user: 'all sessions',
    project: 'project .mcp.json',
    local: 'this session only',
    claudeai: 'claude.ai connector',
    managed: 'managed',
    enterprise: 'managed',
    plugin: 'plugin',
  };
  const INLINE_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
  const SUGGESTIONS = ['What is in this folder?', 'Summarize this project', 'Write a clean README'];
  // Model output is untrusted (it can echo prompt-injected file contents):
  // no images (URL-based data exfiltration), no forms/inputs, no inline styles.
  const SANITIZE = {
    FORBID_TAGS: ['img', 'svg', 'math', 'style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'video', 'audio', 'source', 'picture'],
    FORBID_ATTR: ['style', 'srcset'],
  };

  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const MAX_FILES = 10;
  const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
  // Large photos are shrunk before upload: Claude sees at most ~2000px anyway
  // and the API rejects images over 5 MB.
  const IMAGE_MAX_EDGE = 2000;
  const IMAGE_MAX_BYTES = 3.5 * 1024 * 1024;

  let ws = null;
  let sessionName = null;
  let status = null;
  let connected = false;
  let closedByUs = true;
  let reconnectTimer = null;
  let reconnectDelay = 1000;
  let liveTimer = null;
  let stickToBottom = true;
  let sheetView = 'main';
  let confirmBypass = false;
  let mcpState = null;
  // MCP server name -> sign-in in progress ({ phase, authUrl, mode, error, ... }).
  const mcpAuth = new Map();
  // MCP server name -> removal or on/off switch in progress
  // ({ action: 'remove' | 'disable' | 'enable', phase: 'confirm' | 'busy' | 'removed', error }).
  const mcpEdit = new Map();
  let mcpNotice = '';
  // Re-rendering the sheet keeps its scroll position within the same view.
  let sheetShownView = null;
  let sheetToTop = false;
  let mcpReveal = '';
  let mcpRenderPending = false;
  let attachments = [];
  let attachSeq = 0;
  let clockOffset = 0;
  let tickTimer = null;
  let eventCount = 0;
  let dismissedRate = readDismissed();
  let onStatusChange = () => {};
  const toolCards = new Map();
  const permCards = new Map();
  const drafts = new Map();
  let retiredDrafts = [];
  let lastTodo = null;
  // The newest user message (it can be edited or retried).
  let lastUser = null;
  // Editing the last message: { uuid }.
  let editing = null;
  let commands = null;
  let commandsRequested = false;
  let savedPrompts = null;
  let slashItems = [];
  let slashIndex = 0;
  const listeners = new Set();

  // Other parts of the page (avatar, panels) follow the chat through this.
  function emit(type, data) {
    for (const fn of listeners) {
      try {
        fn(type, data);
      } catch (err) {
        console.error(err);
      }
    }
  }

  // ---- image viewer ----

  const lightbox = el('div', 'lightbox');
  lightbox.hidden = true;
  lightbox.setAttribute('role', 'dialog');
  lightbox.setAttribute('aria-label', 'Görsel');
  const lbImg = el('img', 'lb-img');
  const lbBar = el('div', 'lb-bar');
  const lbOpen = el('a', 'lb-btn', 'Yeni sekmede aç');
  lbOpen.target = '_blank';
  lbOpen.rel = 'noopener';
  lbBar.append(lbOpen, iconBtn('×', 'Close', closeLightbox));
  lightbox.append(lbImg, lbBar);
  document.body.appendChild(lightbox);
  // Tap the picture to see it at full size (then scroll around), tap again to fit.
  lbImg.addEventListener('click', () => lightbox.classList.toggle('zoomed'));
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  function openLightbox(src, alt) {
    lbImg.src = src;
    lbImg.alt = alt || '';
    lbOpen.href = src;
    lightbox.classList.remove('zoomed');
    lightbox.hidden = false;
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lbImg.removeAttribute('src');
  }

  function mediaUrl(id) {
    return `/api/media/${encodeURIComponent(sessionName || '')}/${encodeURIComponent(id)}`;
  }

  function formatSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024).toLocaleString('tr-TR')} KB`;
    return `${(n / (1024 * 1024)).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
  }

  function thumbButton(src, alt, cls) {
    const b = el('button', cls);
    b.type = 'button';
    b.setAttribute('aria-label', `${alt} — büyüt`);
    const img = el('img');
    img.alt = alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('load', () => {
      if (stickToBottom) scrollToBottom();
    });
    img.src = src;
    b.appendChild(img);
    b.addEventListener('click', () => openLightbox(img.src, alt));
    return { button: b, img };
  }

  if (window.marked) window.marked.use({ gfm: true, breaks: false });
  if (window.DOMPurify) {
    window.DOMPurify.addHook('afterSanitizeAttributes', (node) => {
      if (node.tagName === 'A') {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    });
  }

  function readDismissed() {
    try {
      return window.localStorage.getItem('agentweb.rateDismissed');
    } catch {
      return null;
    }
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function btn(text, cls, onClick) {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function iconBtn(text, label, onClick) {
    const b = btn(text, 'icon-btn always', onClick);
    b.setAttribute('aria-label', label);
    return b;
  }

  // Drafts re-render on every streamed chunk; highlighting and copy buttons
  // wait for the final block.
  function renderMarkdown(node, text, draft) {
    node.innerHTML = window.DOMPurify.sanitize(window.marked.parse(text || ''), SANITIZE);
    // file:// links (Gemini writes them for local files) cannot open in the browser: plain names.
    node.querySelectorAll('a').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (href && !/^file:/i.test(href)) return;
      a.replaceWith(el('code', null, a.textContent));
    });
    if (draft) return;
    node.querySelectorAll('pre > code').forEach((code) => {
      if (window.hljs) {
        try {
          window.hljs.highlightElement(code);
        } catch {
          // dil taninmadiysa duz metin kalsin
        }
      }
      addCopyButton(code.parentElement, () => code.textContent);
    });
  }

  function addCopyButton(container, getText) {
    if (!container || container.querySelector(':scope > .copy-btn')) return;
    const b = btn('Kopyala', 'copy-btn', async (e) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(getText());
        b.textContent = 'Kopyalandı';
      } catch {
        b.textContent = 'Kopyalanamadı';
      }
      setTimeout(() => {
        b.textContent = 'Kopyala';
      }, 1500);
    });
    container.appendChild(b);
  }

  function shortPath(p) {
    if (!p) return '';
    const parts = String(p).split('/');
    return parts.length > 3 ? `…/${parts.slice(-2).join('/')}` : String(p);
  }

  function toolLabel(name) {
    if (!name) return 'Araç';
    if (TOOL_LABEL[name]) return TOOL_LABEL[name];
    if (name.startsWith('mcp__')) {
      const parts = name.split('__');
      return `${parts[1]} · ${parts.slice(2).join('__')}`;
    }
    return TOOL_LABEL[name] || name;
  }

  function toolSummary(name, input) {
    const i = input || {};
    switch (name) {
      case 'Bash':
        return i.command || i.description || '';
      case 'Read':
      case 'Write':
      case 'Edit':
      case 'MultiEdit':
        return shortPath(i.file_path);
      case 'NotebookEdit':
        return shortPath(i.notebook_path);
      case 'Glob':
        return i.pattern || '';
      case 'Grep':
        return `${i.pattern || ''}${i.path ? ` · ${shortPath(i.path)}` : ''}`;
      case 'WebFetch':
        return i.url || '';
      case 'WebSearch':
        return i.query || '';
      case 'TodoWrite': {
        const todos = Array.isArray(i.todos) ? i.todos : [];
        return `${todos.filter((t) => t.status === 'completed').length}/${todos.length} completed`;
      }
      case 'Task':
      case 'Agent':
        return i.description || i.subagent_type || '';
      case 'mcp__agentweb__share_file': {
        const paths = Array.isArray(i.paths) ? i.paths : typeof i.paths === 'string' ? [i.paths] : [];
        return paths.map((p) => String(p).split('/').pop()).join(', ');
      }
      case 'mcp__agentweb__note_file':
        return shortPath(i.path);
      case 'read_file':
      case 'write_file':
      case 'replace':
        return shortPath(i.file_path || i.absolute_path || i.path);
      case 'mcp__agentweb__ask_gemini': {
        const files = Array.isArray(i.files) && i.files.length ? ` · ${i.files.length} dosya` : '';
        return `${String(i.prompt || '').slice(0, 120)}${files}`;
      }
      default: {
        const first = Object.values(i).find((v) => typeof v === 'string');
        return first || '';
      }
    }
  }

  function renderDiff(oldStr, newStr) {
    const pre = el('pre', 'code diff');
    const add = (text, cls, sign) => {
      if (!text) return;
      for (const line of String(text).split('\n')) pre.appendChild(el('span', cls, `${sign} ${line}\n`));
    };
    add(oldStr, 'del', '-');
    add(newStr, 'add', '+');
    return pre;
  }

  function renderTodos(todos) {
    const list = el('ul', 'todos');
    for (const t of Array.isArray(todos) ? todos : []) {
      const item = el('li', `todo ${t.status || 'pending'}`);
      item.appendChild(el('span', 'todo-mark', t.status === 'completed' ? '☑' : t.status === 'in_progress' ? '◐' : '☐'));
      item.appendChild(el('span', 'todo-text', t.status === 'in_progress' && t.activeForm ? t.activeForm : t.content));
      list.appendChild(item);
    }
    return list;
  }

  function renderToolInput(name, input) {
    const i = input || {};
    const wrap = el('div', 'tool-input');
    if (name === 'run_command' && typeof i.CommandLine === 'string') {
      wrap.appendChild(el('pre', 'code', `$ ${i.CommandLine}`));
      if (i.Cwd) wrap.appendChild(el('div', 'tool-note', i.Cwd));
    } else if ((name === 'read_file' || name === 'write_file' || name === 'edit_file' || name === 'view_file') && typeof i.Path === 'string') {
      wrap.appendChild(el('div', 'tool-note', i.Path));
    } else if (name === 'Bash') {
      if (i.description) wrap.appendChild(el('div', 'tool-note', i.description));
      wrap.appendChild(el('pre', 'code', `$ ${i.command || ''}`));
    } else if (name === 'Edit') {
      wrap.appendChild(el('div', 'tool-note', i.file_path || ''));
      wrap.appendChild(renderDiff(i.old_string, i.new_string));
    } else if (name === 'MultiEdit') {
      wrap.appendChild(el('div', 'tool-note', i.file_path || ''));
      for (const edit of Array.isArray(i.edits) ? i.edits : []) wrap.appendChild(renderDiff(edit.old_string, edit.new_string));
    } else if (name === 'Write') {
      wrap.appendChild(el('div', 'tool-note', i.file_path || ''));
      wrap.appendChild(renderDiff('', i.content || ''));
    } else if (name === 'Read') {
      wrap.appendChild(el('div', 'tool-note', i.file_path || ''));
    } else if (name === 'TodoWrite') {
      wrap.appendChild(renderTodos(i.todos));
    } else if (name === 'WebFetch') {
      wrap.appendChild(el('pre', 'code', i.url || ''));
      if (i.prompt) wrap.appendChild(el('div', 'tool-note', i.prompt));
    } else if (name === 'WebSearch') {
      wrap.appendChild(el('pre', 'code', i.query || ''));
    } else if (name === 'Glob' || name === 'Grep') {
      wrap.appendChild(el('pre', 'code', i.pattern || ''));
      if (i.path) wrap.appendChild(el('div', 'tool-note', i.path));
    } else if (name === 'mcp__agentweb__ask_gemini') {
      wrap.appendChild(el('div', 'tool-note', 'Gemini\'ye soruldu (salt okunur):'));
      wrap.appendChild(el('pre', 'code', i.prompt || ''));
      if (Array.isArray(i.files) && i.files.length) wrap.appendChild(el('div', 'tool-note', `Dosyalar: ${i.files.join(', ')}`));
    } else if (name === 'mcp__agentweb__note_file') {
      wrap.appendChild(el('div', 'tool-note', i.path || ''));
      wrap.appendChild(el('div', 'tool-note', i.note || ''));
    } else {
      wrap.appendChild(el('pre', 'code', JSON.stringify(i, null, 2)));
    }
    return wrap;
  }

  function formatDuration(ms) {
    const s = Math.round(ms / 100) / 10;
    if (s < 60) return `${s.toLocaleString('en-US')}s`;
    return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
  }

  // ---- scrolling ----

  // Scroll height at the last moment the view was known to sit at the bottom.
  let anchorHeight = 0;

  function nearBottom(height) {
    const s = els.scroll;
    return height - s.scrollTop - s.clientHeight < 80;
  }

  function scrollToBottom() {
    els.scroll.scrollTop = els.scroll.scrollHeight;
    anchorHeight = els.scroll.scrollHeight;
    els.jump.hidden = true;
    stickToBottom = true;
  }

  function afterAppend() {
    // Compare against the old content height: a scroll the user just made
    // (whose scroll event has not fired yet) must win over auto-scrolling.
    if (stickToBottom && nearBottom(anchorHeight)) {
      scrollToBottom();
    } else {
      stickToBottom = false;
      els.jump.hidden = false;
    }
  }

  els.scroll.addEventListener('scroll', () => {
    stickToBottom = nearBottom(els.scroll.scrollHeight);
    if (stickToBottom) {
      anchorHeight = els.scroll.scrollHeight;
      els.jump.hidden = true;
    }
  });
  els.jump.addEventListener('click', scrollToBottom);
  new ResizeObserver(() => {
    if (stickToBottom) scrollToBottom();
  }).observe(els.scroll);

  // ---- rendering ----

  function append(node, parent) {
    const host = parent && toolCards.get(parent);
    if (host && host.children) host.children.appendChild(node);
    else els.list.appendChild(node);
  }

  function resetView() {
    els.list.replaceChildren();
    toolCards.clear();
    permCards.clear();
    drafts.clear();
    retiredDrafts = [];
    lastTodo = null;
    lastUser = null;
    cancelEdit();
    eventCount = 0;
    stickToBottom = true;
    anchorHeight = 0;
    els.jump.hidden = true;
  }

  function renderEmpty() {
    els.list.replaceChildren();
    const box = el('div', 'chat-empty');
    box.appendChild(el('div', 'chat-empty-title', 'What should we work on?'));
    if (status && status.cwd) box.appendChild(el('div', 'chat-empty-path', status.cwd));
    const chips = el('div', 'chat-chips');
    for (const text of SUGGESTIONS) {
      chips.appendChild(
        btn(text, 'chip', () => {
          els.input.value = text;
          autoGrow();
          updateComposer();
          els.input.focus();
        })
      );
    }
    box.appendChild(chips);
    els.list.appendChild(box);
  }

  function renderThinking(text, live) {
    const details = el('details', `thinking${live ? ' live' : ''}`);
    details.appendChild(el('summary', null, live ? 'Thinking…' : 'Thinking'));
    details.appendChild(el('div', 'thinking-body', text));
    return details;
  }

  // A finished draft is swapped in place for its final block (matched by the
  // draft key the server sends) so the text does not jump; drafts that end
  // without a final block (empty text) disappear shortly after.
  function placeAssistant(node, ev, kind, live) {
    if (ev.parent) {
      node.classList.add('sub');
      append(node, ev.parent);
      return;
    }
    const idx = live && ev.draftKey ? retiredDrafts.findIndex((d) => d.key === ev.draftKey && d.kind === kind) : -1;
    if (idx !== -1) {
      const draft = retiredDrafts.splice(idx, 1)[0];
      draft.el.replaceWith(node);
      return;
    }
    append(node);
  }

  function renderTool(ev) {
    if (INLINE_TOOLS.has(ev.name)) {
      toolCards.set(ev.id, { hidden: true, done: false, statusEl: el('span') });
      return;
    }
    const card = el('div', 'tool');
    if (ev.parent) card.classList.add('sub');
    const head = el('button', 'tool-head');
    head.type = 'button';
    const statusEl = el('span', 'tool-status running');
    head.append(statusEl, el('span', 'tool-name', toolLabel(ev.name)), el('span', 'tool-summary', toolSummary(ev.name, ev.input)));
    const body = el('div', 'tool-body');
    body.appendChild(renderToolInput(ev.name, ev.input));
    const resultEl = el('div', 'tool-result');
    resultEl.hidden = true;
    body.appendChild(resultEl);
    const open = ev.name === 'TodoWrite';
    body.hidden = !open;
    card.classList.toggle('open', open);
    // Only the newest task list stays expanded.
    if (open) {
      if (lastTodo) {
        lastTodo.body.hidden = true;
        lastTodo.card.classList.remove('open');
      }
      lastTodo = { card, body };
    }
    head.addEventListener('click', () => {
      body.hidden = !body.hidden;
      card.classList.toggle('open', !body.hidden);
    });
    card.append(head, body);
    const entry = { card, statusEl, resultEl, done: false, children: null };
    if (ev.name === 'Task' || ev.name === 'Agent' || ev.name === 'mcp__agentweb__ask_gpt') {
      entry.children = el('div', 'tool-children');
      card.appendChild(entry.children);
    }
    toolCards.set(ev.id, entry);
    append(card, ev.parent);
  }

  function renderToolResult(ev) {
    const entry = toolCards.get(ev.id);
    if (!entry) return;
    entry.done = true;
    entry.statusEl.className = `tool-status ${ev.isError ? 'error' : ev.guard ? 'guard' : 'ok'}`;
    if (entry.hidden) return;
    if (ev.isError) entry.card.classList.add('failed');
    if (ev.guard) entry.card.classList.add('guarded');
    if (ev.content) {
      entry.resultEl.hidden = false;
      entry.resultEl.replaceChildren(el('pre', `code${ev.isError ? ' error' : ''}`, ev.content));
    }
    if (Array.isArray(ev.images) && ev.images.length) renderToolImages(entry, ev.images);
    if (Array.isArray(ev.files) && ev.files.length) renderSharedFiles(entry, ev.files);
  }

  // ---- files Claude shared (share_file) ----

  function fileUrl(id) {
    return `/api/files/${encodeURIComponent(sessionName || '')}/${encodeURIComponent(id)}`;
  }

  function fileKind(name) {
    const ext = (String(name || '').match(/\.([A-Za-z0-9]{1,8})$/) || [])[1];
    return ext ? ext.toUpperCase().slice(0, 4) : 'DOSYA';
  }

  function sharedFileCard(file) {
    const card = el('div', 'shared-file');
    if (file.mediaId) {
      const { button, img } = thumbButton(mediaUrl(file.mediaId), file.name, 'shared-thumb');
      img.addEventListener('error', () => button.replaceWith(el('span', 'shared-icon', fileKind(file.name))));
      card.appendChild(button);
    } else {
      card.appendChild(el('span', 'shared-icon', fileKind(file.name)));
    }
    const info = el('div', 'shared-info');
    info.append(el('span', 'shared-name', file.name), el('span', 'shared-meta', formatSize(file.size)));
    card.appendChild(info);
    const actions = el('div', 'shared-actions');
    if (file.text) {
      const view = btn('View', 'btn ghost small', () => openTextViewer(file));
      view.setAttribute('aria-label', `View ${file.name}`);
      actions.appendChild(view);
    }
    const download = el('a', 'btn primary small', 'Download');
    download.href = fileUrl(file.id);
    download.setAttribute('download', file.name);
    download.setAttribute('aria-label', `Download ${file.name}`);
    actions.appendChild(download);
    card.appendChild(actions);
    return card;
  }

  // Like screenshots, shared files stay visible while the tool card is collapsed.
  function renderSharedFiles(entry, files) {
    const box = el('div', 'shared-files');
    for (const file of files) {
      if (file && file.id) box.appendChild(sharedFileCard(file));
    }
    entry.card.insertBefore(box, entry.card.querySelector('.tool-body'));
  }

  const textViewer = el('div', 'text-viewer');
  textViewer.hidden = true;
  textViewer.setAttribute('role', 'dialog');
  textViewer.setAttribute('aria-modal', 'true');
  const tvPanel = el('div', 'tv-panel');
  const tvHead = el('div', 'tv-head');
  const tvTitle = el('span', 'tv-title');
  const tvCopy = btn('Kopyala', 'btn ghost small', async () => {
    try {
      await navigator.clipboard.writeText(tvBody.textContent);
      tvCopy.textContent = 'Kopyalandı';
    } catch {
      tvCopy.textContent = 'Kopyalanamadı';
    }
    setTimeout(() => {
      tvCopy.textContent = 'Kopyala';
    }, 1500);
  });
  const tvDownload = el('a', 'btn primary small', 'İndir');
  const tvBody = el('pre', 'tv-body');
  tvHead.append(tvTitle, tvCopy, tvDownload, iconBtn('×', 'Close', closeTextViewer));
  tvPanel.append(tvHead, tvBody);
  textViewer.appendChild(tvPanel);
  document.body.appendChild(textViewer);
  textViewer.addEventListener('click', (e) => {
    if (e.target === textViewer) closeTextViewer();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !textViewer.hidden) closeTextViewer();
  });
  let textViewerSeq = 0;

  async function openTextViewer(file) {
    const seq = ++textViewerSeq;
    tvTitle.textContent = file.name;
    textViewer.setAttribute('aria-label', file.name);
    tvDownload.href = fileUrl(file.id);
    tvDownload.setAttribute('download', file.name);
    tvBody.textContent = 'Yükleniyor…';
    tvCopy.disabled = true;
    textViewer.hidden = false;
    try {
      const res = await fetch(`${fileUrl(file.id)}?view=1`);
      if (!res.ok) throw new Error(String(res.status));
      const content = await res.text();
      if (seq !== textViewerSeq) return;
      tvBody.textContent = content;
      tvCopy.disabled = false;
    } catch {
      if (seq === textViewerSeq) tvBody.textContent = 'Önizleme açılamadı; dosyayı indirerek açabilirsin.';
    }
  }

  function closeTextViewer() {
    textViewerSeq += 1;
    textViewer.hidden = true;
    tvBody.textContent = '';
  }

  // Screenshots stay visible under the tool's header even while it is collapsed.
  function renderToolImages(entry, images) {
    const box = el('div', 'tool-images');
    for (const image of images) {
      if (!image || !image.id) {
        box.appendChild(el('div', 'img-missing', 'Görsel çok büyük olduğu için gösterilemedi.'));
        continue;
      }
      const { button, img } = thumbButton(mediaUrl(image.id), 'Ekran görüntüsü', 'tool-img');
      img.addEventListener('error', () => button.replaceWith(el('div', 'img-missing', 'Görsel artık yok.')));
      box.appendChild(button);
    }
    entry.card.insertBefore(box, entry.card.querySelector('.tool-body'));
  }

  function sendPerm(id, payload, actions) {
    if (send({ type: 'perm', id, ...payload }) && actions) {
      actions.querySelectorAll('button').forEach((b) => {
        b.disabled = true;
      });
    }
  }

  const PERM_TITLE = {
    Bash: 'Claude bir komut çalıştırmak istiyor',
    Edit: 'Claude bir dosyayı düzenlemek istiyor',
    MultiEdit: 'Claude bir dosyayı düzenlemek istiyor',
    Write: 'Claude bir dosya yazmak istiyor',
    NotebookEdit: "Claude bir notebook'u düzenlemek istiyor",
    Read: 'Claude bir dosyayı okumak istiyor',
    Glob: 'Claude dosya aramak istiyor',
    Grep: 'Claude dosyalarda arama yapmak istiyor',
    WebFetch: 'Claude bir web sayfasını açmak istiyor',
    WebSearch: "Claude web'de arama yapmak istiyor",
    Task: 'Claude bir alt ajan başlatmak istiyor',
    Agent: 'Claude bir alt ajan başlatmak istiyor',
    Skill: 'Claude bir yetenek kullanmak istiyor',
  };

  // Claude Code's own prompt titles are English; known tools get a Turkish one.
  function permTitle(ev) {
    const name = ev.toolName || '';
    if (PERM_TITLE[name]) return PERM_TITLE[name];
    if (name.startsWith('mcp__')) return `Claude bir MCP aracı kullanmak istiyor: ${toolLabel(name)}`;
    return ev.title || `Claude şunu kullanmak istiyor: ${toolLabel(name)}`;
  }

  function buildToolPerm(card, ev, entry) {
    card.appendChild(el('div', 'perm-title', permTitle(ev)));
    if (ev.description) card.appendChild(el('div', 'perm-desc', ev.description));
    if (ev.reason) card.appendChild(el('div', 'perm-reason', ev.reason));
    if (ev.blockedPath) card.appendChild(el('div', 'perm-reason', `Yol: ${ev.blockedPath}`));
    if (ev.mcpServer) card.appendChild(el('div', 'perm-reason', `MCP sunucusu: ${ev.mcpServer}`));
    card.appendChild(renderToolInput(ev.toolName, ev.input));
    const actions = el('div', 'perm-actions');
    actions.appendChild(btn('Reddet', 'btn ghost', () => sendPerm(ev.id, { decision: 'deny' }, actions)));
    if (ev.canAlways) {
      actions.appendChild(btn('Her zaman izin ver', 'btn secondary', () => sendPerm(ev.id, { decision: 'always' }, actions)));
    }
    const allow = btn('İzin ver', ev.defaultToNo ? 'btn secondary' : 'btn primary', () => {
      // defaultToNo: the SDK asks that a single stray tap must not approve.
      if (ev.defaultToNo && !allow.dataset.armed) {
        allow.dataset.armed = '1';
        allow.textContent = 'Onaylamak için tekrar dokun';
        setTimeout(() => {
          delete allow.dataset.armed;
          allow.textContent = 'İzin ver';
        }, 3000);
        return;
      }
      sendPerm(ev.id, { decision: 'allow' }, actions);
    });
    actions.appendChild(allow);
    if (ev.defaultToNo) card.classList.add('caution');
    entry.actions = actions;
    card.appendChild(actions);
  }

  function buildQuestion(card, ev, entry) {
    card.classList.add('question');
    const questions = Array.isArray(ev.input && ev.input.questions) ? ev.input.questions : [];
    const answers = {};
    const actions = el('div', 'perm-actions');
    const submit = btn('Gönder', 'btn primary', () => {
      const out = {};
      for (const q of questions) {
        const a = answers[q.question];
        const parts = [...a.labels];
        if (a.otherOn && a.other.trim()) parts.push(a.other.trim());
        out[q.question] = parts.join(', ');
      }
      sendPerm(ev.id, { decision: 'allow', answers: out }, actions);
    });
    const refresh = () => {
      submit.disabled = !questions.every((q) => {
        const a = answers[q.question];
        return a.labels.size > 0 || (a.otherOn && a.other.trim());
      });
    };
    for (const q of questions) {
      const state = { labels: new Set(), other: '', otherOn: false };
      answers[q.question] = state;
      const block = el('div', 'q-block');
      if (q.header) block.appendChild(el('span', 'q-chip', q.header));
      block.appendChild(el('div', 'q-text', q.question));
      const opts = el('div', 'q-options');
      const optionButtons = [];
      const otherBtn = el('button', 'q-option');
      otherBtn.type = 'button';
      otherBtn.appendChild(el('span', 'q-label', 'Diğer…'));
      const otherInput = el('input', 'q-other');
      otherInput.type = 'text';
      otherInput.placeholder = 'Kendi cevabını yaz';
      otherInput.hidden = true;
      for (const option of Array.isArray(q.options) ? q.options : []) {
        const b = el('button', 'q-option');
        b.type = 'button';
        b.appendChild(el('span', 'q-label', option.label));
        if (option.description) b.appendChild(el('span', 'q-desc', option.description));
        b.addEventListener('click', () => {
          if (q.multiSelect) {
            if (state.labels.has(option.label)) state.labels.delete(option.label);
            else state.labels.add(option.label);
            b.classList.toggle('selected', state.labels.has(option.label));
          } else {
            state.labels.clear();
            state.labels.add(option.label);
            state.otherOn = false;
            otherInput.hidden = true;
            otherBtn.classList.remove('selected');
            optionButtons.forEach((other) => other.classList.toggle('selected', other === b));
          }
          refresh();
        });
        optionButtons.push(b);
        opts.appendChild(b);
      }
      otherBtn.addEventListener('click', () => {
        state.otherOn = q.multiSelect ? !state.otherOn : true;
        if (!q.multiSelect) {
          state.labels.clear();
          optionButtons.forEach((b) => b.classList.remove('selected'));
        }
        otherBtn.classList.toggle('selected', state.otherOn);
        otherInput.hidden = !state.otherOn;
        if (state.otherOn) otherInput.focus();
        refresh();
      });
      otherInput.addEventListener('input', () => {
        state.other = otherInput.value;
        refresh();
      });
      opts.append(otherBtn, otherInput);
      block.appendChild(opts);
      card.appendChild(block);
    }
    actions.append(btn('Atla', 'btn ghost', () => sendPerm(ev.id, { decision: 'deny' }, actions)), submit);
    refresh();
    entry.actions = actions;
    card.appendChild(actions);
  }

  function buildPlan(card, ev, entry) {
    card.classList.add('plan');
    card.appendChild(el('div', 'perm-title', 'Claude bir plan hazırladı'));
    const plan = el('div', 'md plan-body');
    const text = ev.input && typeof ev.input.plan === 'string' ? ev.input.plan : 'Plan metni gönderilmedi.';
    renderMarkdown(plan, text);
    card.appendChild(plan);
    const actions = el('div', 'perm-actions');
    actions.append(
      btn('Planlamaya devam et', 'btn ghost', () => sendPerm(ev.id, { decision: 'deny' }, actions)),
      btn('Onayla, her adımda sor', 'btn secondary', () => sendPerm(ev.id, { decision: 'allow', planMode: 'default' }, actions)),
      btn('Onayla, düzenlemeleri kabul et', 'btn primary', () => sendPerm(ev.id, { decision: 'allow', planMode: 'acceptEdits' }, actions))
    );
    entry.actions = actions;
    card.appendChild(actions);
  }

  function renderPerm(ev) {
    const card = el('div', 'perm-card');
    const entry = { card, ev, actions: null };
    permCards.set(ev.id, entry);
    if (ev.kind === 'question') buildQuestion(card, ev, entry);
    else if (ev.kind === 'plan') buildPlan(card, ev, entry);
    else buildToolPerm(card, ev, entry);
    append(card);
    updateTurnStatus();
  }

  function finishPerm(ev) {
    const entry = permCards.get(ev.id);
    if (!entry) return;
    const kind = entry.ev.kind;
    const labels = { allow: '✓ İzin verildi', always: '✓ Her zaman izin verildi', deny: '✕ Reddedildi', cancelled: '— İptal edildi' };
    let text = labels[ev.decision] || ev.decision;
    if (kind === 'question') text = ev.decision === 'allow' ? '✓ Cevaplandı' : ev.decision === 'deny' ? '✕ Atlandı' : labels.cancelled;
    if (kind === 'plan' && ev.decision === 'allow') {
      text = ev.planMode === 'acceptEdits' ? '✓ Plan onaylandı, düzenlemeler otomatik' : '✓ Plan onaylandı';
    }
    const state = el('div', `perm-state ${ev.decision}`, text);
    if (ev.answers) {
      for (const [q, a] of Object.entries(ev.answers)) state.appendChild(el('div', 'perm-answer', `${q} → ${a}`));
    }
    entry.card.classList.add('done');
    if (entry.actions) entry.actions.replaceWith(state);
    else entry.card.appendChild(state);
    entry.actions = null;
    updateTurnStatus();
  }

  function renderResult(ev) {
    for (const entry of toolCards.values()) {
      if (!entry.done) {
        entry.done = true;
        entry.statusEl.className = 'tool-status stopped';
      }
    }
    let text;
    let cls;
    if (ev.stopped) {
      text = '■ Stopped';
      cls = 'stopped';
    } else if (ev.ok) {
      text = '✓ Done';
      cls = 'ok';
    } else {
      text = `× ${ev.error || 'Error'}${ev.apiErrorStatus ? ` (HTTP ${ev.apiErrorStatus})` : ''}`;
      cls = 'failed';
    }
    const parts = [text];
    if (ev.durationMs && cls !== 'failed') parts.push(formatDuration(ev.durationMs));
    const tokens = tokenText(ev.usage);
    if (tokens) parts.push(tokens);
    if (ev.reads && ev.reads.files) parts.push(`📖 ${ev.reads.files} reads`);
    if (!tokens) {
      append(el('div', `turn-end ${cls}`, parts.join(' · ')));
      return;
    }
    // Tap the line for the exact numbers.
    const box = el('details', `turn-end ${cls}`);
    box.appendChild(el('summary', null, parts.join(' · ')));
    const u = ev.usage;
    const exact = (n) => Math.round(n || 0).toLocaleString('en-US');
    const rows = [
      `Input: ${exact(u.input)} new · ${exact(u.cacheRead)} cached · ${exact(u.cacheWrite)} cache write`,
      `Output: ${exact(u.output)} (including thinking)`,
      `Total: ${exact(u.input + u.cacheRead + u.cacheWrite + u.output)} tokens`,
    ];
    const timing = ev.gptTiming || ev.geminiTiming;
    if (timing) {
      const label = ev.geminiTiming ? 'Gemini' : 'GPT';
      const { startupMs, firstTextMs, retried } = timing;
      if (Number.isFinite(startupMs)) rows.push(`${label} startup ${formatDuration(startupMs)}${retried ? ' (retry)' : ''}`);
      if (Number.isFinite(firstTextMs)) rows.push(`First text ${formatDuration(firstTextMs)}`);
    }
    if (Array.isArray(ev.models) && ev.models.length) rows.push(`Model: ${ev.models.join(', ')}`);
    if (ev.reads) rows.push(`File reads: ${ev.reads.files} calls, ~${fmtTokens(ev.reads.tokens)} tokens`);
    if (ev.context) rows.push(`Conversation size: ~${fmtTokens(ev.context)} tokens (read from cache on each turn)`);
    if (ev.apiKey && ev.cost) rows.push(`Estimated API cost: $${ev.cost.toLocaleString('en-US', { maximumFractionDigits: 4 })}`);
    const detail = el('div', 'usage-detail');
    for (const row of rows) detail.appendChild(el('div', null, row));
    box.appendChild(detail);
    box.addEventListener('toggle', () => {
      if (box.open) detail.scrollIntoView({ block: 'nearest' });
    });
    append(box);
  }

  function fmtTokens(n) {
    const v = Math.max(0, Math.round(n || 0));
    if (v < 1000) return String(v);
    if (v < 1e6) return `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: v < 100000 ? 1 : 0 })}k`;
    return `${(v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })}M`;
  }

  // "↑" everything Claude read (new + cached prompt), "↓" everything it wrote.
  function tokenText(u) {
    if (!u) return '';
    const input = (u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0);
    if (!input && !u.output) return '';
    return `↑ ${fmtTokens(input)} · ↓ ${fmtTokens(u.output)} tokens`;
  }

  function fileChip(file) {
    const chip = el('div', 'file-chip');
    chip.title = file.path || file.name;
    chip.append(el('span', 'file-name', file.name), el('span', 'file-meta', formatSize(file.size)));
    return chip;
  }

  function renderMsgFiles(files) {
    const box = el('div', 'msg-files');
    for (const file of files) {
      if (file.mediaId) {
        const { button, img } = thumbButton(mediaUrl(file.mediaId), file.name, 'msg-thumb');
        img.addEventListener('error', () => button.replaceWith(fileChip(file)));
        box.appendChild(button);
      } else {
        box.appendChild(fileChip(file));
      }
    }
    return box;
  }

  function renderEvent(ev, live) {
    switch (ev.t) {
      case 'user': {
        const node = el('div', `msg user${ev.auto ? ' auto' : ''}`);
        if (ev.target) node.appendChild(el('div', `engine-tag to-${ev.target}`, `→ ${ENGINE_LABEL[ev.target] || ev.target}`));
        if (Array.isArray(ev.attachments) && ev.attachments.length) node.appendChild(renderMsgFiles(ev.attachments));
        if (ev.text) node.appendChild(el('div', 'bubble', ev.text));
        append(node);
        if (!ev.auto) lastUser = { uuid: ev.uuid, text: ev.text || '', node, files: Array.isArray(ev.attachments) && ev.attachments.length > 0, target: ev.target || null };
        if (live) emit('user', ev);
        break;
      }
      case 'text': {
        const node = el('div', `msg assistant md${SIDE_ENGINES.includes(ev.engine) ? ' by-gemini' : ''}${ev.engine === 'gpt' ? ' by-gpt' : ''}`);
        renderMarkdown(node, ev.parent ? ev.text : String(ev.text || '').replace(EMOTION_PREFIX, ''));
        if (SIDE_ENGINES.includes(ev.engine) && !ev.parent) node.prepend(el('div', 'engine-badge', ENGINE_LABEL[ev.engine]));
        placeAssistant(node, ev, 'text', live);
        if (live && !ev.parent) emit('reply', ev);
        break;
      }
      case 'choice':
        renderChoice(ev);
        break;
      case 'choice_done':
        finishChoice(ev);
        break;
      case 'thinking':
        placeAssistant(renderThinking(ev.text, false), ev, 'thinking', live);
        break;
      case 'tool':
        renderTool(ev);
        if (live) emit('tool', ev);
        break;
      case 'tool_result':
        renderToolResult(ev);
        break;
      case 'perm':
        renderPerm(ev);
        if (live) emit('perm', ev);
        break;
      case 'perm_done':
        finishPerm(ev);
        break;
      case 'result':
        renderResult(ev);
        if (live) emit('result', ev);
        break;
      case 'error':
        append(el('div', 'msg error', ev.message));
        if (live) emit('error', ev);
        break;
      case 'notice':
        append(el('div', 'notice', ev.text));
        break;
      default:
        break;
    }
  }

  function handleDraft(msg) {
    let draft = drafts.get(msg.key);
    if (!draft) {
      const node = msg.kind === 'thinking' ? renderThinking('', true) : el('div', 'msg assistant md draft');
      draft = { kind: msg.kind, el: node };
      drafts.set(msg.key, draft);
      els.list.appendChild(node);
    }
    if (msg.kind === 'thinking') draft.el.querySelector('.thinking-body').textContent = msg.text;
    else renderMarkdown(draft.el, String(msg.text || '').replace(EMOTION_PREFIX, ''), true);
    afterAppend();
    emit('draft', msg);
  }

  function handleDraftDone(key) {
    const draft = drafts.get(key);
    if (!draft) return;
    drafts.delete(key);
    draft.key = key;
    retiredDrafts.push(draft);
    setTimeout(() => {
      const idx = retiredDrafts.indexOf(draft);
      if (idx !== -1) {
        retiredDrafts.splice(idx, 1);
        draft.el.remove();
      }
    }, 400);
  }

  // ---- "how to go on" with a big conversation whose cache went cold ----

  const choiceCards = new Map();

  function renderChoice(ev) {
    const card = el('div', 'perm-card choice');
    card.appendChild(el('div', 'perm-title', 'Bu konuşma büyük ve önbelleği soğumuş'));
    const idle = ev.idleMin >= 120 ? `${Math.round(ev.idleMin / 60)} saat` : `${ev.idleMin} dk`;
    card.appendChild(
      el(
        'div',
        'perm-desc',
        `Son mesajdan bu yana ${idle} geçti. Devam etmek konuşmanın tamamını (~${fmtTokens(ev.contextTokens)} token) yeniden okutur; bu, saatlik limitin büyük bir kısmını tek seferde harcayabilir.`
      )
    );
    card.appendChild(
      el('div', 'perm-reason', 'Özetten yeni sohbet: proje hafızası, devir notu ve bu konuşmanın otomatik özeti yeni sohbete verilir; proje baştan okunmaz.')
    );
    if (ev.preview) card.appendChild(el('div', 'choice-preview', `Mesajın: ${ev.preview}${ev.attachments && ev.attachments.length ? ` (+${ev.attachments.length} ek)` : ''}`));
    const actions = el('div', 'perm-actions');
    const answer = (choice) => {
      if (send({ type: 'choice', id: ev.id, choice })) actions.querySelectorAll('button').forEach((b) => (b.disabled = true));
    };
    actions.append(
      btn('Vazgeç', 'btn ghost', () => answer('cancel')),
      btn('Yine de devam et', 'btn secondary', () => answer('continue')),
      btn('Özetten yeni sohbet', 'btn primary', () => answer('fresh'))
    );
    card.appendChild(actions);
    choiceCards.set(ev.id, { card, actions });
    append(card);
  }

  function finishChoice(ev) {
    const entry = choiceCards.get(ev.id);
    if (!entry) return;
    const labels = { continue: '→ Konuşmaya devam edildi', fresh: '✓ Özetten yeni sohbet başlatıldı', cancel: '— Vazgeçildi, mesaj yazma alanına geri kondu', expired: '— Süresi doldu' };
    entry.card.classList.add('done');
    entry.actions.replaceWith(el('div', `perm-state ${ev.choice === 'expired' || ev.choice === 'cancel' ? 'cancelled' : 'allow'}`, labels[ev.choice] || ev.choice));
    choiceCards.delete(ev.id);
  }

  // ---- editing / retrying the last message ----

  function refreshEditControls() {
    els.list.querySelectorAll('.msg-actions').forEach((n) => n.remove());
    if (!lastUser || !lastUser.uuid || !lastUser.node.isConnected || (status && status.running) || choiceCards.size) return;
    const bar = el('div', 'msg-actions');
    bar.append(
      btn('Edit', 'msg-action', () => startEdit()),
      btn('Retry', 'msg-action', () => {
        const msg = { type: 'send', text: lastUser.text, editOf: lastUser.uuid, keepAttachments: true };
        if (engineOf() === 'mixed' && lastUser.target) msg.target = lastUser.target;
        if (send(msg)) cancelEdit();
      })
    );
    lastUser.node.appendChild(bar);
  }

  function startEdit() {
    if (!lastUser) return;
    editing = { uuid: lastUser.uuid };
    els.input.value = lastUser.text;
    autoGrow();
    updateComposer();
    els.editBanner.replaceChildren(
      el('span', null, lastUser.files ? 'Son mesajı düzenliyorsun: önceki ekler korunur (istersen yeni ek de ekleyebilirsin).' : 'Son mesajı düzenliyorsun: gönderince konuşma o mesajdan önceye döner.'),
      btn('İptal', 'edit-cancel', () => {
        cancelEdit();
        els.input.value = '';
        autoGrow();
        updateComposer();
      })
    );
    els.editBanner.hidden = false;
    els.input.focus();
  }

  function cancelEdit() {
    editing = null;
    if (els.editBanner) {
      els.editBanner.hidden = true;
      els.editBanner.replaceChildren();
    }
  }

  // ---- context size: what continuing this conversation costs ----

  // MCP servers waiting for a sign-in get a bar above the composer: one tap
  // opens the MCP screen and starts the sign-in.
  const authDismissed = new Set();
  function needsAuthServers() {
    const list = (mcpState && mcpState.servers) || (status && status.init && status.init.mcp) || [];
    return list.filter((m) => m.status === 'needs-auth' && !authDismissed.has(m.name) && !/^github$/i.test(m.name));
  }

  function updateAuthBar() {
    let bar = document.getElementById('authBar');
    const waiting = needsAuthServers();
    if (!waiting.length) {
      if (bar) bar.hidden = true;
      return;
    }
    if (!bar) {
      bar = el('div', 'context-bar auth-bar');
      bar.id = 'authBar';
      els.contextBar.parentNode.insertBefore(bar, els.contextBar);
    }
    const first = waiting[0];
    const go = btn('Giriş yap', 'cb-btn', () => {
      openSheet('mcp');
      refreshMcp();
      startMcpAuth(first.name);
    });
    const later = btn('×', 'cb-close', () => {
      for (const m of waiting) authDismissed.add(m.name);
      bar.hidden = true;
    });
    later.setAttribute('aria-label', 'Dismiss for now');
    bar.replaceChildren(el('span', 'cb-dot cold'), el('span', 'cb-text', `${waiting.map((m) => m.name).join(', ')} MCP requires sign-in`), go, later);
    bar.hidden = false;
  }

  // Which engine's conversation size the context bar shows.
  function contextEngine() {
    const e = engineOf();
    if (e !== 'mixed') return e;
    return status && status.activeEngine ? status.activeEngine : mixTarget;
  }

  function updateContext() {
    updateAuthBar();
    const bar = els.contextBar;
    const ctxEngine = status ? contextEngine() : 'claude';
    const forGemini = !!status && SIDE_ENGINES.includes(ctxEngine);
    const tokens = status ? (ctxEngine === 'gpt' ? status.gptContextTokens : ctxEngine === 'qwen' ? status.qwenContextTokens : forGemini ? status.geminiContextTokens : status.contextTokens) : 0;
    if (!status || !tokens || tokens < (forGemini ? 8000 : 20000)) {
      bar.hidden = true;
      return;
    }
    if (forGemini) {
      // Gemini keeps its context in one long conversation (up to ~1M tokens).
      const big = tokens >= 300000;
      const label = el('span', 'cb-text', `${ENGINE_LABEL[ctxEngine]} context ~${fmtTokens(tokens)} tokens${big ? ' · large, re-read every turn' : ''}`);
      const action = btn('Summarize → new chat', 'cb-btn', () => {
        if (status && status.running) {
          showLive(`Unavailable while ${ENGINE_LABEL[ctxEngine]} is running; wait for the turn to finish.`, 4000);
          return;
        }
        if (!window.confirm('Start a new chat? Project memory, handoff notes, and an automatic summary will be carried over. This conversation stays in Chat history.')) return;
        send({ type: 'new_chat', summary: true });
      });
      bar.replaceChildren(el('span', `cb-dot${big ? ' big' : ''}`), label, action);
      bar.classList.toggle('warn', big);
      bar.hidden = false;
      return;
    }
    const idle = status.lastActivity ? Date.now() - clockOffset - status.lastActivity : 0;
    const cold = !status.running && status.hasSession && status.lastActivity && idle > status.cacheColdMs;
    const big = tokens >= 100000;
    const label = el('span', 'cb-text');
    label.textContent = cold
      ? `Context ~${fmtTokens(tokens)} tokens · cache cold: continuing rewrites the whole prompt`
      : `Context ~${fmtTokens(tokens)} tokens${big ? ' · growing, re-read on each turn' : ''}`;
    const action = btn('Summarize → new chat', 'cb-btn', () => {
      if (status && status.running) {
        showLive('Unavailable while Claude is running; wait for the turn to finish.', 4000);
        return;
      }
      if (!window.confirm(cold
        ? 'Start a new chat? Since the prompt cache is cold, project memory, handoff notes, and an automatic summary will carry over instead of re-reading the full chat.'
        : 'Ask Claude to update .agentweb/HANDOFF.md and MEMORY.md, then start a fresh chat? This conversation stays archived in Chat history.')) return;
      send({ type: 'handoff_new' });
    });
    bar.replaceChildren(el('span', `cb-dot${cold ? ' cold' : big ? ' big' : ''}`), label, action);
    bar.classList.toggle('warn', cold || big);
    bar.hidden = false;
  }

  // The chosen chat background picture (settings → Görünüm).
  function applyBackground(bg) {
    const node = $('chatBg');
    if (!node) return;
    if (!bg || !bg.ver) {
      node.hidden = true;
      els.view.classList.remove('has-bg');
      node.style.removeProperty('background-image');
      return;
    }
    const url = `/api/background/image?v=${bg.ver}`;
    if (node.dataset.url !== url) {
      node.dataset.url = url;
      node.style.backgroundImage = `url("${url}")`;
    }
    node.style.setProperty('--bg-dim', String((bg.dim == null ? 55 : bg.dim) / 100));
    node.style.setProperty('--bg-blur', `${bg.blur || 0}px`);
    node.hidden = false;
    els.view.classList.add('has-bg');
  }

  // ---- "/" menu: Claude Code commands, skills and saved prompts ----

  function loadPrompts() {
    fetch('/api/prompts')
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        savedPrompts = Array.isArray(list) ? list : [];
        updateSlash();
      })
      .catch(() => {
        savedPrompts = [];
      });
  }

  function updateSlash() {
    const value = els.input.value;
    const m = /^\/([^\s]*)$/.exec(value);
    if (!m || !sessionName) {
      els.slashPop.hidden = true;
      slashItems = [];
      return;
    }
    if (!commandsRequested) {
      commandsRequested = true;
      send({ type: 'commands' });
    }
    if (savedPrompts === null) {
      savedPrompts = [];
      loadPrompts();
    }
    const q = m[1].toLocaleLowerCase('tr');
    const items = [];
    for (const p of savedPrompts || []) {
      if (!q || p.title.toLocaleLowerCase('tr').includes(q)) items.push({ kind: 'prompt', title: p.title, desc: p.text.slice(0, 90), text: p.text });
    }
    for (const c of commands || []) {
      if (!q || c.name.toLocaleLowerCase('tr').includes(q)) items.push({ kind: c.builtin ? 'builtin' : 'skill', title: `/${c.name}`, desc: c.description, name: c.name, hint: c.argumentHint });
    }
    slashItems = items.slice(0, 40);
    slashIndex = Math.min(slashIndex, Math.max(0, slashItems.length - 1));
    els.slashPop.replaceChildren();
    if (!slashItems.length) {
      els.slashPop.appendChild(el('div', 'slash-empty', commands === null ? 'Komutlar yükleniyor…' : 'Eşleşen komut ya da kayıtlı istem yok.'));
    }
    slashItems.forEach((item, i) => {
      const row = btn('', `slash-item${i === slashIndex ? ' active' : ''}`, () => pickSlash(item));
      row.setAttribute('role', 'option');
      row.append(
        el('span', `slash-kind ${item.kind}`, item.kind === 'prompt' ? 'İstem' : item.kind === 'skill' ? 'Skill' : 'Komut'),
        el('span', 'slash-title', item.title),
        el('span', 'slash-desc', item.desc || '')
      );
      els.slashPop.appendChild(row);
    });
    els.slashPop.hidden = false;
  }

  function pickSlash(item) {
    els.input.value = item.kind === 'prompt' ? item.text : `/${item.name} `;
    els.slashPop.hidden = true;
    slashItems = [];
    autoGrow();
    updateComposer();
    els.input.focus();
  }

  // ---- voice typing (the browser's own speech recognition, Turkish) ----

  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognizer = null;
  if (Recognition && els.mic) {
    els.mic.hidden = false;
    els.mic.addEventListener('click', () => {
      if (recognizer) {
        recognizer.stop();
        return;
      }
      const r = new Recognition();
      r.lang = 'tr-TR';
      r.interimResults = true;
      r.continuous = false;
      const base = els.input.value ? `${els.input.value.replace(/\s+$/, '')} ` : '';
      r.onresult = (e) => {
        let text = '';
        for (let i = 0; i < e.results.length; i += 1) text += e.results[i][0].transcript;
        els.input.value = base + text;
        autoGrow();
        updateComposer();
      };
      r.onerror = (e) => {
        if (e.error === 'not-allowed') showLive('Mikrofon izni verilmedi.', 4000);
        else if (e.error !== 'aborted' && e.error !== 'no-speech') showLive(`Ses tanıma hatası: ${e.error}`, 4000);
      };
      r.onend = () => {
        recognizer = null;
        els.mic.classList.remove('listening');
        emit('listening', false);
      };
      recognizer = r;
      els.mic.classList.add('listening');
      emit('listening', true);
      try {
        r.start();
      } catch {
        recognizer = null;
        els.mic.classList.remove('listening');
      }
    });
  }

  // ---- status, pills, banners ----

  function currentModel() {
    if (!status) return null;
    return (status.models || []).find((m) => m.value === status.settings.model) || null;
  }

  function effortLevelsFor(model) {
    if (!model) return ALL_EFFORTS;
    return Array.isArray(model.supportedEffortLevels) ? model.supportedEffortLevels : [];
  }

  function modelName(model, fallback) {
    if (!model) return fallback || 'Default';
    return model.value === '' ? 'Default' : model.displayName;
  }

  function shieldIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'pill-icon');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M8 1.5 2.75 3.5v4.1c0 3.1 2.2 5.8 5.25 6.9 3.05-1.1 5.25-3.8 5.25-6.9V3.5L8 1.5z');
    svg.appendChild(path);
    return svg;
  }

  function gptModelName(value) {
    const m = (status && status.gptModels || []).find((x) => x.value === (value || ''));
    return m ? m.displayName : value || t('default_lbl');
  }

  function geminiModelName(value) {
    const m = (status && status.geminiModels ? status.geminiModels : []).find((x) => x.value === (value || ''));
    return m ? m.displayName : value || t('auto_lbl');
  }

  function engineOf() {
    return (status && status.settings && status.settings.engine) || 'claude';
  }

  function updatePills() {
    if (!status) return;
    const s = status.settings;
    const engine = engineOf();
    let label = modelName(currentModel(), s.model);
    if (s.effort) label += ` · ${EFFORT_SHORT[s.effort]}`;
    if (engine === 'gemini') label = `Gemini · ${geminiModelName(s.geminiModel)}`;
    else if (engine === 'gpt') label = `GPT · ${gptModelName(s.gptModel)}`;
    else if (engine === 'qwen') label = 'OpenCode';
    else if (engine === 'mixed') label = `${label} + Gemini`;
    const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chev.setAttribute('viewBox', '0 0 12 12');
    chev.setAttribute('class', 'pill-icon');
    chev.setAttribute('aria-hidden', 'true');
    const cpath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    cpath.setAttribute('d', 'M3 4.5 6 7.5 9 4.5');
    cpath.setAttribute('fill', 'none');
    cpath.setAttribute('stroke', 'currentColor');
    cpath.setAttribute('stroke-width', '1.6');
    cpath.setAttribute('stroke-linecap', 'round');
    cpath.setAttribute('stroke-linejoin', 'round');
    chev.appendChild(cpath);
    els.modelPill.replaceChildren(document.createTextNode(`${label} `), chev);
    if (els.targetPill) {
      els.targetPill.hidden = engine !== 'mixed';
      els.targetPill.textContent = `→ ${ENGINE_LABEL[mixTarget]}`;
      els.targetPill.dataset.target = mixTarget;
    }
    const who = engine === 'gemini' ? 'Gemini' : engine === 'gpt' ? 'GPT' : engine === 'qwen' ? 'OpenCode' : engine === 'mixed' ? ENGINE_LABEL[mixTarget] : 'Claude';
    els.input.placeholder = t('prompt_placeholder', { who });
    const modeShortMap = {
      default: t('mode_default'),
      acceptEdits: t('mode_accept'),
      plan: t('mode_plan'),
      auto: t('mode_auto'),
      bypassPermissions: t('mode_bypass'),
    };
    els.modePill.replaceChildren(shieldIcon(), document.createTextNode(modeShortMap[s.permissionMode] || s.permissionMode));
    els.modePill.dataset.mode = s.permissionMode;
  }

  function updateComposer() {
    const hasText = els.input.value.trim().length > 0;
    const busy = attachments.some((a) => a.status === 'preparing' || a.status === 'uploading');
    const ready = attachments.some((a) => a.status === 'ready');
    const keepingFiles = !!(editing && lastUser && lastUser.uuid === editing.uuid && lastUser.files);
    const running = !!(status && status.running);
    const stopMode = running && !hasText && !ready && !keepingFiles && !busy;
    els.send.classList.toggle('stop', stopMode);
    els.send.textContent = stopMode ? '■' : '↑';
    els.send.setAttribute('aria-label', stopMode ? t('stop') : busy ? t('uploading') : t('send'));
    els.send.disabled = !connected || busy || (!hasText && !ready && !keepingFiles && !running);
    els.attachBtn.disabled = !sessionName;
  }

  // ---- live "working" line: elapsed time and tokens of the running turn ----

  function formatElapsed(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${sec % 60}s`;
  }

  function updateTurnStatus() {
    const running = !!(status && status.running);
    if (!running) {
      els.turnStatus.hidden = true;
      if (tickTimer) clearInterval(tickTimer);
      tickTimer = null;
      return;
    }
    if (!tickTimer) tickTimer = setInterval(updateTurnStatus, 1000);
    const waiting = [...permCards.values()].some((p) => p.actions);
    const turn = status.turn;
    const parts = [waiting ? t('waiting_approval') : status.activeEngine === 'gemini' ? turn?.phase || 'Gemini' : status.activeEngine === 'gpt' ? turn?.phase || 'GPT' : status.activeEngine === 'qwen' ? 'OpenCode' : t('working')];
    if (status.queued) parts.push(t('queued_msgs', { n: status.queued }));
    if (turn && turn.startedAt) parts.push(formatElapsed(Date.now() - clockOffset - turn.startedAt));
    const tokens = tokenText(turn);
    if (tokens) parts.push(tokens);
    const side = status.activeEngine === 'gpt' || status.activeEngine === 'gemini';
    if (side && turn?.cacheRead) parts.push(t('from_cache', { n: fmtTokens(turn.cacheRead) }));
    els.turnStatus.replaceChildren(el('span', `ts-dot${waiting ? ' waiting' : ''}`), el('span', side ? 'ts-text ts-gpt' : 'ts-text', parts.join(' · ')));
    els.turnStatus.hidden = false;
  }

  function formatReset(ts) {
    const ms = ts < 1e12 ? ts * 1000 : ts;
    return new Date(ms).toLocaleString('tr-TR', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
  }

  function updateRate(info) {
    if (!info || (info.status !== 'allowed_warning' && info.status !== 'rejected')) {
      els.rate.hidden = true;
      return;
    }
    const key = `${info.status}:${info.resetsAt || ''}`;
    if (key === dismissedRate) {
      els.rate.hidden = true;
      return;
    }
    const rejected = info.status === 'rejected';
    const head = rejected ? 'Kullanım limitine ulaşıldı' : 'Limite yaklaşıyorsun';
    const parts = [];
    if (typeof info.utilization === 'number' && !rejected) parts.push(`%${Math.round(info.utilization * 100)} kullanıldı`);
    if (info.resetsAt) parts.push(`${formatReset(info.resetsAt)} sıfırlanır`);
    const close = btn('✕', 'rate-close', () => {
      dismissedRate = key;
      els.rate.hidden = true;
      try {
        window.localStorage.setItem('agentweb.rateDismissed', key);
      } catch {
        // tercih hatirlanmaz, sorun degil
      }
    });
    close.setAttribute('aria-label', 'Uyarıyı kapat');
    els.rate.replaceChildren(el('strong', null, head), el('span', null, parts.join(' · ')), close);
    els.rate.classList.toggle('rejected', rejected);
    els.rate.hidden = false;
  }

  function showLive(text, ms) {
    els.live.textContent = text;
    els.live.hidden = false;
    clearTimeout(liveTimer);
    if (ms) liveTimer = setTimeout(hideLive, ms);
  }

  function hideLive() {
    els.live.hidden = true;
  }

  function applyStatus(next) {
    status = next;
    if (typeof next.now === 'number') clockOffset = Date.now() - next.now;
    applyBackground(next.prefs && next.prefs.background);
    updatePills();
    updateComposer();
    updateTurnStatus();
    updateRate(next.rateLimit);
    updateContext();
    refreshEditControls();
    if (!els.sheet.hidden) renderSheet();
    onStatusChange(next);
    emit('status', next);
  }

  // ---- settings sheet ----

  function sheetOption(title, desc, selected, onClick, extraCls) {
    const b = btn('', `sheet-option${selected ? ' selected' : ''}${extraCls ? ` ${extraCls}` : ''}`, onClick);
    const text = el('span', 'opt-text');
    text.appendChild(el('span', 'opt-title', title));
    if (desc) text.appendChild(el('span', 'opt-desc', desc));
    b.append(text, el('span', 'opt-check', selected ? '✓' : ''));
    return b;
  }

  function sheetRow(title, value, onClick) {
    const b = btn('', 'sheet-row', onClick || (() => {}));
    b.append(el('span', 'row-title', title), el('span', 'row-val', `${value}${onClick ? ' ›' : ''}`));
    if (!onClick) b.disabled = true;
    return b;
  }

  function updateSettings(patch) {
    status.settings = { ...status.settings, ...patch };
    send({ type: 'settings', settings: patch });
    updatePills();
    renderSheet();
  }

  function chooseModel(model) {
    const patch = { model: model.value };
    const s = status.settings;
    if (s.effort && !effortLevelsFor(model).includes(s.effort)) patch.effort = '';
    if (s.permissionMode === 'auto' && !model.supportsAutoMode) patch.permissionMode = 'default';
    updateSettings(patch);
    closeSheet();
  }

  function renderSheetMain(body, s) {
    const models = status.models || [];
    const engine = engineOf();
    const group = (list) => {
      const g = el('div', 'sheet-group');
      for (const m of list) g.appendChild(sheetOption(modelName(m), m.description, m.value === s.model, () => chooseModel(m)));
      return g;
    };
    body.appendChild(el('div', 'sheet-label', t('engine_who')));
    const engines = el('div', 'sheet-group');
    for (const e of ['claude', 'gemini', 'mixed', 'gpt', 'qwen']) {
      if (e === 'gpt' && !(status.gpt && status.gpt.installed)) continue;
      if (e === 'qwen' && !(status.qwen && status.qwen.installed)) continue;
      const ready = e === 'claude' || (e === 'gpt' ? status.gpt && status.gpt.ready : e === 'qwen' ? status.qwen && status.qwen.ready : status.gemini && status.gemini.ready);
      const desc = ready
        ? (typeof ENGINE_DESC[e] === 'function' ? ENGINE_DESC[e]() : ENGINE_DESC[e])
        : e === 'qwen'
        ? 'OpenCode not configured: set OPENCODE_API_KEY or ~/.agentweb/secrets/opencode.env'
        : e === 'gpt'
        ? 'GPT not signed in: run `codex login --device-auth` in Terminal (or set OPENAI_API_KEY)'
        : 'Gemini not configured: set GEMINI_API_KEY';
      const opt = sheetOption(ENGINE_LABEL[e], desc, e === engine, () => {
        updateSettings({ engine: e });
        if (e !== 'mixed') closeSheet();
      });
      if (!ready && e !== engine) opt.disabled = true;
      engines.appendChild(opt);
    }
    body.appendChild(engines);
    if (engine === 'gpt') {
      const g = el('div', 'sheet-group');
      g.appendChild(
        sheetRow(t('gpt_model'), gptModelName(s.gptModel), () => {
          sheetView = 'xmodel';
          renderSheet();
        })
      );
      body.appendChild(g);
    } else if (engine === 'qwen') {
      body.appendChild(el('div', 'sheet-label', 'OpenCode MCP servers'));
      const g = el('div', 'sheet-group');
      const on = s.qwenMcp || [];
      for (const m of status.qwenMcpChoices || []) {
        g.appendChild(
          sheetRow(m, on.includes(m) ? t('on') : t('off'), () => updateSettings({ qwenMcp: on.includes(m) ? on.filter((x) => x !== m) : [...on, m] }))
        );
      }
      body.appendChild(g);
    } else if (engine !== 'claude') {
      const g = el('div', 'sheet-group');
      g.appendChild(
        sheetRow(t('gemini_model'), geminiModelName(s.geminiModel), () => {
          sheetView = 'gmodel';
          renderSheet();
        })
      );
      body.appendChild(g);
    }
    if (!SIDE_ENGINES.includes(engine)) {
      body.appendChild(el('div', 'sheet-label', t('claude_model')));
      body.appendChild(group(models.filter((m) => m.group !== 'other')));
    }
    const efforts = effortLevelsFor(currentModel());
    const rows = el('div', 'sheet-group');
    if (!SIDE_ENGINES.includes(engine)) {
      rows.appendChild(
        sheetRow(t('effort'), efforts.length ? EFFORT_LABEL[s.effort] : '—', efforts.length
          ? () => {
              sheetView = 'effort';
              renderSheet();
            }
          : null)
      );
    }
    const modeFullMap = {
      default: t('mode_default_full'),
      acceptEdits: t('mode_accept_full'),
      plan: t('mode_plan_full'),
      auto: t('mode_auto_full'),
      bypassPermissions: t('mode_bypass_full'),
    };
    rows.appendChild(
      sheetRow(t('permission_mode'), modeFullMap[s.permissionMode] || s.permissionMode, () => {
        sheetView = 'mode';
        renderSheet();
      })
    );
    rows.appendChild(sheetRow(t('mcp_servers'), mcpSummary(), refreshMcp));
    body.appendChild(rows);
    const gptOk = status.gpt && status.gpt.ready;
    if (!SIDE_ENGINES.includes(engine) && gptOk) {
      rows.appendChild(
        sheetRow(t('limit_fallback'), s.limitFallback ? t('fallback_gpt') : t('off'), () => updateSettings({ limitFallback: !s.limitFallback }))
      );
    }
    const other = SIDE_ENGINES.includes(engine) ? [] : models.filter((m) => m.group === 'other');
    if (other.length) {
      body.appendChild(el('div', 'sheet-label', t('other_models')));
      body.appendChild(group(other));
    }
    body.appendChild(renderInfo());
  }

  function renderSheetEffort(body, s) {
    const g = el('div', 'sheet-group');
    for (const level of ['', ...effortLevelsFor(currentModel())]) {
      g.appendChild(
        sheetOption(EFFORT_LABEL[level], EFFORT_DESC[level], level === s.effort, () => {
          updateSettings({ effort: level });
          closeSheet();
        })
      );
    }
    body.appendChild(g);
  }

  function renderSheetGptModel(body, s) {
    const g = el('div', 'sheet-group');
    for (const m of status.gptModels || []) {
      g.appendChild(
        sheetOption(m.displayName, m.description, m.value === (s.gptModel || ''), () => {
          updateSettings({ gptModel: m.value });
          closeSheet();
        })
      );
    }
    body.appendChild(g);
    body.appendChild(el('div', 'sheet-note', 'Models use your configured OpenAI Codex CLI account or OPENAI_API_KEY.'));
  }

  function renderSheetGeminiModel(body, s) {
    const g = el('div', 'sheet-group');
    for (const m of status.geminiModels || []) {
      g.appendChild(
        sheetOption(m.displayName, m.description, m.value === (s.geminiModel || ''), () => {
          updateSettings({ geminiModel: m.value });
          closeSheet();
        })
      );
    }
    body.appendChild(g);
    body.appendChild(el('div', 'sheet-note', 'Switch models if one hits rate limits. "Auto" lets Gemini CLI decide.'));
  }

  function renderSheetMode(body, s) {
    const model = currentModel();
    const modes = ['default', 'acceptEdits', 'plan'];
    if (model && model.supportsAutoMode) modes.push('auto');
    if (status.canBypass) modes.push('bypassPermissions');
    const g = el('div', 'sheet-group');
    const modeFullMap = {
      default: t('mode_default_full'),
      acceptEdits: t('mode_accept_full'),
      plan: t('mode_plan_full'),
      auto: t('mode_auto_full'),
      bypassPermissions: t('mode_bypass_full'),
    };
    for (const mode of modes) {
      const danger = mode === 'bypassPermissions';
      const desc = danger && confirmBypass ? 'Tap again to confirm bypass mode.' : MODE_DESC[mode];
      g.appendChild(
        sheetOption(modeFullMap[mode] || MODE_LABEL[mode], desc, mode === s.permissionMode, () => {
          if (danger && mode !== s.permissionMode && !confirmBypass) {
            confirmBypass = true;
            renderSheet();
            return;
          }
          confirmBypass = false;
          updateSettings({ permissionMode: mode });
          closeSheet();
        }, danger ? 'danger' : '')
      );
    }
    body.appendChild(g);
    if (engineOf() === 'gpt') {
      body.appendChild(el('div', 'sheet-note', 'Headless GPT cannot prompt interactively: Plan is read-only; other modes run edits and commands directly.'));
    } else if (engineOf() === 'qwen') {
      body.appendChild(el('div', 'sheet-note', 'Headless OpenCode cannot prompt interactively: Plan is read-only; other modes run automatically.'));
    } else if (engineOf() !== 'claude') {
      body.appendChild(
        el('div', 'sheet-note', 'Headless Gemini cannot prompt interactively: Plan is read-only; Auto / Bypass allow shell commands.')
      );
    }
  }

  function renderInfo() {
    const box = el('div', 'sheet-info');
    const rows = [];
    if (status.cwd) rows.push(['Workspace', status.cwd]);
    if (status.geminiInit && status.geminiInit.model) rows.push(['Gemini', status.geminiInit.model]);
    const init = status.init;
    if (init) {
      if (init.model) rows.push(['Active model', init.model]);
      const auth = init.auth === 'none' ? 'claude.ai subscription' : init.auth === 'ANTHROPIC_API_KEY' ? 'API key' : init.auth || '—';
      rows.push(['Auth', auth]);
      if (init.version) rows.push(['Claude Code', init.version]);
    } else {
      rows.push(['Status', 'Starts on first message']);
    }
    for (const [key, value] of rows) {
      const row = el('div', 'info-row');
      row.append(el('span', 'info-key', key), el('span', 'info-val', value));
      box.appendChild(row);
    }
    return box;
  }

  function mcpSummary() {
    if (!status.init) return '—';
    const list = status.init.mcp || [];
    if (!list.length) return 'None';
    const ok = list.filter((m) => m.status === 'connected').length;
    const bad = list.filter((m) => m.status === 'failed').length;
    return `${ok}/${list.length} connected${bad ? ` · ${bad} failed` : ''}`;
  }

  function refreshMcp(start) {
    sheetView = 'mcp';
    const msg = start === true ? { type: 'mcp_status', start: true } : { type: 'mcp_status' };
    mcpState = send(msg) ? null : { live: false, servers: [], error: 'Bağlantı yok, biraz sonra tekrar dene.' };
    renderSheet();
  }

  // Re-rendering replaces the sheet; never while the user is typing in it
  // (on phones that would also close the keyboard).
  function refreshMcpSheet() {
    if (els.sheet.hidden || sheetView !== 'mcp') return;
    const active = document.activeElement;
    if (active && active.tagName === 'INPUT' && els.sheet.contains(active)) {
      mcpRenderPending = true;
      return;
    }
    renderSheet();
  }

  function isGitHubServer(server) {
    return /^github$/i.test(server.name) || GITHUB_HOST_RE.test(server.host || '');
  }

  // GitHub's MCP server has no OAuth client registration for other apps, so
  // its "sign in" cannot work; a token can.
  function githubHint() {
    const hint = el('span', 'opt-desc mcp-hint');
    hint.append(
      'GitHub bu girişi desteklemiyor; token ile bağlanılır. Terminal sekmesinde ',
      el('code', '', 'gh auth login'),
      " çalıştır (telefonda tek seferlik kodla giriş) ya da Space ayarlarına GITHUB_TOKEN secret'ı ekle. Sonra Yeniden bağlan'a dokun."
    );
    return hint;
  }

  // The sign-in page opens by itself: a tab opened right at the tap (pop-up
  // blockers allow that) is sent to the provider once the address arrives.
  let authWindow = null;
  function startMcpAuth(name) {
    if (!send({ type: 'mcp_auth', name })) return;
    mcpAuth.set(name, { phase: 'starting' });
    try {
      authWindow = window.open('', '_blank');
      if (authWindow) authWindow.document.write('<p style="font:16px sans-serif;padding:24px">Giriş sayfası hazırlanıyor…</p>');
    } catch {
      authWindow = null;
    }
    renderSheet();
  }

  function sendAuthWindow(url) {
    const href = safeHref(url);
    if (authWindow && !authWindow.closed && href) {
      try {
        authWindow.location.href = href;
        authWindow = null;
        return true;
      } catch {
        authWindow = null;
      }
    }
    return false;
  }

  function closeAuthWindow() {
    if (authWindow && !authWindow.closed) authWindow.close();
    authWindow = null;
  }

  function safeHref(url) {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
    } catch {
      return '';
    }
  }

  function mcpPasteForm(name, auth) {
    const form = el('form', 'mcp-paste');
    const input = el('input');
    input.type = 'text';
    input.inputMode = 'url';
    input.placeholder = 'http://localhost:…/callback?code=…';
    input.autocomplete = 'off';
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Girişten sonra açılan sayfanın adresi');
    input.value = auth.draft || '';
    input.addEventListener('input', () => {
      auth.draft = input.value;
    });
    input.addEventListener('focus', () => {
      // A restored draft: continue typing at its end.
      if (input.value && input.selectionStart === 0 && input.selectionEnd === 0) {
        try {
          input.setSelectionRange(input.value.length, input.value.length);
        } catch {
          // bazi tarayicilar desteklemez
        }
      }
    });
    input.addEventListener('blur', () => {
      // A status update may have arrived while typing. Applied a moment
      // later: rebuilding now would swap out the button being tapped
      // (the tap blurs the field before its click arrives).
      setTimeout(() => {
        if (mcpRenderPending) refreshMcpSheet();
      }, 400);
    });
    const submitBtn = el('button', 'mcp-retry primary', 'Gönder');
    submitBtn.type = 'submit';
    form.append(input, submitBtn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const url = input.value.trim();
      if (!url) return;
      input.blur();
      if (!send({ type: 'mcp_auth_url', name, url })) return;
      mcpAuth.set(name, { ...auth, phase: 'sending', error: '' });
      renderSheet();
    });
    return form;
  }

  function mcpAuthPanel(server, auth) {
    const box = el('div', 'mcp-auth');
    if (auth.phase === 'starting') {
      box.appendChild(el('span', 'opt-desc', 'Giriş bağlantısı hazırlanıyor…'));
    } else if (auth.phase === 'sending') {
      box.appendChild(el('span', 'opt-desc', 'Giriş tamamlanıyor…'));
    } else if (auth.phase === 'done') {
      box.appendChild(el('span', 'opt-desc mcp-ok', server.status === 'connected' ? 'Giriş tamamlandı.' : 'Giriş tamamlandı; sunucu yeniden bağlanıyor…'));
    } else if (auth.phase === 'error') {
      box.appendChild(el('span', 'mcp-error', auth.error));
      if (isGitHubServer(server)) box.appendChild(githubHint());
    } else if (auth.phase === 'open') {
      const href = safeHref(auth.authUrl);
      if (auth.opened) box.appendChild(el('span', 'opt-desc mcp-ok', 'Giriş sayfası yeni sekmede açıldı.'));
      if (href) {
        const link = el('a', 'mcp-auth-link', auth.opened ? 'Açılmadıysa buraya dokun ↗' : 'Giriş sayfasını aç ↗');
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        box.appendChild(link);
      }
      if (auth.mode === 'external') {
        box.appendChild(el('span', 'opt-desc', "Bağlantıyı açılan sayfada tamamla, sonra buraya dönüp Yeniden bağlan'a dokun."));
      } else if (auth.mode === 'redirect') {
        box.appendChild(el('span', 'opt-desc', 'Giriş yeni sekmede açılır. Bitince bu sekmeye dön; durum kendiliğinden güncellenir.'));
        if (!auth.showPaste) {
          box.appendChild(
            btn('Geri dönmedi mi? Adresi yapıştır', 'mcp-link-btn', () => {
              auth.showPaste = true;
              renderSheet();
            })
          );
        }
      } else {
        box.appendChild(
          el('span', 'opt-desc', 'Girişten sonra tarayıcı “sayfaya ulaşılamıyor” diyecek; bu normal. O sayfanın adres çubuğundaki adresin tamamını kopyalayıp buraya yapıştır:')
        );
      }
      if (auth.error) box.appendChild(el('span', 'mcp-error', auth.error));
      if (auth.mode === 'paste' || auth.showPaste) box.appendChild(mcpPasteForm(server.name, auth));
    }
    return box;
  }

  function mcpSource(server) {
    return server.source || server.scope || '';
  }

  function setMcpEdit(name, edit) {
    if (edit) mcpEdit.set(name, edit);
    else mcpEdit.delete(name);
    if (edit && edit.phase === 'confirm') mcpReveal = name;
    renderSheet();
  }

  // Scrolls just enough to show a row's confirmation, never past its top.
  function revealMcpRow(body, name) {
    const row = [...body.querySelectorAll('.mcp-row')].find((r) => r.dataset.name === name);
    if (!row) return;
    const b = body.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const below = r.bottom - b.bottom + 12;
    if (below > 0) body.scrollTop += Math.min(below, Math.max(0, r.top - b.top - 8));
  }

  function sendMcpEdit(server, edit) {
    const msg =
      edit.action === 'remove'
        ? { type: 'mcp_remove', name: server.name, scope: mcpSource(server) }
        : { type: 'mcp_toggle', name: server.name, enabled: edit.action === 'enable' };
    if (!send(msg)) return;
    mcpNotice = '';
    setMcpEdit(server.name, { action: edit.action, phase: 'busy' });
  }

  // Files under /tmp are wiped when the Space restarts: the server stops
  // working (or will) until it is installed in a folder that stays.
  function tempHint(server) {
    const hint = el('span', 'opt-desc mcp-hint mcp-warn');
    hint.append(
      server.tmpGone ? 'Dosyaları geçici klasördeydi (' : 'Geçici klasörde çalışıyor (',
      el('code', '', server.tmpPath),
      server.tmpGone
        ? ') ve yeniden başlatmada silindi. Kalıcı kur: Claude onu kalıcı bir klasöre yeniden kursun.'
        : '): Space yeniden başlayınca silinecek. Kalıcı yap: Claude onu kalıcı bir klasöre taşısın.'
    );
    return hint;
  }

  function mcpPermanentText(server) {
    const folder = `~/mcp-servers/${server.name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '') || 'sunucu'}`;
    const source = mcpSource(server);
    const scope = REMOVABLE_SOURCES.has(source) ? source : 'user';
    const lines = server.tmpGone
      ? [
          `“${server.name}” MCP sunucusu geçici klasöre (${server.tmpPath}) kurulmuş. /tmp, Space her yeniden başladığında silindiği için dosyaları gitti ve sunucu çalışmıyor.`,
          `Onu kalıcı olarak ${folder} klasörüne yeniden kur (nereden kurulduğunu bilmiyorsan ~/.claude/projects altındaki eski konuşma kayıtlarına bak),`,
        ]
      : [
          `“${server.name}” MCP sunucusu geçici klasörde (${server.tmpPath}) çalışıyor. /tmp, Space her yeniden başladığında silindiği için bir sonraki yeniden başlatmada dosyaları gidecek.`,
          `Onu kalıcı olarak ${folder} klasörüne taşı (gerekirse yeniden kur),`,
        ];
    return `${lines.join(' ')} ayarını aynı adla ve aynı kapsamla (--scope ${scope}) bu yola göre güncelle ve claude mcp list ile çalıştığını doğrula. Şu anki ayarı: claude mcp get ${server.name}`;
  }

  // Puts a ready request for Claude in the message box; the user reviews and sends it.
  function askClaude(text) {
    closeSheet();
    const current = els.input.value.trim();
    els.input.value = current ? `${current}\n\n${text}` : text;
    autoGrow();
    updateComposer();
    els.input.focus();
    els.input.setSelectionRange(els.input.value.length, els.input.value.length);
  }

  // A command that wraps only between words ("--restore" stays whole).
  function commandCode(text) {
    const code = el('code', 'mcp-cmd');
    text.split(' ').forEach((word, i) => {
      if (i) code.append(' ');
      code.appendChild(el('span', '', word));
    });
    return code;
  }

  // Removing (or switching off) asks once more, right in the row.
  function mcpEditPanel(server, edit) {
    const box = el('div', 'mcp-auth mcp-confirm');
    if (edit.phase === 'busy') {
      const label = { remove: 'Kaldırılıyor…', disable: 'Kapatılıyor…', enable: 'Açılıyor…' }[edit.action];
      box.appendChild(el('span', 'opt-desc', label));
      return box;
    }
    if (edit.phase === 'removed') {
      box.appendChild(el('span', 'opt-desc mcp-ok', 'Kaldırıldı; Claude yeniden başlayınca listeden düşer.'));
      return box;
    }
    if (edit.action === 'remove') {
      const source = mcpSource(server);
      const lines = [`“${server.name}” kalıcı olarak kaldırılsın mı? ${REMOVE_WHERE[source] || ''}`];
      if (REMOVE_EFFECT[server.name]) lines.push(REMOVE_EFFECT[server.name]);
      // Agent Web's ready-made servers come back with one command.
      const readyMade = !!REMOVE_EFFECT[server.name] && source === 'user';
      const desc = el('span', 'opt-desc mcp-hint');
      desc.append(
        `${lines.join(' ')} Geri eklemek için Terminal'de `,
        commandCode(readyMade ? `node /app/scripts/setup-mcp.js --restore ${server.name}` : 'claude mcp add'),
        readyMade ? '.' : ' gerekir.'
      );
      box.appendChild(desc);
    } else {
      box.appendChild(
        el('span', 'opt-desc', `“${server.name}” bir claude.ai bağlayıcısı, buradan silinemez. Bu oturumda kapatılır ve Aç'a dokunana kadar kapalı kalır. Tüm oturumlardan kaldırmak için claude.ai'da Ayarlar → Bağlayıcılar.`)
      );
      const link = el('a', 'mcp-link-btn', 'claude.ai bağlayıcıları ↗');
      link.href = 'https://claude.ai/settings/connectors';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      box.appendChild(link);
    }
    if (edit.error) box.appendChild(el('span', 'mcp-error', edit.error));
    const actions = el('div', 'mcp-confirm-actions');
    actions.append(
      btn('Vazgeç', 'mcp-retry', () => setMcpEdit(server.name, null)),
      btn(edit.action === 'remove' ? 'Kaldır' : 'Kapat', 'mcp-retry danger', () => sendMcpEdit(server, edit))
    );
    box.appendChild(actions);
    return box;
  }

  function mcpRow(server) {
    const auth = mcpAuth.get(server.name);
    const edit = mcpEdit.get(server.name);
    const row = el('div', 'mcp-row');
    row.dataset.name = server.name;
    const text = el('div', 'opt-text');
    text.appendChild(el('span', 'opt-title', server.name));
    const meta = [];
    if (MCP_SCOPE[server.scope]) meta.push(MCP_SCOPE[server.scope]);
    if (server.status === 'connected' && typeof server.tools === 'number') meta.push(`${server.tools} tools`);
    if (meta.length) text.appendChild(el('span', 'opt-desc', meta.join(' · ')));
    if (server.error) text.appendChild(el('span', 'mcp-error', server.error));
    if (server.tmpPath) text.appendChild(tempHint(server));
    const needsLogin = server.status === 'needs-auth' || (server.status === 'failed' && AUTH_ERROR_RE.test(server.error || ''));
    if (!auth || auth.phase === 'done') {
      if (needsLogin && isGitHubServer(server)) text.appendChild(githubHint());
      else if (server.status === 'needs-auth') text.appendChild(el('span', 'opt-desc', 'This server requires sign-in: tap Sign in.'));
    }
    const side = el('div', 'mcp-side');
    side.appendChild(el('span', `mcp-badge ${server.status}`, MCP_STATUS[server.status] || server.status || '?'));
    const busy = auth && (auth.phase === 'starting' || auth.phase === 'sending');
    if (server.status === 'needs-auth' && !busy) {
      // While a sign-in link is open, a new one can still be requested (an
      // expired or closed page), but the link itself is the main action.
      const open = auth && auth.phase === 'open';
      side.appendChild(btn(open ? 'Refresh link' : 'Sign in', open ? 'mcp-retry' : 'mcp-retry primary', () => startMcpAuth(server.name)));
    }
    // A login waits on "Sign in". Logins finished elsewhere (GitHub's token
    // via gh auth login or a secret, a claude.ai connector) need a reconnect.
    const elsewhere = isGitHubServer(server) || (auth && auth.mode === 'external');
    // Reconnecting cannot bring back files that were wiped with /tmp.
    const canReconnect = !server.tmpGone && (server.status === 'failed' || (server.status === 'needs-auth' && elsewhere));
    if (mcpState.live && canReconnect && !busy && !edit) {
      side.appendChild(
        btn('Reconnect', 'mcp-retry', () => {
          mcpState = send({ type: 'mcp_reconnect', name: server.name }) ? null : { ...mcpState, error: 'Offline; try again in a moment.' };
          renderSheet();
        })
      );
    }
    const source = mcpSource(server);
    if (server.tmpPath && !edit && !busy) {
      side.appendChild(btn(server.tmpGone ? 'Install permanently' : 'Make permanent', 'mcp-retry primary', () => askClaude(mcpPermanentText(server))));
    }
    if (!edit) {
      if (server.status === 'disabled') {
        side.appendChild(btn('Enable', 'mcp-retry primary', () => sendMcpEdit(server, { action: 'enable' })));
      }
      if (REMOVABLE_SOURCES.has(source)) {
        text.appendChild(btn('Remove', 'mcp-text-btn', () => setMcpEdit(server.name, { action: 'remove', phase: 'confirm' })));
      } else if (source === 'claudeai' && server.status !== 'disabled') {
        text.appendChild(btn('Disable', 'mcp-text-btn', () => setMcpEdit(server.name, { action: 'disable', phase: 'confirm' })));
      }
    }
    row.append(text, side);
    if (auth && !edit) row.appendChild(mcpAuthPanel(server, auth));
    if (edit) row.appendChild(mcpEditPanel(server, edit));
    return row;
  }

  function renderSheetMcp(body) {
    if (!mcpState) {
      body.appendChild(el('div', 'sheet-note', 'Loading status…'));
      return;
    }
    if (mcpState.error) body.appendChild(el('div', 'sheet-note error', mcpState.error));
    if (mcpNotice) body.appendChild(el('div', 'sheet-note ok', mcpNotice));
    if (!mcpState.live) {
      body.appendChild(
        el('div', 'sheet-note', mcpState.servers.length
          ? 'Claude is not running right now; showing the last known status.'
          : 'Claude is not running right now; MCP servers connect when Claude starts.')
      );
      const live = el('div', 'sheet-group');
      live.appendChild(
        sheetOption('Start Claude and refresh live status', 'No message is sent; your conversation continues as is.', false, () => refreshMcp(true))
      );
      body.appendChild(live);
    }
    if (mcpState.servers.length) {
      const g = el('div', 'sheet-group');
      for (const server of mcpState.servers) g.appendChild(mcpRow(server));
      body.appendChild(g);
    } else if (mcpState.live) {
      body.appendChild(el('div', 'sheet-note', 'No MCP servers configured.'));
    }
    const running = !!status.running;
    const restart = sheetOption(
      'Restart Claude',
      running ? 'Unavailable while a turn is running.' : 'Keeps your conversation; reloads ~/.claude.json and .mcp.json on the next message.',
      false,
      () => {
        if (status.running) return;
        send({ type: 'restart' });
        closeSheet();
      }
    );
    restart.disabled = running;
    const g = el('div', 'sheet-group');
    g.appendChild(restart);
    body.appendChild(g);
  }

  function renderSheet() {
    if (!status) return;
    // Every render shows the latest state, including deferred MCP updates.
    mcpRenderPending = false;
    const s = status.settings;
    const header = el('div', 'sheet-header');
    if (sheetView === 'main') header.appendChild(iconBtn('×', 'Close', closeSheet));
    else {
      header.appendChild(
        iconBtn('‹', 'Geri', () => {
          sheetView = 'main';
          confirmBypass = false;
          renderSheet();
        })
      );
    }
    const titles = { effort: t('effort'), mode: t('permission_mode'), mcp: t('mcp_servers'), gmodel: t('gemini_model'), xmodel: t('gpt_model') };
    header.appendChild(el('div', 'sheet-title', titles[sheetView] || t('model_pill_label')));
    if (sheetView === 'mcp') header.appendChild(iconBtn('↻', 'Refresh', refreshMcp));
    else header.appendChild(el('span', 'sheet-spacer'));
    const body = el('div', 'sheet-body');
    if (sheetView === 'effort') renderSheetEffort(body, s);
    else if (sheetView === 'mode') renderSheetMode(body, s);
    else if (sheetView === 'mcp') renderSheetMcp(body);
    else if (sheetView === 'gmodel') renderSheetGeminiModel(body, s);
    else if (sheetView === 'xmodel') renderSheetGptModel(body, s);
    else renderSheetMain(body, s);
    const old = els.sheet.querySelector('.sheet-body');
    const scroll = old && sheetShownView === sheetView && !sheetToTop ? old.scrollTop : 0;
    sheetToTop = false;
    els.sheet.replaceChildren(el('div', 'sheet-handle'), header, body);
    sheetShownView = sheetView;
    if (scroll) body.scrollTop = scroll;
    if (mcpReveal) {
      if (sheetView === 'mcp') revealMcpRow(body, mcpReveal);
      mcpReveal = '';
    }
  }

  function openSheet(view) {
    if (!status) return;
    // Close the soft keyboard so the sheet sits at the real bottom of the screen.
    if (document.activeElement === els.input) els.input.blur();
    sheetView = view || 'main';
    confirmBypass = false;
    sheetShownView = null;
    renderSheet();
    els.sheet.hidden = false;
    els.sheetBackdrop.hidden = false;
    requestAnimationFrame(() => {
      els.sheet.classList.add('open');
      els.sheetBackdrop.classList.add('open');
    });
  }

  function closeSheet() {
    if (els.sheet.hidden) return;
    // Finished sign-ins need no more notes; ones still waiting stay.
    for (const [name, auth] of mcpAuth) {
      if (auth.phase === 'done' || auth.phase === 'error') mcpAuth.delete(name);
    }
    for (const [name, edit] of mcpEdit) {
      if (edit.phase === 'confirm') mcpEdit.delete(name);
    }
    mcpNotice = '';
    els.sheet.classList.remove('open');
    els.sheetBackdrop.classList.remove('open');
    setTimeout(() => {
      if (!els.sheet.classList.contains('open')) {
        els.sheet.hidden = true;
        els.sheetBackdrop.hidden = true;
      }
    }, 220);
  }

  els.modelPill.addEventListener('click', () => openSheet('main'));
  if (els.targetPill) {
    els.targetPill.addEventListener('click', () => {
      mixTarget = mixTarget === 'claude' ? 'gemini' : 'claude';
      try {
        if (sessionName) window.localStorage.setItem(`agentweb.mixTarget.${sessionName}`, mixTarget);
      } catch {
        // depolama kapali
      }
      updatePills();
      els.input.focus();
    });
  }
  els.modePill.addEventListener('click', () => openSheet('mode'));
  els.sheetBackdrop.addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!lightbox.hidden) closeLightbox();
    else closeSheet();
  });

  // ---- composer ----

  function autoGrow() {
    els.input.style.height = 'auto';
    els.input.style.height = `${Math.min(els.input.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
  }

  function submit() {
    const text = els.input.value.trim();
    if (attachments.some((a) => a.status === 'preparing' || a.status === 'uploading')) return;
    const ready = attachments.filter((a) => a.status === 'ready');
    const keepingFiles = !!(editing && lastUser && lastUser.uuid === editing.uuid && lastUser.files);
    if (!text && !ready.length && !keepingFiles) {
      if (status && status.running) send({ type: 'stop' });
      return;
    }
    const msg = { type: 'send', text, attachments: ready.map((a) => a.info.id) };
    if (engineOf() === 'mixed') msg.target = mixTarget;
    if (editing) {
      msg.editOf = editing.uuid;
      msg.keepAttachments = true;
    }
    if (send(msg)) {
      els.input.value = '';
      cancelEdit();
      els.slashPop.hidden = true;
      clearAttachments();
      autoGrow();
      updateComposer();
      scrollToBottom();
    }
  }

  // ---- attachments: pick / paste / drop, upload right away, send by id ----

  function canvasBlob(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }

  async function prepareFile(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || typeof createImageBitmap !== 'function') return file;
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      return file;
    }
    const edge = Math.max(bitmap.width, bitmap.height);
    if (edge <= IMAGE_MAX_EDGE && file.size <= IMAGE_MAX_BYTES) {
      if (bitmap.close) bitmap.close();
      return file;
    }
    const scale = Math.min(1, IMAGE_MAX_EDGE / edge);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    let blob = null;
    let ext = '.jpg';
    if (file.type === 'image/png') {
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      blob = await canvasBlob(canvas, 'image/png');
      ext = '.png';
    }
    if (!blob || blob.size > IMAGE_MAX_BYTES) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      blob = await canvasBlob(canvas, 'image/jpeg', 0.88);
      ext = '.jpg';
    }
    if (bitmap.close) bitmap.close();
    if (!blob) return file;
    const base = (file.name || 'gorsel').replace(/\.[^.]+$/, '') || 'gorsel';
    return new File([blob], base + ext, { type: blob.type });
  }

  function uploadBlob(item, file, session) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      item.xhr = xhr;
      xhr.open('POST', `/api/upload/${encodeURIComponent(session)}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'dosya'));
      xhr.setRequestHeader('X-File-Type', file.type || '');
      xhr.upload.addEventListener('progress', (e) => {
        if (!e.lengthComputable) return;
        item.progress = e.loaded / e.total;
        renderAttachList();
      });
      xhr.addEventListener('load', () => {
        item.xhr = null;
        if (xhr.status === 401) {
          window.location.href = '/login.html';
          return;
        }
        let body = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          body = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && body && body.id) resolve(body);
        else reject(new Error((body && body.error) || `Yüklenemedi (HTTP ${xhr.status})`));
      });
      xhr.addEventListener('error', () => {
        item.xhr = null;
        reject(new Error('Yükleme başarısız, bağlantını kontrol et.'));
      });
      xhr.addEventListener('abort', () => {
        item.xhr = null;
        reject(new Error('İptal edildi'));
      });
      xhr.send(file);
    });
  }

  async function startUpload(item) {
    const session = sessionName;
    const file = await prepareFile(item.file);
    if (!attachments.includes(item) || session !== sessionName) return;
    item.name = file.name || item.name;
    item.size = file.size;
    item.status = 'uploading';
    renderAttachList();
    try {
      const info = await uploadBlob(item, file, session);
      if (!attachments.includes(item) || session !== sessionName) {
        fetch(`/api/upload/${encodeURIComponent(session)}/${encodeURIComponent(info.id)}`, { method: 'DELETE' }).catch(() => {});
        return;
      }
      item.info = info;
      item.status = 'ready';
    } catch (err) {
      if (!attachments.includes(item)) return;
      item.status = 'error';
      item.error = err.message;
    }
    renderAttachList();
    updateComposer();
  }

  function addFiles(list) {
    if (!sessionName) return;
    for (const file of Array.from(list || [])) {
      if (attachments.length >= MAX_FILES) {
        showLive(`Bir mesaja en fazla ${MAX_FILES} dosya eklenebilir.`, 4000);
        break;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        showLive(`${file.name}: dosya çok büyük (en fazla 50 MB).`, 5000);
        continue;
      }
      const item = {
        key: ++attachSeq,
        file,
        name: file.name || 'dosya',
        size: file.size,
        isImage: /^image\//.test(file.type),
        status: 'preparing',
        progress: 0,
        info: null,
        error: '',
        previewUrl: null,
        xhr: null,
      };
      if (item.isImage) item.previewUrl = URL.createObjectURL(file);
      attachments.push(item);
      startUpload(item);
    }
    renderAttachList();
    updateComposer();
  }

  function removeAttachment(item) {
    attachments = attachments.filter((a) => a !== item);
    if (item.xhr) item.xhr.abort();
    if (item.info && sessionName) {
      fetch(`/api/upload/${encodeURIComponent(sessionName)}/${encodeURIComponent(item.info.id)}`, { method: 'DELETE' }).catch(() => {});
    }
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    renderAttachList();
    updateComposer();
  }

  // After sending the files belong to the message; only local previews go.
  function clearAttachments() {
    for (const item of attachments) {
      if (item.xhr) item.xhr.abort();
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    attachments = [];
    renderAttachList();
  }

  function renderAttachList() {
    els.attachList.hidden = attachments.length === 0;
    els.attachList.replaceChildren();
    for (const item of attachments) {
      const chip = el('div', `attach-chip ${item.status}${item.previewUrl ? ' image' : ''}`);
      chip.title = item.status === 'error' ? `${item.name}: ${item.error}` : item.name;
      if (item.previewUrl) {
        const img = el('img');
        img.src = item.previewUrl;
        img.alt = item.name;
        chip.appendChild(img);
      } else {
        const text = el('span', 'attach-text');
        text.append(el('span', 'attach-name', item.name), el('span', 'attach-meta', item.status === 'error' ? 'Hata' : formatSize(item.size)));
        chip.appendChild(text);
      }
      if (item.status === 'preparing' || item.status === 'uploading') {
        const bar = el('span', 'attach-progress');
        bar.style.width = `${Math.round((item.status === 'uploading' ? item.progress : 0) * 100)}%`;
        chip.appendChild(bar);
      }
      if (item.status === 'error' && item.previewUrl) chip.appendChild(el('span', 'attach-badge', '!'));
      const remove = btn('×', 'attach-remove', () => removeAttachment(item));
      remove.setAttribute('aria-label', `${item.name} dosyasını kaldır`);
      chip.appendChild(remove);
      els.attachList.appendChild(chip);
    }
  }

  els.attachBtn.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', () => {
    addFiles(els.fileInput.files);
    els.fileInput.value = '';
  });
  els.input.addEventListener('paste', (e) => {
    const files = e.clipboardData && e.clipboardData.files;
    if (files && files.length) {
      e.preventDefault();
      addFiles(files);
    }
  });
  const hasFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
  els.view.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || !sessionName) return;
    e.preventDefault();
    els.view.classList.add('dragging');
  });
  els.view.addEventListener('dragleave', (e) => {
    if (!els.view.contains(e.relatedTarget)) els.view.classList.remove('dragging');
  });
  els.view.addEventListener('drop', (e) => {
    els.view.classList.remove('dragging');
    if (!hasFiles(e) || !sessionName) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });

  els.input.addEventListener('input', () => {
    autoGrow();
    updateComposer();
    updateSlash();
    emit('typing', true);
  });
  els.input.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement !== els.input) els.slashPop.hidden = true;
    }, 200);
  });
  els.input.addEventListener('keydown', (e) => {
    if (!els.slashPop.hidden && slashItems.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        slashIndex = (slashIndex + (e.key === 'ArrowDown' ? 1 : slashItems.length - 1)) % slashItems.length;
        updateSlash();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
        e.preventDefault();
        pickSlash(slashItems[slashIndex]);
        return;
      }
      if (e.key === 'Escape') {
        els.slashPop.hidden = true;
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !coarsePointer && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  });
  els.composer.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });

  // ---- connection ----

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
      return true;
    }
    showLive('Bağlantı yok, biraz sonra tekrar dene.', 4000);
    return false;
  }

  function handleMessage(msg) {
    switch (msg.type) {
      case 'hello':
        // After a reconnect, answers to operations sent before are lost.
        for (const [name, edit] of mcpEdit) {
          if (edit.phase === 'busy') mcpEdit.delete(name);
        }
        resetView();
        applyStatus(msg.status);
        if (msg.history.length) {
          for (const ev of msg.history) renderEvent(ev, false);
          eventCount = msg.history.length;
        } else {
          renderEmpty();
        }
        refreshEditControls();
        scrollToBottom();
        emit('hello', msg.status);
        break;
      case 'event':
        if (eventCount === 0) els.list.replaceChildren();
        eventCount += 1;
        renderEvent(msg.event, true);
        if (msg.event.t === 'user' || msg.event.t === 'result' || msg.event.t === 'choice' || msg.event.t === 'choice_done') refreshEditControls();
        afterAppend();
        break;
      case 'draft':
        if (eventCount === 0) els.list.replaceChildren();
        handleDraft(msg);
        break;
      case 'draft_done':
        handleDraftDone(msg.key);
        break;
      case 'status':
        applyStatus(msg.status);
        break;
      case 'rate':
        if (status) status.rateLimit = msg.info;
        updateRate(msg.info);
        break;
      case 'usage':
        if (status && status.running) {
          status.turn = msg.turn;
          if (typeof msg.now === 'number') clockOffset = Date.now() - msg.now;
          updateTurnStatus();
        }
        break;
      case 'mcp':
        mcpState = { live: !!msg.live, servers: Array.isArray(msg.servers) ? msg.servers : [], error: msg.error || '' };
        // A removed server leaves the list once Claude has restarted.
        for (const [name, edit] of mcpEdit) {
          if (edit.phase === 'removed' && !mcpState.servers.some((s) => s.name === name)) mcpEdit.delete(name);
        }
        refreshMcpSheet();
        updateAuthBar();
        break;
      case 'mcp_removed': {
        if (typeof msg.name !== 'string') break;
        if (msg.ok) {
          mcpEdit.set(msg.name, { action: 'remove', phase: 'removed' });
          const done = msg.already ? `“${msg.name}” zaten kaldırılmıştı.` : `“${msg.name}” kaldırıldı.`;
          mcpNotice = msg.pending ? `${done} Claude şu an yanıt verdiği için yanıt bitince yeniden başlayacak.` : done;
          // The row is about to go: show the note at the top instead.
          if (!msg.pending) sheetToTop = true;
        } else {
          mcpEdit.set(msg.name, { action: 'remove', phase: 'confirm', error: msg.error || 'Kaldırılamadı.' });
          mcpReveal = msg.name;
        }
        refreshMcpSheet();
        break;
      }
      case 'mcp_toggled': {
        if (typeof msg.name !== 'string') break;
        if (msg.ok) {
          mcpEdit.delete(msg.name);
          mcpNotice = msg.enabled ? `“${msg.name}” açıldı.` : `“${msg.name}” bu oturumda kapatıldı.`;
        } else if (msg.enabled) {
          mcpEdit.delete(msg.name);
          mcpNotice = '';
          mcpState = mcpState ? { ...mcpState, error: msg.error || 'Açılamadı.' } : mcpState;
        } else {
          mcpEdit.set(msg.name, { action: 'disable', phase: 'confirm', error: msg.error || 'Kapatılamadı.' });
          mcpReveal = msg.name;
        }
        refreshMcpSheet();
        break;
      }
      case 'mcp_auth': {
        if (typeof msg.name !== 'string') break;
        const prev = mcpAuth.get(msg.name) || {};
        if (msg.error) {
          closeAuthWindow();
          mcpAuth.set(msg.name, { phase: 'error', error: msg.error });
        } else if (msg.done) {
          closeAuthWindow();
          mcpAuth.set(msg.name, { phase: 'done' });
        } else if (msg.authUrl) {
          const opened = sendAuthWindow(msg.authUrl);
          mcpAuth.set(msg.name, { phase: 'open', authUrl: msg.authUrl, mode: msg.mode || 'paste', draft: prev.draft || '', opened });
        }
        refreshMcpSheet();
        break;
      }
      case 'mcp_auth_done': {
        if (typeof msg.name !== 'string') break;
        const prev = mcpAuth.get(msg.name);
        if (msg.ok) {
          mcpAuth.set(msg.name, { phase: 'done' });
          authDismissed.add(msg.name);
          showLive(`“${msg.name}” girişi tamamlandı ve bağlandı.`, 5000);
          setTimeout(updateAuthBar, 500);
        }
        else if (prev && prev.authUrl) mcpAuth.set(msg.name, { ...prev, phase: 'open', showPaste: true, error: msg.error || 'Giriş tamamlanamadı.' });
        else mcpAuth.set(msg.name, { phase: 'error', error: msg.error || 'Giriş tamamlanamadı.' });
        refreshMcpSheet();
        break;
      }
      case 'live':
        showLive(msg.text, 6000);
        break;
      case 'reset':
        resetView();
        renderEmpty();
        emit('reset', null);
        break;
      case 'restore_draft':
        if (typeof msg.text === 'string' && !els.input.value.trim()) {
          els.input.value = msg.text;
          autoGrow();
          updateComposer();
        }
        break;
      case 'commands':
        commands = Array.isArray(msg.commands) ? msg.commands : [];
        if (!msg.live) commandsRequested = false;
        updateSlash();
        break;
      default:
        break;
    }
  }

  async function scheduleReconnect() {
    try {
      const res = await fetch('/api/sessions');
      if (res.status === 401) {
        window.location.href = '/login.html';
        return;
      }
    } catch {
      // ag yoksa yine de tekrar dene
    }
    if (closedByUs) return;
    reconnectTimer = setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 10000);
  }

  function connect() {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const sock = new WebSocket(`${proto}://${window.location.host}/ws/chat/${encodeURIComponent(sessionName)}`);
    ws = sock;
    sock.addEventListener('open', () => {
      if (ws !== sock) return;
      connected = true;
      reconnectDelay = 1000;
      hideLive();
      updateComposer();
      if (document.hidden) sock.send(JSON.stringify({ type: 'visibility', visible: false }));
    });
    sock.addEventListener('message', (e) => {
      if (ws !== sock) return;
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      handleMessage(msg);
    });
    sock.addEventListener('close', () => {
      if (ws !== sock) return;
      connected = false;
      updateComposer();
      if (closedByUs) return;
      showLive('Bağlantı koptu, yeniden bağlanılıyor…', 0);
      scheduleReconnect();
    });
  }

  // Push notifications go out only while nobody is looking at the chat.
  document.addEventListener('visibilitychange', () => {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'visibility', visible: !document.hidden }));
    if (!document.hidden) updateContext();
  });
  setInterval(updateContext, 60000);

  function open(name) {
    // Switching back from the terminal tab: the socket never closed, keep it.
    if (name === sessionName && !closedByUs) return;
    close();
    sessionName = name;
    try {
      mixTarget = window.localStorage.getItem(`agentweb.mixTarget.${name}`) === 'gemini' ? 'gemini' : 'claude';
    } catch {
      mixTarget = 'claude';
    }
    closedByUs = false;
    commands = null;
    commandsRequested = false;
    renderEmpty();
    connect();
  }

  function close() {
    closedByUs = true;
    clearTimeout(reconnectTimer);
    if (ws) {
      const sock = ws;
      ws = null;
      sock.close();
    }
    connected = false;
    status = null;
    clearAttachments();
    sessionName = null;
    closeSheet();
    mcpAuth.clear();
    mcpEdit.clear();
    mcpNotice = '';
    mcpState = null;
    closeLightbox();
    hideLive();
    els.rate.hidden = true;
    resetView();
    updateComposer();
    updateTurnStatus();
  }

  if (window.AgentI18n) {
    window.AgentI18n.onChange(() => {
      updatePills();
      updateComposer();
      updateTurnStatus();
    });
  }

  window.ChatView = {
    open,
    close,
    newChat: (summary) => send({ type: 'new_chat', summary: summary === true }),
    hasMessages: () => eventCount > 0,
    onStatus: (fn) => {
      onStatusChange = fn;
    },
    // For the side panels.
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    askClaude: (text) => askClaude(text),
    send: (obj) => send(obj),
    status: () => status,
    session: () => sessionName,
    reloadPrompts: () => loadPrompts(),
    renderMarkdown: (node, text) => renderMarkdown(node, text),
    isTyping: () => document.activeElement === els.input && els.input.value.length > 0,
    pendingPermission: () => [...permCards.values()].some((p) => p.actions) || choiceCards.size > 0,
  };
})();
