// Applied before the page paints: theme (dark / light / system) and text size.
(function () {
  let theme = 'dark';
  let size = '';
  try {
    theme = window.localStorage.getItem('agentweb.theme') || 'dark';
    size = window.localStorage.getItem('agentweb.fontSize') || '';
  } catch {
    // gizli sekme
  }
  const root = document.documentElement;
  const apply = () => {
    const light = theme === 'light' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches);
    root.dataset.theme = light ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', light ? '#ffffff' : '#0d1117');
  };
  apply();
  if (size) root.dataset.fontSize = size;
  if (theme === 'system' && window.matchMedia) window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', apply);
  window.AgentTheme = {
    get: () => ({ theme, size }),
    set(next) {
      if (next.theme) theme = next.theme;
      if (next.size !== undefined) size = next.size;
      try {
        window.localStorage.setItem('agentweb.theme', theme);
        if (size) window.localStorage.setItem('agentweb.fontSize', size);
        else window.localStorage.removeItem('agentweb.fontSize');
      } catch {
        // tercih hatirlanmaz
      }
      apply();
      if (size) root.dataset.fontSize = size;
      else delete root.dataset.fontSize;
    },
  };
})();
