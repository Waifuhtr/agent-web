(function () {
  const t = (k, v) => (window.AgentI18n ? window.AgentI18n.t(k, v) : k);
  const form = document.getElementById('loginForm');
  const errorEl = document.getElementById('error');
  const button = document.getElementById('loginBtn');
  let lockTimer = null;

  document.title = t('login_title');

  function lockFor(seconds) {
    clearInterval(lockTimer);
    let left = seconds;
    const tick = () => {
      if (left <= 0) {
        clearInterval(lockTimer);
        button.disabled = false;
        errorEl.textContent = '';
        return;
      }
      button.disabled = true;
      errorEl.textContent = t('too_many_attempts', { sec: left });
      left -= 1;
    };
    tick();
    lockTimer = setInterval(tick, 1000);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    errorEl.textContent = '';
    const password = document.getElementById('password').value;
    button.disabled = true;
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        const next = new URLSearchParams(window.location.search).get('s');
        window.location.href = next ? `/?s=${encodeURIComponent(next)}` : '/';
        return;
      }
      if (res.status === 429) {
        const body = await res.json().catch(() => ({}));
        lockFor(Number(body.retryAfter) || Number(res.headers.get('Retry-After')) || 30);
        return;
      }
      errorEl.textContent = t('wrong_password');
    } catch (err) {
      errorEl.textContent = t('conn_error', { msg: err.message });
    }
    button.disabled = false;
  });
})();
