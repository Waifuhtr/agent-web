// Side-menu panels: conversation history, files, git, project memory,
// skills, avatar & voice (ElevenLabs), Gemini, usage and settings.
(function () {
  const panelEl = document.getElementById('panel');
  let current = null;
  let ctx = {};
  let seq = 0;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function btn(text, cls, onClick) {
    const b = el('button', cls || 'btn small', text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  function field(labelText, input) {
    const wrap = el('label', 'p-field');
    wrap.append(el('span', 'p-label', labelText), input);
    return wrap;
  }

  function input(type, value, placeholder) {
    const i = el('input', 'p-input');
    i.type = type || 'text';
    if (value !== undefined) i.value = value;
    if (placeholder) i.placeholder = placeholder;
    i.autocomplete = 'off';
    i.setAttribute('autocapitalize', 'off');
    i.spellcheck = false;
    return i;
  }

  function select(options, value, onChange) {
    const s = el('select', 'p-input');
    for (const [v, label] of options) {
      const o = el('option', null, label);
      o.value = v;
      if (v === value) o.selected = true;
      s.appendChild(o);
    }
    if (onChange) s.addEventListener('change', () => onChange(s.value));
    return s;
  }

  function toggle(labelText, checked, onChange, desc) {
    const row = el('label', 'p-toggle');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = !!checked;
    box.addEventListener('change', () => onChange(box.checked));
    const text = el('span', 'p-toggle-text');
    text.appendChild(el('span', 'p-toggle-title', labelText));
    if (desc) text.appendChild(el('span', 'p-hint', desc));
    row.append(box, text);
    return row;
  }

  function section(title, ...children) {
    const s = el('section', 'p-section');
    if (title) s.appendChild(el('h3', 'p-h', title));
    for (const c of children) if (c) s.appendChild(c);
    return s;
  }

  function note(text, cls) {
    return el('div', `p-note${cls ? ` ${cls}` : ''}`, text);
  }

  function fmtBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return `${v} B`;
    if (v < 1024 * 1024) return `${Math.round(v / 1024)} KB`;
    if (v < 1024 ** 3) return `${(v / 1024 / 1024).toFixed(1)} MB`;
    return `${(v / 1024 ** 3).toFixed(2)} GB`;
  }

  function fmtTokens(n) {
    const v = Math.round(n || 0);
    if (v < 1000) return String(v);
    if (v < 1e6) return `${(v / 1000).toFixed(v < 1e5 ? 1 : 0)}k`;
    return `${(v / 1e6).toFixed(1)}M`;
  }

  function fmtDate(ts) {
    return ts ? new Date(ts).toLocaleString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  }

  async function api(url, options = {}) {
    const opts = { ...options };
    if (opts.json !== undefined) {
      opts.body = JSON.stringify(opts.json);
      opts.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
      delete opts.json;
    }
    const res = await fetch(url, opts);
    if (res.status === 401) {
      window.location.href = '/login.html';
      throw new Error('Oturum kapandı.');
    }
    const type = res.headers.get('content-type') || '';
    const body = type.includes('json') ? await res.json().catch(() => null) : await res.text();
    if (!res.ok) throw new Error((body && body.error) || `HTTP ${res.status}`);
    return body;
  }

  const enc = encodeURIComponent;

  // ---- frame ----

  const t = (k, v) => (window.AgentI18n ? window.AgentI18n.t(k, v) : k);

  const TITLE_KEYS = {
    history: 'panel_history',
    files: 'panel_files',
    git: 'panel_git',
    memory: 'panel_memory',
    tree: 'panel_tree',
    skills: 'panel_skills',
    gemini: 'panel_gemini',
    usage: 'panel_usage',
    settings: 'panel_settings',
  };
  const titleOf = (name) => t(TITLE_KEYS[name] || name);
  const TITLES = new Proxy({}, { get: (_, k) => titleOf(String(k)) });

  function frame(title, actions) {
    const head = el('div', 'p-head');
    const back = btn('‹', 'icon-btn always p-back', () => {
      if (ctx.onBack) ctx.onBack();
      else close();
    });
    back.setAttribute('aria-label', t('back'));
    head.append(back, el('div', 'p-title', title));
    if (actions) head.appendChild(actions);
    const closeBtn = btn('✕', 'icon-btn always', close);
    closeBtn.setAttribute('aria-label', t('close'));
    head.appendChild(closeBtn);
    const body = el('div', 'p-body');
    panelEl.replaceChildren(head, body);
    return body;
  }

  function open(name, options = {}) {
    current = name;
    ctx = { session: options.session || (window.AgentApp && window.AgentApp.session()), onBack: null };
    panelEl.setAttribute('aria-label', TITLES[name] || name);
    panelEl.hidden = false;
    requestAnimationFrame(() => panelEl.classList.add('open'));
    render();
  }

  function close() {
    panelEl.classList.remove('open');
    current = null;
    seq += 1;
    setTimeout(() => {
      if (!current) {
        panelEl.hidden = true;
        panelEl.replaceChildren();
      }
    }, 200);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) close();
  });

  function render() {
    const fn = RENDER[current];
    if (fn) fn().catch((err) => frame(TITLES[current] || '').appendChild(note(err.message, 'error')));
  }

  function guard() {
    const mine = ++seq;
    return () => mine === seq;
  }

  // ---- history ----

  function transcript(events) {
    const box = el('div', 'p-transcript');
    for (const e of events) {
      if (e.parent) continue;
      if (e.t === 'user') {
        const m = el('div', 'msg user');
        m.appendChild(el('div', 'bubble', e.text || (e.attachments ? `(${e.attachments.length} ek)` : '')));
        box.appendChild(m);
      } else if (e.t === 'text') {
        const m = el('div', 'msg assistant md');
        if (window.ChatView) window.ChatView.renderMarkdown(m, e.text || '');
        else m.textContent = e.text || '';
        box.appendChild(m);
      } else if (e.t === 'tool') {
        const i = e.input || {};
        box.appendChild(el('div', 'p-tool', `🔧 ${e.name}: ${String(i.command || i.file_path || i.pattern || i.url || i.prompt || i.description || '').slice(0, 160)}`));
      } else if (e.t === 'error') {
        box.appendChild(el('div', 'msg error', e.message));
      } else if (e.t === 'notice') {
        box.appendChild(el('div', 'notice', e.text));
      }
    }
    return box;
  }

  async function renderHistory() {
    const ok = guard();
    const body = frame(TITLES.history);
    const s = ctx.session;
    body.appendChild(note('“Yeni sohbet” artık eski konuşmayı silmez; buraya kaydeder. Bir sohbeti açıp okuyabilir, “Devam et” ile yeniden aktif sohbet yapabilirsin (önbellek soğuksa ilk mesajda maliyet uyarısı çıkar).'));
    const tools = el('div', 'p-row');
    const search = input('search', '', 'Sohbetlerde ara…');
    const exportCur = el('a', 'btn small', 'Şu anki sohbeti indir (.md)');
    exportCur.href = `/api/chats/${enc(s)}/current/export`;
    tools.append(search, exportCur);
    body.appendChild(tools);
    const listBox = el('div', 'p-list');
    body.appendChild(listBox);
    const list = await api(`/api/chats/${enc(s)}`);
    if (!ok()) return;
    const draw = () => {
      const q = search.value.trim().toLocaleLowerCase('tr');
      listBox.replaceChildren();
      const shown = list.filter((c) => !q || c.title.toLocaleLowerCase('tr').includes(q));
      if (!shown.length) listBox.appendChild(note(list.length ? 'Eşleşen sohbet yok.' : 'Henüz kayıtlı eski sohbet yok.'));
      for (const c of shown) {
        const row = btn('', 'p-item', () => openArchive(c));
        const tokens = c.usage ? c.usage.input + c.usage.cacheRead + c.usage.cacheWrite + c.usage.output : 0;
        row.append(el('span', 'p-item-title', c.title), el('span', 'p-item-meta', `${fmtDate(c.endedAt)} · ${c.messages} mesaj${tokens ? ` · ${fmtTokens(tokens)} token` : ''}`));
        listBox.appendChild(row);
      }
    };
    search.addEventListener('input', draw);
    draw();
  }

  async function openArchive(c) {
    const ok = guard();
    ctx.onBack = () => {
      ctx.onBack = null;
      renderHistory();
    };
    const body = frame(c.title);
    const data = await api(`/api/chats/${enc(ctx.session)}/${enc(c.id)}`);
    if (!ok()) return;
    const actions = el('div', 'p-row');
    if (data.meta.canResume) {
      actions.appendChild(
        btn('Devam et', 'btn primary small', async () => {
          if (!window.confirm('Bu sohbet aktif sohbet olsun mu? Şu anki sohbet geçmişe kaydedilir.')) return;
          try {
            await api(`/api/chats/${enc(ctx.session)}/${enc(c.id)}/restore`, { method: 'POST' });
            close();
          } catch (err) {
            window.alert(err.message);
          }
        })
      );
    }
    const dl = el('a', 'btn small', 'İndir (.md)');
    dl.href = `/api/chats/${enc(ctx.session)}/${enc(c.id)}/export`;
    actions.append(
      dl,
      btn('Sil', 'btn ghost small danger', async () => {
        if (!window.confirm('Bu sohbet kalıcı olarak silinsin mi?')) return;
        await api(`/api/chats/${enc(ctx.session)}/${enc(c.id)}`, { method: 'DELETE' });
        ctx.onBack();
      })
    );
    body.append(note(`${fmtDate(data.meta.createdAt)} – ${fmtDate(data.meta.endedAt)}`), actions, transcript(data.events));
  }

  // ---- files ----

  let filesPath = '';

  async function renderFiles(path) {
    if (typeof path === 'string') filesPath = path;
    const ok = guard();
    const s = ctx.session;
    const upload = el('input');
    upload.type = 'file';
    upload.multiple = true;
    upload.hidden = true;
    const actions = el('div', 'p-head-actions');
    actions.append(
      btn('⬆', 'icon-btn always', () => upload.click()),
      btn('＋📁', 'icon-btn always', async () => {
        const name = window.prompt('Yeni klasör adı:');
        if (!name) return;
        try {
          await api(`/api/fs/${enc(s)}/mkdir`, { method: 'POST', json: { path: join(filesPath, name) } });
          renderFiles();
        } catch (err) {
          window.alert(err.message);
        }
      })
    );
    const body = frame(TITLES.files, actions);
    body.appendChild(upload);
    upload.addEventListener('change', async () => {
      const files = [...upload.files];
      const status = note(`${files.length} dosya yükleniyor…`);
      body.prepend(status);
      for (const f of files) {
        try {
          const res = await fetch(`/api/fs/${enc(s)}/upload?path=${enc(filesPath)}`, { method: 'POST', headers: { 'X-File-Name': enc(f.name), 'Content-Type': 'application/octet-stream' }, body: f });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
        } catch (err) {
          window.alert(`${f.name}: ${err.message}`);
        }
      }
      renderFiles();
    });
    const crumbs = el('div', 'p-crumbs');
    const parts = filesPath ? filesPath.split('/') : [];
    crumbs.appendChild(btn(s, 'p-crumb', () => renderFiles('')));
    parts.forEach((p, i) => {
      crumbs.append(el('span', 'p-crumb-sep', '/'), btn(p, 'p-crumb', () => renderFiles(parts.slice(0, i + 1).join('/'))));
    });
    body.appendChild(crumbs);
    const data = await api(`/api/fs/${enc(s)}/list?path=${enc(filesPath)}`);
    if (!ok()) return;
    const listBox = el('div', 'p-list');
    if (filesPath) listBox.appendChild(fileRow({ name: '..', type: 'dir' }, () => renderFiles(parts.slice(0, -1).join('/'))));
    for (const e of data.entries) {
      const rel = join(filesPath, e.name);
      listBox.appendChild(fileRow(e, () => (e.type === 'dir' ? renderFiles(rel) : openFile(rel)), rel));
    }
    if (!data.entries.length) listBox.appendChild(note('Klasör boş.'));
    const zip = el('a', 'btn small', 'Bu klasörü zip indir');
    zip.href = `/api/fs/${enc(s)}/zip?path=${enc(filesPath)}`;
    body.append(listBox, el('div', 'p-row', null));
    body.lastChild.appendChild(zip);
    if (data.truncated) body.appendChild(note('Klasörde çok dosya var; ilk 3000 gösteriliyor.'));
  }

  function join(a, b) {
    return a ? `${a}/${b}` : b;
  }

  function fileRow(e, onOpen, rel) {
    const row = el('div', 'p-file');
    const main = btn('', 'p-file-main', onOpen);
    main.append(el('span', 'p-file-icon', e.type === 'dir' ? '📁' : '📄'), el('span', 'p-file-name', e.name));
    if (e.type === 'file') main.appendChild(el('span', 'p-file-meta', fmtBytes(e.size)));
    row.appendChild(main);
    if (rel) {
      const more = btn('⋯', 'icon-btn always p-file-more', async () => {
        const action = window.prompt(`${e.name}\n1 = yeniden adlandır / taşı\n2 = sil\n3 = yolu Claude'a yaz${e.type === 'file' ? '\n4 = indir' : ''}`, '');
        const s = ctx.session;
        try {
          if (action === '1') {
            const to = window.prompt('Yeni yol (oturum klasörüne göre):', rel);
            if (to && to !== rel) await api(`/api/fs/${enc(s)}/rename`, { method: 'POST', json: { from: rel, to } });
          } else if (action === '2') {
            if (window.confirm(`${rel} silinsin mi?${e.type === 'dir' ? ' (İçindekilerle birlikte!)' : ''}`)) await api(`/api/fs/${enc(s)}?path=${enc(rel)}`, { method: 'DELETE' });
          } else if (action === '3') {
            close();
            window.ChatView.askClaude(rel);
            return;
          } else if (action === '4' && e.type === 'file') {
            window.location.href = `/api/fs/${enc(s)}/raw?path=${enc(rel)}&download=1`;
            return;
          } else return;
          renderFiles();
        } catch (err) {
          window.alert(err.message);
        }
      });
      more.setAttribute('aria-label', `${e.name} işlemleri`);
      row.appendChild(more);
    }
    return row;
  }

  async function openFile(rel) {
    const ok = guard();
    const s = ctx.session;
    ctx.onBack = () => {
      ctx.onBack = null;
      renderFiles();
    };
    const body = frame(rel.split('/').pop());
    const info = await api(`/api/fs/${enc(s)}/view?path=${enc(rel)}`);
    if (!ok()) return;
    const raw = `/api/fs/${enc(s)}/raw?path=${enc(rel)}`;
    const actions = el('div', 'p-row');
    const dl = el('a', 'btn small', 'İndir');
    dl.href = `${raw}&download=1`;
    actions.appendChild(dl);
    body.append(note(`${rel} · ${fmtBytes(info.size)} · ${fmtDate(info.mtime)}`), actions);
    if (info.kind === 'image') {
      const img = el('img', 'p-image');
      img.src = raw;
      img.alt = rel;
      body.appendChild(img);
    } else if (info.kind === 'audio') {
      const a = el('audio');
      a.controls = true;
      a.src = raw;
      body.appendChild(a);
    } else if (info.kind === 'text') {
      const area = el('textarea', 'p-editor');
      area.value = info.text;
      area.spellcheck = false;
      area.readOnly = !info.editable;
      let mtime = info.mtime;
      if (info.editable) {
        const saveBtn = btn('Kaydet', 'btn primary small', async () => {
          try {
            const res = await api(`/api/fs/${enc(s)}/save`, { method: 'PUT', json: { path: rel, text: area.value, mtime } });
            mtime = res.mtime;
            saveBtn.textContent = 'Kaydedildi ✓';
            setTimeout(() => (saveBtn.textContent = 'Kaydet'), 1500);
          } catch (err) {
            window.alert(err.message);
          }
        });
        actions.prepend(saveBtn);
      }
      body.appendChild(area);
    } else {
      body.appendChild(note('Bu dosya önizlenemiyor; indirerek açabilirsin.'));
    }
  }

  // ---- git ----

  let gitRepo = null;

  async function renderGit() {
    const ok = guard();
    const s = ctx.session;
    const refresh = btn('↻', 'icon-btn always', () => renderGit());
    const body = frame(TITLES.git, refresh);
    const repos = await api(`/api/git/${enc(s)}/repos`);
    if (!ok()) return;
    if (!repos.length) {
      body.appendChild(note('Bu oturum klasöründe git deposu yok. Claude\'a “şu repoyu klonla” diyebilirsin; GitHub ve Hugging Face girişleri token\'ı adrese yazmadan çalışır.'));
      return;
    }
    if (!repos.includes(gitRepo)) gitRepo = repos[0];
    if (repos.length > 1) body.appendChild(field('Depo', select(repos.map((r) => [r, r === '.' ? `${s} (kök)` : r]), gitRepo, (v) => {
      gitRepo = v;
      renderGit();
    })));
    const st = await api(`/api/git/${enc(s)}/status?repo=${enc(gitRepo)}`);
    if (!ok()) return;
    body.appendChild(note(`Dal: ${st.branch || '?'}${st.ahead ? ` · ${st.ahead} gönderilmemiş commit` : ''}${st.behind ? ` · ${st.behind} commit geride` : ''}${st.remote ? ` · ${st.remote}` : ''}`));
    if (!st.identity.name || !st.identity.email) {
      const name = input('text', '', 'Ad Soyad');
      const email = input('email', '', 'e-posta');
      body.appendChild(
        section(
          'Commit kimliği eksik',
          name,
          email,
          btn('Kaydet', 'btn primary small', async () => {
            try {
              await api('/api/git-identity', { method: 'POST', json: { name: name.value, email: email.value } });
              renderGit();
            } catch (err) {
              window.alert(err.message);
            }
          })
        )
      );
    }
    const files = el('div', 'p-list');
    if (!st.files.length) files.appendChild(note('Değişiklik yok.'));
    for (const f of st.files) {
      const row = btn('', 'p-item', () => openDiff(f.path));
      row.append(el('span', `p-item-title git-${f.code === '?' ? 'new' : f.code}`, f.path), el('span', 'p-item-meta', f.label));
      files.appendChild(row);
    }
    body.appendChild(section(`Değişiklikler (${st.files.length}${st.more ? '+' : ''})`, files));
    const msg = el('textarea', 'p-input p-commit');
    msg.placeholder = 'Commit mesajı';
    const out = el('pre', 'p-output');
    out.hidden = true;
    const run = async (fn) => {
      out.hidden = false;
      out.textContent = 'Çalışıyor…';
      try {
        const res = await fn();
        out.textContent = res.output || 'Tamam.';
        setTimeout(renderGit, 1200);
      } catch (err) {
        out.textContent = err.message;
      }
    };
    const row = el('div', 'p-row');
    row.append(
      btn('Hepsini commit et', 'btn primary small', () => run(() => api(`/api/git/${enc(s)}/commit`, { method: 'POST', json: { repo: gitRepo, message: msg.value } }))),
      btn('Push', 'btn small', () => run(() => api(`/api/git/${enc(s)}/sync`, { method: 'POST', json: { repo: gitRepo, action: 'push' } }))),
      btn('Pull', 'btn small', () => run(() => api(`/api/git/${enc(s)}/sync`, { method: 'POST', json: { repo: gitRepo, action: 'pull' } }))),
      btn('Claude yazsın', 'btn ghost small', () => {
        close();
        window.ChatView.askClaude(`${gitRepo === '.' ? '' : `${gitRepo} deposundaki `}değişiklikleri incele, anlamlı bir commit mesajıyla commit et (push etme).`);
      })
    );
    if (st.files.length || st.ahead || st.behind) body.appendChild(section('Gönder', msg, row, out));
    const log = el('div', 'p-list');
    for (const c of st.log) log.appendChild(el('div', 'p-log', `${c.hash} · ${c.when} · ${c.subject}`));
    if (st.log.length) body.appendChild(section('Son commit\'ler', log));
  }

  async function openDiff(file) {
    const ok = guard();
    ctx.onBack = () => {
      ctx.onBack = null;
      renderGit();
    };
    const body = frame(file);
    const d = await api(`/api/git/${enc(ctx.session)}/diff?repo=${enc(gitRepo)}&file=${enc(file)}`);
    if (!ok()) return;
    const pre = el('pre', 'code diff p-diff');
    for (const line of d.diff.split('\n')) {
      const cls = line.startsWith('+') && !line.startsWith('+++') ? 'add' : line.startsWith('-') && !line.startsWith('---') ? 'del' : line.startsWith('@@') ? 'hunk' : '';
      pre.appendChild(el('span', cls, `${line}\n`));
    }
    body.appendChild(pre);
  }

  // ---- project memory ----

  async function renderMemory() {
    const ok = guard();
    const s = ctx.session;
    const body = frame(TITLES.memory);
    const m = await api(`/api/memory/${enc(s)}`);
    if (!ok()) return;
    body.appendChild(
      note(
        'Yeni bir sohbet projeyi baştan okumak yerine bunlarla başlar: MEMORY (Claude\'un proje hakkında öğrendikleri), HANDOFF (nerede kalındı) ve otomatik proje haritası (dosyalar, fonksiyonlar, satır numaraları). Claude bunları kendisi günceller; istersen buradan düzeltebilirsin.'
      )
    );
    const stats = m.stats ? `${m.stats.files} dosya · ${m.stats.lines.toLocaleString('tr-TR')} satır` : 'henüz yok';
    const mapRow = el('div', 'p-row');
    mapRow.append(
      el('span', 'p-hint', `Harita: ${stats}`),
      btn('Haritayı yenile', 'btn small', async (e) => {
        e.target.disabled = true;
        e.target.textContent = 'Taranıyor…';
        await api(`/api/memory/${enc(s)}/map`, { method: 'POST' }).catch((err) => window.alert(err.message));
        renderMemory();
      })
    );
    body.appendChild(section('Proje haritası (.agentweb/MAP.md)', mapRow));
    for (const [key, title, hint] of [
      ['memory', 'MEMORY.md', 'Kalıcı bilgi: amaç, mimari, nerede ne var, nasıl çalıştırılır, kararlar.'],
      ['handoff', 'HANDOFF.md', 'Son durum: yapılanlar, sıradaki adımlar, açık sorular.'],
    ]) {
      const area = el('textarea', 'p-editor small');
      area.value = m[key] || '';
      area.placeholder = '(boş)';
      const saveBtn = btn('Kaydet', 'btn small', async () => {
        try {
          await api(`/api/memory/${enc(s)}/${key}`, { method: 'PUT', json: { text: area.value } });
          saveBtn.textContent = 'Kaydedildi ✓';
          setTimeout(() => (saveBtn.textContent = 'Kaydet'), 1500);
        } catch (err) {
          window.alert(err.message);
        }
      });
      body.appendChild(section(title, el('div', 'p-hint', hint), area, saveBtn));
    }
    body.appendChild(
      section(
        'Kurulum betiği (.agentweb/setup.sh)',
        note('Projenin sanal ortamı ya da araçları yeniden başlatmada kayboluyorsa, onları yeniden kuran komutları bu dosyaya yaz (ya da Claude\'dan iste). Agent Web, Space her açıldığında oturum ilk açılırken arka planda bir kez çalıştırır.'),
        btn('Claude hazırlasın', 'btn ghost small', () => {
          close();
          window.ChatView.askClaude('Bu projenin çalışması için gereken ortamı (sanal ortam, bağımlılıklar, araçlar) Space yeniden başladıktan sonra otomatik geri kuran, tekrar çalıştırılabilir (idempotent) bir .agentweb/setup.sh yaz. Ortamları mümkünse $AGENTWEB_LOCAL altına kur (bucket symlink saklamaz). Sonra bir kez çalıştırıp dene.');
        })
      )
    );
  }

  // ---- skills ----

  async function renderSkills() {
    const ok = guard();
    const s = ctx.session;
    const body = frame(TITLES.skills);
    const url = input('url', '', 'https://github.com/sahip/repo veya …/tree/main/skills/isim');
    const scope = select([['user', 'Tüm oturumlar (~/.claude/skills)'], ['project', 'Sadece bu oturum']], 'user');
    if (!s) scope.disabled = true;
    const replace = toggle('Varsa güncelle (üzerine yaz)', false, () => {});
    const out = note('', 'hidden');
    out.hidden = true;
    const installBtn = btn('Kur', 'btn primary small', async () => {
      installBtn.disabled = true;
      out.hidden = false;
      out.textContent = 'İndiriliyor…';
      try {
        const res = await api(`/api/skills/install?session=${enc(s || '')}`, { method: 'POST', json: { url: url.value, scope: scope.value, replace: replace.querySelector('input').checked, session: s } });
        out.textContent = [
          res.installed.length ? `Kuruldu: ${res.installed.map((i) => i.name).join(', ')}` : '',
          res.skipped.length ? `Atlandı: ${res.skipped.map((i) => `${i.id} (${i.reason})`).join(', ')}` : '',
          'Yeni skill\'ler bir sonraki mesajda (ya da Claude yeniden başlayınca) kullanılabilir.',
        ]
          .filter(Boolean)
          .join(' · ');
        setTimeout(renderSkills, 2500);
      } catch (err) {
        out.textContent = err.message;
      }
      installBtn.disabled = false;
    });
    body.appendChild(section("GitHub'dan kur", url, scope, replace, installBtn, out));
    body.appendChild(note("Sohbette Claude'a “şu skill'i kur” dersen o da ~/.claude/skills altına kurar; skill'ler düz dosya olduğu için yeniden başlatmada kaybolmaz (betiklerinin çalıştırma izni her açılışta geri verilir)."));
    const data = await api(`/api/skills?session=${enc(s || '')}`);
    if (!ok()) return;
    const listOf = (items, sc) => {
      const box = el('div', 'p-list');
      if (!items.length) box.appendChild(note('Yok.'));
      for (const k of items) {
        const row = el('div', 'p-skill');
        const text = el('div', 'p-skill-text');
        text.append(el('div', 'p-item-title', k.name), el('div', 'p-hint', k.description));
        const acts = el('div', 'p-skill-acts');
        acts.append(
          btn('Kullan', 'btn small', () => {
            close();
            window.ChatView.askClaude(`/${k.name} `);
          }),
          btn('Göster', 'btn ghost small', async () => {
            try {
              const c = await api(`/api/skills/${sc}/${enc(k.id)}?session=${enc(s || '')}`);
              ctx.onBack = () => {
                ctx.onBack = null;
                renderSkills();
              };
              const b = frame(k.name);
              b.append(note(`Dosyalar: ${c.files.join(', ')}`), el('pre', 'p-output', c.text));
            } catch (err) {
              window.alert(err.message);
            }
          }),
          btn('Kaldır', 'btn ghost small danger', async () => {
            if (!window.confirm(`${k.name} kaldırılsın mı?`)) return;
            await api(`/api/skills/${sc}/${enc(k.id)}?session=${enc(s || '')}`, { method: 'DELETE' }).catch((err) => window.alert(err.message));
            renderSkills();
          })
        );
        row.append(text, acts);
        box.appendChild(row);
      }
      return box;
    };
    body.appendChild(section('Kurduğun skill\'ler (tüm oturumlar)', listOf(data.user, 'user')));
    if (s) body.appendChild(section('Bu oturumun skill\'leri', listOf(data.project, 'project')));
    const others = (data.commands || []).filter((c) => !c.builtin && !data.user.some((u) => u.name === c.name) && !data.project.some((u) => u.name === c.name));
    if (others.length) {
      const box = el('div', 'p-list');
      for (const c of others) {
        const row = btn('', 'p-item', () => {
          close();
          window.ChatView.askClaude(`/${c.name} `);
        });
        row.append(el('span', 'p-item-title', `/${c.name}`), el('span', 'p-item-meta', c.description || ''));
        box.appendChild(row);
      }
      body.appendChild(section("Claude'un gördüğü diğer skill ve komutlar (eklentiler, claude.ai)", box));
    }
  }

  // ---- gemini ----

  async function renderGemini() {
    const ok = guard();
    const body = frame(TITLES.gemini);
    const [sys, prefs] = await Promise.all([api('/api/system'), api('/api/prefs')]);
    if (!ok()) return;
    const g = sys.gemini || {};
    body.appendChild(
      note(
        'Delegate web research, large-file summaries, and second opinions to Google Gemini CLI so Claude stays focused on planning, editing, and verification.'
      )
    );
    body.appendChild(
      section(
        'Status',
        note(`Gemini CLI: ${g.installed ? 'installed' : 'not installed'} · Auth: ${g.signedIn ? 'API key configured' : 'not configured'}`),
        toggle('Allow Claude to delegate tasks to Gemini', prefs.gemini, async (v) => {
          await api('/api/prefs', { method: 'POST', json: { gemini: v } });
          renderGemini();
        }, 'Applies to new conversations. When off, ask_gemini is hidden from MCP tools.'),
        g.signedIn
          ? note('Ready. Claude can call ask_gemini and you can also select Gemini or Claude + Gemini from the model menu.')
          : section(
              'Setup',
              note('Set GEMINI_API_KEY in your environment (or .env / Hugging Face Space Secrets) and restart the container to enable Gemini CLI.')
            )
      )
    );
  }

  // ---- usage ----

  async function renderUsage() {
    const ok = guard();
    const body = frame(TITLES.usage);
    const u = await api('/api/usage');
    if (!ok()) return;
    body.appendChild(note('Token sayıları her yanıtın sonundaki kayıtlardan toplanır. “Önbelleğe yazılan” en pahalı kısımdır: soğumuş büyük bir konuşmaya devam etmek ya da projeyi baştan okumak bunu büyütür.'));
    const days = Object.entries(u.days).sort((a, b) => a[0].localeCompare(b[0])).slice(-14);
    const max = Math.max(1, ...days.map(([, d]) => d.input + d.cacheRead + d.cacheWrite + d.output));
    const chart = el('div', 'p-chart');
    for (const [day, d] of days) {
      const total = d.input + d.cacheRead + d.cacheWrite + d.output;
      const col = el('div', 'p-chart-col');
      const barBox = el('div', 'p-chart-bar');
      const write = el('div', 'p-chart-write');
      write.style.height = `${(d.cacheWrite / max) * 100}%`;
      const rest = el('div', 'p-chart-read');
      rest.style.height = `${((total - d.cacheWrite) / max) * 100}%`;
      barBox.append(rest, write);
      col.title = `${day}: toplam ${fmtTokens(total)} · önbelleğe yazılan ${fmtTokens(d.cacheWrite)} · ${d.turns} yanıt`;
      col.append(barBox, el('span', 'p-chart-label', day.slice(8)));
      chart.appendChild(col);
    }
    body.appendChild(section('Son 14 gün', chart, el('div', 'p-hint', 'Koyu kısım: önbelleğe yazılan token (pahalı). Açık kısım: önbellekten okunan + yeni + çıkış.')));
    const table = el('div', 'p-list');
    for (const [name, t] of Object.entries(u.sessions).sort((a, b) => b[1].cacheWrite - a[1].cacheWrite)) {
      const row = el('div', 'p-item static');
      row.append(
        el('span', 'p-item-title', name),
        el('span', 'p-item-meta', `${t.turns} yanıt · yazılan ${fmtTokens(t.cacheWrite)} · okunan ${fmtTokens(t.cacheRead)} · çıkış ${fmtTokens(t.output)}${t.cacheMisses ? ` · ${t.cacheMisses} büyük yeniden yazım` : ''}`)
      );
      table.appendChild(row);
    }
    body.appendChild(section('Oturumlara göre (tüm zamanlar)', table));
  }

  // ---- settings ----

  // Downsizes a picture in the browser (longest side 1920 px, JPEG) so a phone photo uploads fast.
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Görsel işlenemedi.'))), 'image/jpeg', 0.86);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Bu dosya bir görsel olarak açılamadı.'));
      };
      img.src = url;
    });
  }

  function backgroundSection(prefs, setPref) {
    const bg = prefs.background || { ver: 0, dim: 55, blur: 0 };
    const box = section('Sohbet arka planı');
    const preview = el('div', 'bg-preview');
    if (bg.ver) preview.style.backgroundImage = `url("/api/background/image?v=${bg.ver}")`;
    else preview.textContent = 'Görsel seçilmedi';
    const file = el('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    const status = el('div', 'p-hint');
    const pick = btn(bg.ver ? 'Görseli değiştir' : 'Görsel seç', 'btn small', () => file.click());
    const remove = btn('Kaldır', 'btn ghost small danger', async () => {
      await api('/api/background', { method: 'DELETE' }).catch((err) => window.alert(err.message));
      renderSettings();
    });
    remove.hidden = !bg.ver;
    file.addEventListener('change', async () => {
      const chosen = file.files && file.files[0];
      file.value = '';
      if (!chosen) return;
      status.textContent = 'Yükleniyor…';
      try {
        const blob = chosen.type === 'image/gif' && chosen.size < 6 * 1024 * 1024 ? chosen : await shrinkImage(chosen);
        const res = await fetch('/api/background', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
        if (!res.ok) throw new Error(((await res.json().catch(() => null)) || {}).error || `HTTP ${res.status}`);
        renderSettings();
      } catch (err) {
        status.textContent = err.message;
      }
    });
    const range = (labelText, min, max, value, unit, key) => {
      const input = el('input', 'p-range');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.value = String(value);
      const out = el('span', 'p-hint', `${value}${unit}`);
      input.addEventListener('input', () => {
        out.textContent = `${input.value}${unit}`;
      });
      input.addEventListener('change', () => setPref({ background: { [key]: Number(input.value) } }));
      const wrap = field(labelText, input);
      wrap.appendChild(out);
      return wrap;
    };
    box.append(preview, el('div', 'p-row-actions', ''), file, status);
    box.querySelector('.p-row-actions').append(pick, remove);
    if (bg.ver) {
      box.append(range('Karartma', 0, 90, bg.dim, '%', 'dim'), range('Bulanıklık', 0, 24, bg.blur, ' px', 'blur'));
    }
    box.appendChild(el('div', 'p-hint', 'Görsel tüm sohbetlerde arka plan olur; yazılar okunsun diye karartma ayarlanabilir. Büyük fotoğraflar otomatik küçültülür.'));
    return box;
  }

  async function renderSettings() {
    const ok = guard();
    const body = frame(TITLES.settings);
    const [prefs, sys] = await Promise.all([api('/api/prefs'), api('/api/system')]);
    if (!ok()) return;
    const setPref = (patch) => api('/api/prefs', { method: 'POST', json: patch }).catch((err) => window.alert(err.message));
    const theme = window.AgentTheme.get();
    const i18n = window.AgentI18n;
    const uiLangs = (i18n ? i18n.LANGUAGES : [{ code: 'en', native: 'English' }]).map((l) => [l.code, `${l.native} (${l.code.toUpperCase()})`]);
    const replyLangs = [['auto', t('reply_lang_auto')], ...uiLangs];
    body.appendChild(
      section(
        t('appearance'),
        field(t('interface_language'), select(uiLangs, i18n ? i18n.getLang() : 'en', (v) => {
          if (i18n) i18n.setLang(v);
          renderSettings();
        })),
        field(t('theme'), select([['dark', t('theme_dark')], ['light', t('theme_light')], ['system', t('theme_system')]], theme.theme, (v) => window.AgentTheme.set({ theme: v }))),
        field(t('font_size'), select([['', t('size_normal')], ['small', t('size_small')], ['large', t('size_large')], ['xlarge', t('size_xlarge')]], theme.size, (v) => window.AgentTheme.set({ size: v })))
      )
    );
    body.appendChild(backgroundSection(prefs, setPref));
    body.appendChild(
      section(
        t('agent_settings'),
        field(t('reply_language'), select(replyLangs, prefs.language || 'auto', (v) => setPref({ language: v }))),
        el('div', 'p-hint', t('reply_lang_hint')),
        toggle(t('read_guard'), prefs.readGuard, (v) => setPref({ readGuard: v }), t('read_guard_hint'))
      )
    );
    const pushBox = section(t('notifications'));
    body.appendChild(pushBox);
    renderPush(pushBox);
    body.appendChild(
      section(
        t('security'),
        btn(t('logout_all'), 'btn ghost small danger', async () => {
          if (!window.confirm(t('logout_all_confirm'))) return;
          await api('/api/logout-all', { method: 'POST' }).catch(() => {});
          window.location.href = '/login.html';
        }),
        el('div', 'p-hint', t('security_hint'))
      )
    );
    const r = sys.restore;
    const rows = [
      [t('persistent_disk'), sys.persistent ? t('disk_mounted') : t('disk_ephemeral')],
      ['Agent SDK', sys.sdkVersion || '?'],
      ['Node', sys.node],
      [t('uptime'), `${Math.round(sys.uptime / 60)}m`],
      [t('running_sessions'), sys.running.join(', ') || t('none')],
      [t('startup_restore'), r ? `${r.mcp.length} MCP, ${r.tools.length} tools${r.errors.length ? `, ${r.errors.length} errors` : ''}` : '—'],
    ];
    const info = el('div', 'sheet-info');
    for (const [k, v] of rows) {
      const row = el('div', 'info-row');
      row.append(el('span', 'info-key', k), el('span', 'info-val', v));
      info.appendChild(row);
    }
    body.appendChild(section(t('system'), info));
  }

  function urlB64ToBytes(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }

  async function renderPush(box) {
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported) {
      box.appendChild(note('Bu tarayıcı bildirimleri desteklemiyor. (iPhone\'da önce “Ana ekrana ekle” ile uygulama olarak kurmak gerekir.)'));
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    let active = false;
    if (sub) active = (await api('/api/push/status', { method: 'POST', json: { endpoint: sub.endpoint } }).catch(() => ({}))).subscribed;
    box.appendChild(
      toggle('Claude bitirince / izin isteyince bildir', active, async (on) => {
        try {
          if (on) {
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') throw new Error('Bildirim izni verilmedi.');
            const { key } = await api('/api/push/key');
            const s = sub || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(key) }));
            await api('/api/push/subscribe', { method: 'POST', json: { subscription: s.toJSON() } });
          } else if (sub) {
            await api('/api/push/unsubscribe', { method: 'POST', json: { endpoint: sub.endpoint } });
            await sub.unsubscribe();
          }
        } catch (err) {
          window.alert(err.message);
        }
        renderSettings();
      }, 'Sayfa açık ve görünürken bildirim gelmez.')
    );
    if (active) box.appendChild(btn('Deneme bildirimi gönder', 'btn small', () => api('/api/push/test', { method: 'POST' }).catch((err) => window.alert(err.message))));
  }

  // ---- file tree (the project map as a live tree) ----

  async function renderTree() {
    const ok = guard();
    const s = ctx.session;
    const body = frame(TITLES.tree);
    const state = { data: null, open: new Set(['']), selected: null, query: '' };
    const statsEl = el('div', 'p-hint');
    const search = input('search', '', 'Dosya, fonksiyon ya da not ara…');
    const refresh = btn('Haritayı yenile', 'btn small', async () => {
      refresh.disabled = true;
      refresh.textContent = 'Taranıyor…';
      await api(`/api/memory/${enc(s)}/map`, { method: 'POST' }).catch((err) => window.alert(err.message));
      refresh.disabled = false;
      refresh.textContent = 'Haritayı yenile';
      await load(true);
    });
    const top = el('div', 'p-row');
    top.append(statsEl, refresh);
    const view = el('div', 'ft');
    state.mode = localStorage.getItem('agentweb-tree-mode') === 'graph' ? 'graph' : 'list';
    const tabs = el('div', 'ft-tabs');
    const tabBtns = {};
    for (const [mode, label] of [['list', 'Liste'], ['graph', 'Takımyıldız']]) {
      tabBtns[mode] = btn(label, 'ft-tab', () => {
        state.mode = mode;
        state.selected = null;
        localStorage.setItem('agentweb-tree-mode', mode);
        draw();
      });
      tabs.appendChild(tabBtns[mode]);
    }
    // The constellation keeps its canvas and star positions across redraws.
    const graphBox = el('div');
    let graph = null;
    let graphAt = 0;
    body.append(
      note('Claude her turdan sonra bu ağacı kendisi günceller. Yapay zekâ dosyaları tekrar okumak yerine buradaki bilgiye bakar: hangi dosya neyi kullanıyor, kim onu kullanıyor, içindeki fonksiyonlar, son değişiklikler. Bu panel token harcamaz.'),
      top,
      tabs,
      search,
      view
    );
    let timer = null;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.query = search.value.trim().toLowerCase();
        draw();
      }, 200);
    });

    const byPath = () => new Map(state.data.files.map((f) => [f.path, f]));
    const ago = (ms) => {
      const m = Math.round((Date.now() - ms) / 60000);
      if (m < 1) return 'az önce';
      if (m < 60) return `${m} dk önce`;
      if (m < 1440) return `${Math.round(m / 60)} sa önce`;
      return fmtDate(ms);
    };
    const recent = (f) => f.mtime && Date.now() - f.mtime < 30 * 60000;

    function fileRow(f, label) {
      const row = el('button', `ft-file${recent(f) ? ' recent' : ''}`);
      row.type = 'button';
      row.appendChild(el('span', 'ft-name', label || f.path.split('/').pop()));
      const meta = el('span', 'ft-meta');
      if (f.note) meta.appendChild(el('span', 'ft-badge note', '📝'));
      if (f.uses.length) meta.appendChild(el('span', 'ft-badge out', `→${f.uses.length}`));
      if (f.usedBy.length) meta.appendChild(el('span', 'ft-badge in', `←${f.usedBy.length}`));
      meta.appendChild(el('span', 'ft-lines', f.lines !== null ? `${f.lines}` : fmtBytes(f.size)));
      row.appendChild(meta);
      if (f.note) row.title = f.note;
      row.addEventListener('click', () => {
        state.selected = f.path;
        draw();
        panelEl.scrollTop = 0;
      });
      return row;
    }

    // Folder -> { dirs: Map, files: [] }
    function buildTree(files) {
      const root = { dirs: new Map(), files: [], count: 0 };
      for (const f of files) {
        const parts = f.path.split('/');
        let node = root;
        node.count++;
        for (const part of parts.slice(0, -1)) {
          if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [], count: 0 });
          node = node.dirs.get(part);
          node.count++;
        }
        node.files.push(f);
      }
      return root;
    }

    function drawDir(node, prefix, box) {
      for (const name of [...node.dirs.keys()].sort((a, b) => a.localeCompare(b))) {
        const child = node.dirs.get(name);
        const key = prefix ? `${prefix}/${name}` : name;
        const open = state.open.has(key);
        const head = el('button', 'ft-dir');
        head.type = 'button';
        head.append(el('span', `ft-caret${open ? ' open' : ''}`, '›'), el('span', 'ft-name', `${name}/`), el('span', 'ft-lines', String(child.count)));
        const kids = el('div', 'ft-kids');
        head.addEventListener('click', () => {
          if (state.open.has(key)) state.open.delete(key);
          else state.open.add(key);
          draw();
        });
        box.append(head, kids);
        if (open) drawDir(child, key, kids);
      }
      for (const f of node.files.sort((a, b) => a.path.localeCompare(b.path))) box.appendChild(fileRow(f));
    }

    function linkList(title, paths, files) {
      if (!paths.length) return null;
      const box = el('div', 'ft-links');
      for (const p of paths) {
        const f = files.get(p);
        if (f) box.appendChild(fileRow(f, p));
        else box.appendChild(el('div', 'p-hint', p));
      }
      return section(`${title} (${paths.length})`, box);
    }

    function drawDetail(f) {
      const files = byPath();
      const back = btn(state.mode === 'graph' ? '‹ Takımyıldıza dön' : '‹ Ağaca dön', 'btn ghost small', () => {
        state.selected = null;
        draw();
      });
      const head = el('div', 'ft-detail-head');
      head.append(el('div', 'ft-path', f.path), el('div', 'p-hint', `${f.lines !== null ? `${f.lines} satır · ` : ''}${fmtBytes(f.size)}${f.mtime ? ` · değişti: ${ago(f.mtime)}` : ''}`));
      const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
      const openBtn = btn('Dosyalarda aç', 'btn ghost small', () => {
        current = 'files';
        renderFiles(dir).catch(() => {});
      });
      view.append(back, head, openBtn);
      if (f.note) view.appendChild(section('Not', el('div', 'p-note', f.note)));
      if (f.changes.length) {
        const list = el('div', 'ft-changes');
        for (const c of f.changes) list.appendChild(el('div', 'ft-change', `${fmtDate(c.at)} — ${c.s}`));
        view.appendChild(section('Son değişiklikler', list));
      }
      const u = linkList('Kullandıkları →', f.uses, files);
      const ub = linkList('Onu kullananlar ←', f.usedBy, files);
      if (u) view.appendChild(u);
      if (ub) view.appendChild(ub);
      if (!f.uses.length && !f.usedBy.length) view.appendChild(el('div', 'p-hint', 'Bu dosyanın projedeki başka dosyalarla bulunmuş bir bağlantısı yok.'));
      if (f.symbols.length) {
        const list = el('div', 'ft-symbols');
        for (const [line, name] of f.symbols) {
          const r = el('div', 'ft-symbol');
          r.append(el('span', 'ft-line', String(line)), el('span', null, name));
          list.appendChild(r);
        }
        view.appendChild(section(`Fonksiyonlar / sınıflar (${f.symbols.length})`, list));
      }
    }

    function draw() {
      if (!ok() || !state.data) return;
      view.textContent = '';
      const files = state.data.files;
      const totalLines = files.reduce((n, f) => n + (f.lines || 0), 0);
      statsEl.textContent = files.length ? `${files.length} dosya · ${totalLines.toLocaleString('tr-TR')} satır · güncellendi: ${ago(state.data.at)}` : 'Harita henüz yok.';
      if (!files.length) {
        view.appendChild(note('Bu projenin haritası henüz çıkarılmadı. "Haritayı yenile"ye bas ya da Claude ile bir tur konuş.'));
        return;
      }
      for (const m of Object.keys(tabBtns)) tabBtns[m].classList.toggle('active', m === state.mode && !state.selected);
      search.hidden = state.mode === 'graph' && !state.selected;
      if (state.selected) {
        const f = files.find((x) => x.path === state.selected);
        if (f) return drawDetail(f);
        state.selected = null;
      }
      if (state.mode === 'graph' && window.Constellation) {
        view.appendChild(graphBox);
        if (!graph) {
          graph = window.Constellation.create(graphBox, {
            onOpen: (p) => {
              state.selected = p;
              draw();
              panelEl.scrollTop = 0;
            },
          });
        }
        if (graphAt !== state.data.at) {
          graphAt = state.data.at;
          graph.update(files);
        }
        graph.resume();
        return;
      }
      if (state.query) {
        const q = state.query;
        const hits = files.filter((f) => f.path.toLowerCase().includes(q) || f.note.toLowerCase().includes(q) || f.symbols.some((x) => String(x[1]).toLowerCase().includes(q)));
        view.appendChild(el('div', 'p-hint', `${hits.length} sonuç`));
        for (const f of hits.slice(0, 200)) view.appendChild(fileRow(f, f.path));
        return;
      }
      const recentFiles = files.filter(recent).sort((a, b) => b.mtime - a.mtime).slice(0, 8);
      if (recentFiles.length) {
        const box = el('div', 'ft-links');
        for (const f of recentFiles) box.appendChild(fileRow(f, f.path));
        view.appendChild(section('Son 30 dakikada değişenler', box));
      }
      const tree = el('div', 'ft-tree');
      drawDir(buildTree(files), '', tree);
      view.appendChild(tree);
    }

    async function load(force) {
      const at = !force && state.data ? state.data.at : 0;
      const d = await api(`/api/tree/${enc(s)}${at ? `?at=${at}` : ''}`);
      if (!ok()) return false;
      if (d.same) return true;
      state.data = d;
      draw();
      return true;
    }

    await load(true);
    // Self-updating: the map is rebuilt after every turn; poll while open.
    const poll = async () => {
      if (!ok()) return;
      if (!document.hidden) await load(false).catch(() => {});
      if (!ok()) return;
      if (state.data) statsEl.textContent = statsEl.textContent.replace(/güncellendi: .*$/, `güncellendi: ${ago(state.data.at)}`);
      setTimeout(poll, 5000);
    };
    setTimeout(poll, 5000);
  }

  const RENDER = {
    history: renderHistory,
    files: () => renderFiles(),
    git: renderGit,
    memory: renderMemory,
    tree: renderTree,
    skills: renderSkills,
    gemini: renderGemini,
    usage: renderUsage,
    settings: renderSettings,
  };

  window.AgentPanels = { open, close };
})();
