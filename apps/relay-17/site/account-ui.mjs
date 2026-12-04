import { captureGame, restoreGame } from './save-game.mjs';

const byId = (id) => document.getElementById(id);
const encoder = new TextEncoder();
const saveInterval = 3000;

export async function api(path, { method = 'GET', body, keepalive = false } = {}) {
  let response;
  try {
    response = await fetch(`./api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body,
      keepalive,
      signal: keepalive ? undefined : AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('Локальный сервер недоступен. Проверьте, запущена ли игра.');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('Сервер аккаунтов недоступен. Откройте игру через локальный запуск.');
  }
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

export function installAccounts({ getGame, loadGame, leaveGame, pause, formatTime }) {
  const gate = byId('auth');
  const form = byId('auth-form');
  const login = byId('auth-login');
  const password = byId('auth-password');
  const authStatus = byId('auth-status');
  const submit = byId('auth-submit');
  const authModes = [...gate.querySelectorAll('[data-auth-mode]')];
  const profile = byId('account');
  const name = byId('account-login');
  const record = byId('account-record');
  const status = byId('account-status');
  const openProfile = byId('open-account');
  const overlayProfile = byId('overlay-account');
  const close = byId('close-account');
  const saveButton = byId('save-now');
  const logout = byId('account-logout');
  const reload = byId('reload-save');

  let mode = 'login';
  let account = null;
  let revision = 0;
  let writer;
  let sequence = 0;
  let changed = 0;
  let committed = 0;
  let buffered = -1;
  let savedAt = null;
  let bestSurvival = null;
  let busy = false;
  let conflict = false;
  let pending = null;
  let lastError = '';

  function paintProfile() {
    name.textContent = account?.login ?? '';
    record.textContent = bestSurvival === null ? 'Пока нет' : formatTime(bestSurvival);
    status.textContent =
      lastError ||
      (savedAt
        ? `Смена сохранена в ${new Date(savedAt).toLocaleTimeString('ru-RU')}.`
        : 'Сохранений пока нет.');
    reload.hidden = !conflict;
    reload.disabled = busy;
    close.disabled = busy || conflict;
    saveButton.disabled = busy || conflict;
    logout.disabled = busy;
    logout.textContent = conflict ? 'Выйти без сохранения' : 'Выйти';
  }

  function switchMode(next, focus = true) {
    mode = next;
    const registering = mode === 'register';
    byId('auth-title').textContent = registering ? 'Создать аккаунт' : 'Вход в аккаунт';
    submit.textContent = registering ? 'Зарегистрироваться' : 'Войти';
    password.autocomplete = registering ? 'new-password' : 'current-password';
    password.value = '';
    authStatus.textContent = '';
    for (const button of authModes)
      button.setAttribute('aria-pressed', String(button.dataset.authMode === mode));
    if (focus) login.focus();
  }

  function openGate(message = '') {
    account = null;
    writer = null;
    conflict = false;
    close.disabled = false;
    if (profile.open) profile.close();
    openProfile.hidden = true;
    byId('coop-button').hidden = true;
    leaveGame();
    switchMode('login', false);
    authStatus.textContent = message;
    if (!gate.open) gate.showModal();
    login.focus();
  }

  function applySession(data) {
    const saved = data.save ? restoreGame(data.save) : null;
    account = data.account;
    revision = data.revision;
    savedAt = data.savedAt;
    bestSurvival = data.bestSurvival ?? null;
    writer = crypto.randomUUID();
    sequence = changed = committed = 0;
    buffered = -1;
    lastError = '';
    conflict = false;
    login.value = '';
    password.value = '';
    if (gate.open) gate.close();
    if (profile.open) profile.close();
    openProfile.hidden = false;
    byId('coop-button').hidden = false;
    openProfile.classList.remove('save-warning');
    openProfile.removeAttribute('title');
    paintProfile();
    loadGame(saved);
  }

  function showProfile() {
    if (!account || profile.open) return;
    pause();
    paintProfile();
    profile.showModal();
    (conflict ? reload : close).focus();
  }

  function saveError(error) {
    if (error.status === 401) {
      openGate('Сессия истекла. Войдите снова.');
      return;
    }
    lastError = error.message;
    if (error.status === 409) {
      conflict = true;
      showProfile();
    } else {
      openProfile.classList.add('save-warning');
      openProfile.title = lastError;
    }
    paintProfile();
  }

  function serialize() {
    return JSON.stringify({
      owner: account.id,
      revision,
      writer,
      sequence: ++sequence,
      save: captureGame(getGame()),
    });
  }

  async function saveNow(force = false) {
    while (pending) await pending;
    if (!account || conflict) return false;
    if (!force && changed === committed) return true;
    const checkpoint = changed;
    const currentWriter = writer;
    const body = serialize();
    const saving = api('save', { method: 'PUT', body })
      .then((result) => {
        if (writer !== currentWriter) return false;
        revision = result.revision;
        savedAt = result.savedAt;
        bestSurvival = result.bestSurvival ?? null;
        committed = checkpoint;
        lastError = '';
        openProfile.classList.remove('save-warning');
        openProfile.removeAttribute('title');
        paintProfile();
        return true;
      })
      .catch((error) => {
        if (writer === currentWriter) saveError(error);
        return false;
      });
    pending = saving;
    try {
      return await saving;
    } finally {
      if (pending === saving) pending = null;
    }
  }

  function saveInBackground() {
    if (!account || conflict || changed === committed || changed === buffered) return;
    const body = serialize();
    if (encoder.encode(body).length > 60 * 1024) return;
    buffered = changed;
    void api('save', { method: 'PUT', body, keepalive: true }).catch(() => {});
  }

  async function withProfileBusy(action) {
    if (busy) return;
    busy = true;
    paintProfile();
    try {
      await action();
    } catch (error) {
      saveError(error);
    } finally {
      busy = false;
      paintProfile();
    }
  }

  gate.addEventListener('cancel', (event) => event.preventDefault());
  profile.addEventListener('cancel', (event) => {
    if (busy || conflict) event.preventDefault();
  });
  for (const button of authModes)
    button.addEventListener('click', () => switchMode(button.dataset.authMode));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    for (const button of authModes) button.disabled = true;
    authStatus.textContent = 'Проверяем данные…';
    try {
      const body = JSON.stringify({ login: login.value, password: password.value });
      applySession(await api(mode, { method: 'POST', body }));
    } catch (error) {
      authStatus.textContent = error.message;
      password.focus();
    } finally {
      submit.disabled = false;
      for (const button of authModes) button.disabled = false;
    }
  });

  openProfile.addEventListener('click', showProfile);
  overlayProfile.addEventListener('click', showProfile);
  close.addEventListener('click', () => profile.close());
  saveButton.addEventListener('click', () =>
    withProfileBusy(async () => {
      status.textContent = 'Сохраняем смену…';
      await saveNow(true);
    }),
  );
  reload.addEventListener('click', () =>
    withProfileBusy(async () => {
      const data = await api('session');
      if (data.account) applySession(data);
      else openGate('Сессия истекла. Войдите снова.');
    }),
  );
  logout.addEventListener('click', () =>
    withProfileBusy(async () => {
      if (!conflict && !(await saveNow())) return;
      await api('logout', { method: 'POST', body: JSON.stringify({ owner: account.id }) });
      openGate();
    }),
  );

  openGate('Проверяем вход…');
  form.hidden = true;
  api('session')
    .then((data) => {
      if (data.account) applySession(data);
      else authStatus.textContent = '';
    })
    .catch((error) => {
      authStatus.textContent = error.message;
    })
    .finally(() => {
      form.hidden = false;
      if (gate.open) login.focus();
    });

  window.setInterval(() => {
    if (!pending && !busy) void saveNow();
  }, saveInterval);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveInBackground();
  });
  window.addEventListener('pagehide', saveInBackground);
  return {
    get account() {
      return account;
    },
    get active() {
      return Boolean(account) && !gate.open && !profile.open && !conflict;
    },
    changed: () => changed++,
    save: () => saveNow(),
  };
}
