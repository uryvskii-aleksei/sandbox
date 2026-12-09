import { captureGame, restoreGame } from './save-game.mjs';

const byId = (id) => document.getElementById(id);
const encoder = new TextEncoder();
const saveInterval = 3000;
const guestKey = 'quarantine.guest-save';

export async function api(
  path,
  { method = 'GET', body, keepalive = false, timeout = 10_000 } = {},
) {
  let response;
  try {
    response = await fetch(`./api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body,
      keepalive,
      signal: keepalive ? undefined : AbortSignal.timeout(timeout),
    });
  } catch {
    throw new Error('Сервер аккаунтов недоступен. Попробуйте ещё раз.');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('Сервер аккаунтов вернул неожиданный ответ. Попробуйте ещё раз.');
  }
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

export function installAccounts({ getGame, loadGame, pause, formatTime }) {
  const gate = byId('auth');
  const form = byId('auth-form');
  const login = byId('auth-login');
  const password = byId('auth-password');
  const authStatus = byId('auth-status');
  const submit = byId('auth-submit');
  const guestButton = byId('auth-guest');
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

  let initializing = true;
  let guestDraft = null;
  let storedGuest = null;
  let guestError = '';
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

  function paintAccountButtons() {
    const label = account ? 'Аккаунт' : 'Вход и регистрация';
    openProfile.textContent = overlayProfile.textContent = label;
    openProfile.hidden = false;
    byId('coop-button').hidden = !account;
    openProfile.classList.toggle('save-warning', Boolean(!account && guestError));
    if (!account && guestError) openProfile.title = guestError;
    else openProfile.removeAttribute('title');
  }

  function saveGuest() {
    if (changed === committed) return true;
    const game = getGame();
    const previousBest = guestDraft?.bestSurvival ?? null;
    const record = game.phase === 'lost' ? Math.max(previousBest ?? 0, game.elapsed) : previousBest;
    guestDraft = { save: captureGame(game), bestSurvival: record };
    committed = changed;
    try {
      if (localStorage.getItem(guestKey) !== storedGuest) {
        guestError =
          'В другой вкладке изменилось гостевое сохранение. Зарегистрируйтесь, чтобы сохранить эту смену.';
      } else {
        const snapshot = JSON.stringify(guestDraft);
        localStorage.setItem(guestKey, snapshot);
        storedGuest = snapshot;
        guestError = '';
      }
    } catch {
      guestError = 'Браузер не сохранил гостевую смену. Зарегистрируйтесь, чтобы сохранить её.';
    }
    paintAccountButtons();
    return true;
  }

  function enterGuest() {
    account = null;
    writer = null;
    conflict = false;
    changed = committed = 0;
    if (gate.open) gate.close();
    if (profile.open) profile.close();
    let saved = null;
    guestError = '';
    try {
      const entry = localStorage.getItem(guestKey);
      if (entry !== storedGuest) {
        storedGuest = entry;
        guestDraft = null;
        guestDraft = JSON.parse(entry);
      }
    } catch {
      guestError = 'Не удалось загрузить гостевую смену из браузера.';
    }
    if (guestDraft) {
      try {
        saved = restoreGame(guestDraft.save);
        const best = guestDraft.bestSurvival;
        guestDraft.bestSurvival = Number.isFinite(best) && best >= 0 ? best : null;
      } catch {
        guestDraft = null;
        guestError = 'Сохранение гостевой смены повреждено.';
      }
    }
    paintAccountButtons();
    loadGame(saved);
  }

  function releaseGuestSave() {
    try {
      if (localStorage.getItem(guestKey) === storedGuest) localStorage.removeItem(guestKey);
    } catch {
      // Смена уже сохранена в аккаунте.
    }
    guestDraft = storedGuest = null;
  }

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
    byId('auth-intro').textContent = registering
      ? 'Гостевая смена и рекорд перенесутся в новый аккаунт.'
      : 'Войдите, чтобы продолжить сохранённую в аккаунте смену. Гостевая смена останется в этом браузере.';
    authStatus.textContent = guestError;
    for (const button of authModes)
      button.setAttribute('aria-pressed', String(button.dataset.authMode === mode));
    if (focus) login.focus();
  }

  function openGate(next = 'register', message = '') {
    if (initializing || gate.open) return;
    pause();
    saveGuest();
    switchMode(next, false);
    if (message) authStatus.textContent = message;
    gate.showModal();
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
    paintAccountButtons();
    paintProfile();
    loadGame(saved);
  }

  function showProfile() {
    if (!account) return openGate();
    if (profile.open) return;
    pause();
    paintProfile();
    profile.showModal();
    (conflict ? reload : close).focus();
  }

  function saveError(error) {
    if (error.status === 401) {
      enterGuest();
      openGate('login', 'Сессия истекла. Войдите снова.');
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
    if (!account) return !initializing && saveGuest();
    if (conflict) return false;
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
    if (!account) {
      if (!initializing) saveGuest();
      return;
    }
    if (conflict || changed === committed || changed === buffered) return;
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

  gate.addEventListener('cancel', (event) => {
    if (submit.disabled) event.preventDefault();
  });
  guestButton.addEventListener('click', () => gate.close());
  gate.addEventListener('close', () => {
    password.value = '';
  });
  profile.addEventListener('cancel', (event) => {
    if (busy || conflict) event.preventDefault();
  });
  for (const button of authModes)
    button.addEventListener('click', () => switchMode(button.dataset.authMode));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = guestButton.disabled = true;
    for (const button of authModes) button.disabled = true;
    authStatus.textContent = 'Проверяем данные…';
    try {
      const registering = mode === 'register';
      const guest = registering && guestDraft;
      const body = JSON.stringify({
        login: login.value,
        password: password.value,
        ...(guest && { guest }),
      });
      const data = await api(mode, { method: 'POST', body });
      if (guest && !data.save)
        throw new Error(
          'Аккаунт создан, но сервер не перенёс смену. Смена доступна в гостевом режиме.',
        );
      applySession(data);
      if (guest) releaseGuestSave();
    } catch (error) {
      authStatus.textContent = error.message;
      password.focus();
    } finally {
      submit.disabled = guestButton.disabled = false;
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
      else {
        enterGuest();
        openGate('login', 'Сессия истекла. Войдите снова.');
      }
    }),
  );
  logout.addEventListener('click', () =>
    withProfileBusy(async () => {
      if (!conflict && !(await saveNow())) return;
      await api('logout', { method: 'POST', body: JSON.stringify({ owner: account.id }) });
      enterGuest();
    }),
  );

  api('session', { timeout: 2000 })
    .then((data) => (data.account ? applySession(data) : enterGuest()))
    .catch(() => enterGuest())
    .finally(() => {
      initializing = false;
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
      return !initializing && !gate.open && !profile.open && !conflict;
    },
    changed: () => changed++,
    save: () => saveNow(),
  };
}
