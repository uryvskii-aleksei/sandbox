const ratingsKey = 'wave:ratings';
const bookmarksKey = 'wave:watch-later';
const playbackKey = 'wave:playback';

function readGuestSignals(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return Object.fromEntries(
      Object.entries(saved ?? {}).filter(
        ([id, value]) => /^[a-z0-9-]{1,64}$/.test(id) && (value === 1 || value === -1),
      ),
    );
  } catch {
    return {};
  }
}

function saveGuestSignals(key, values) {
  try {
    localStorage.setItem(key, JSON.stringify(values));
  } catch {
    // Предпочтения доступны до закрытия страницы.
  }
}

export function setupAccount(onChange, onRatingError, onReset) {
  const get = (id) => document.getElementById(id);
  const button = get('account-button');
  const dialog = get('account-dialog');
  const profile = get('profile-dialog');
  const profileStatus = get('profile-status');
  const reset = get('reset-reactions');
  const resetDialog = get('reset-dialog');
  const logout = get('logout');
  const form = get('account-form');
  const login = form.elements.login;
  const password = form.elements.password;
  const submit = get('account-submit');
  const modeButton = get('account-mode');
  const errorMessage = get('form-message');

  let guestBookmarks = readGuestSignals(bookmarksKey);
  let accountBookmarks = {};
  let guestRatings = readGuestSignals(ratingsKey);
  let guestPlayback = readGuestSignals(playbackKey);
  let username = null;
  let accountRatings = {};
  let accountPlayback = {};
  let wave = null;
  let subscriptions = [];
  let writes = Promise.resolve();
  let csrf = '';
  let register = false;
  let busy = false;
  let resetting = false;

  function render() {
    button.classList.toggle('avatar', Boolean(username));
    button.textContent = username ? Array.from(username)[0].toLocaleUpperCase() : 'Войти';
    button.setAttribute('aria-label', username ? 'Личный кабинет' : 'Войти');
    button.setAttribute('aria-controls', username ? profile.id : dialog.id);
    button.disabled = busy;
    reset.setAttribute('aria-disabled', String(busy));
    login.disabled =
      password.disabled =
      submit.disabled =
      modeButton.disabled =
      logout.disabled =
        busy;
    onChange();
  }

  async function request(body) {
    const response = await fetch('./api.php', {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify({ ...body, csrf }) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    if (!response.ok) {
      const failure = new Error(data.error);
      failure.status = response.status;
      throw failure;
    }
    return data;
  }

  function apply(data) {
    if (csrf !== data.csrf || username !== data.username) accountPlayback = data.playback ?? {};
    username = data.username;
    accountRatings = data.ratings;
    accountBookmarks = data.bookmarks ?? {};
    wave = data.wave ?? null;
    subscriptions = data.subscriptions ?? [];
    csrf = data.csrf;
  }

  function setMode(create) {
    register = create;
    get('account-title').textContent = register ? 'Начнём с аккаунта' : 'С возвращением';
    get('login-label').textContent = register ? 'Email' : 'Email или имя пользователя';
    submit.textContent = register ? 'Создать аккаунт' : 'Войти';
    modeButton.textContent = register ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт';
    login.type = register ? 'email' : 'text';
    password.autocomplete = register ? 'new-password' : 'current-password';
    errorMessage.textContent = '';
  }

  function openLogin() {
    form.reset();
    setMode(false);
    dialog.showModal();
  }

  function enqueueWrite(save, onError) {
    const token = csrf;
    writes = writes.then(async () => {
      if (csrf !== token) return;
      try {
        await save();
      } catch (error) {
        if (csrf !== token) return;
        if (!error.status || error.status >= 500) {
          try {
            await save();
            return;
          } catch {}
        }
        onError?.();
      }
    });
    return writes;
  }

  function recordPlayback(id, value) {
    if (resetting) return;
    if (!username) {
      guestPlayback = { ...guestPlayback, [id]: value };
      saveGuestSignals(playbackKey, guestPlayback);
      return;
    }
    if (accountPlayback[id] === value) return;
    accountPlayback[id] = value;
    void enqueueWrite(() => request({ action: 'playback', id, value }));
  }

  function likeReplay(id) {
    if (resetting) return;
    if ((username ? accountRatings : guestRatings)[id]) return;
    if (!username) {
      guestRatings = { ...guestRatings, [id]: 1 };
      saveGuestSignals(ratingsKey, guestRatings);
      render();
      return;
    }
    void enqueueWrite(
      async () => {
        if (accountRatings[id]) return;
        const data = await request({ action: 'like-replay', id });
        accountRatings = { ...accountRatings, [id]: data.ratings[id] };
        render();
      },
      () => {
        onRatingError('Не удалось сохранить повторный просмотр.');
      },
    );
  }

  button.addEventListener('click', () => {
    if (!username) {
      openLogin();
      return;
    }
    profileStatus.textContent = '';
    profile.showModal();
  });

  reset.addEventListener('click', () => {
    if (!username || busy) return;
    resetDialog.returnValue = '';
    resetDialog.showModal();
  });

  resetDialog.addEventListener('close', async () => {
    if (profile.open) reset.focus();
    if (resetDialog.returnValue !== 'reset' || !username || busy) return;
    resetting = busy = true;
    profileStatus.textContent = 'Сбрасываем историю реакций…';
    render();
    try {
      await writes;
      const data = await request({ action: 'reset-reactions' });
      apply(data);
      accountPlayback = data.playback;
      onReset();
      profileStatus.textContent = 'История реакций очищена.';
    } catch (error) {
      profileStatus.textContent =
        error.status === 401 || error.status === 403
          ? 'Сессия обновилась. Перезагрузите страницу и попробуйте снова.'
          : 'Не удалось сбросить историю реакций. Попробуйте снова.';
    } finally {
      resetting = busy = false;
      render();
    }
  });

  logout.addEventListener('click', async () => {
    busy = true;
    render();
    try {
      await writes;
      apply(await request({ action: 'logout' }));
      profile.close();
    } catch (error) {
      profileStatus.textContent = error.status
        ? error.message
        : 'Не удалось выйти. Попробуйте снова.';
    } finally {
      busy = false;
      render();
      if (!profile.open) button.focus();
    }
  });

  modeButton.addEventListener('click', () => {
    setMode(!register);
    login.focus();
  });
  dialog.addEventListener('close', () => {
    password.value = '';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const credentials = { login: login.value, password: password.value };
    busy = true;
    errorMessage.textContent = '';
    render();
    try {
      if (!csrf) apply(await request());
      const ratings = guestRatings;
      const playback = guestPlayback;
      apply(
        await request({
          action: register ? 'register' : 'login',
          ...credentials,
          ratings,
          bookmarks: guestBookmarks,
          playback,
        }),
      );
      // Учитываем просмотр, который продолжался во время запроса авторизации.
      for (const [id, value] of Object.entries(guestPlayback)) {
        if (playback[id] !== value) recordPlayback(id, value);
      }
      for (const id of Object.keys(guestRatings)) {
        if (!ratings[id]) likeReplay(id);
      }
      guestRatings = {};
      guestPlayback = {};
      guestBookmarks = {};
      try {
        localStorage.removeItem(ratingsKey);
        localStorage.removeItem(playbackKey);
        localStorage.removeItem(bookmarksKey);
      } catch {
        // Сервер уже сохранил предпочтения.
      }
      dialog.close();
    } catch (error) {
      errorMessage.textContent = error.status
        ? error.message
        : 'Аккаунт временно недоступен. Попробуйте снова.';
      if (error.status === 403) csrf = '';
    } finally {
      busy = false;
      render();
      if (!dialog.open) button.focus();
      else if (document.activeElement === document.body) login.focus();
    }
  });

  busy = true;
  const ready = request()
    .then(apply)
    .catch(() => {})
    .finally(() => {
      busy = false;
      render();
    });

  return {
    ready,
    openLogin,
    likeReplay,
    recordPlayback,
    get ratings() {
      return username ? accountRatings : guestRatings;
    },
    get playback() {
      return username ? accountPlayback : guestPlayback;
    },
    get wave() {
      return wave;
    },
    get subscriptions() {
      return subscriptions;
    },
    get busy() {
      return busy;
    },
    get bookmarks() {
      return username ? accountBookmarks : guestBookmarks;
    },
    async bookmark(id, saved) {
      if (busy) return;
      if (!username) {
        guestBookmarks = { ...guestBookmarks };
        if (saved) guestBookmarks[id] = 1;
        else delete guestBookmarks[id];
        saveGuestSignals(bookmarksKey, guestBookmarks);
        render();
        return;
      }
      busy = true;
      render();
      try {
        await writes;
        apply(await request({ action: 'bookmark', id, saved }));
      } finally {
        busy = false;
        render();
      }
    },
    async follow(slug, following) {
      if (!username || busy) return;
      busy = true;
      render();
      try {
        await writes;
        apply(await request({ action: 'subscription', wave: slug, following }));
      } catch (error) {
        if (error.status === 401 || error.status === 403) {
          apply({ username: null, ratings: {}, csrf: '' });
        }
        throw error;
      } finally {
        busy = false;
        render();
      }
    },
    async rate(id, value) {
      if (busy) return;
      const previous = this.ratings[id];
      if ((previous ?? 0) === value) return;
      const ratings = { ...this.ratings };
      if (value) ratings[id] = value;
      else delete ratings[id];
      if (!username) {
        guestRatings = ratings;
        saveGuestSignals(ratingsKey, guestRatings);
        render();
        return;
      }

      const inProfile = profile.open;
      if (inProfile) {
        profileStatus.textContent = 'Снимаем оценку…';
      } else {
        accountRatings = ratings;
      }
      busy = true;
      render();
      try {
        await writes;
        apply(await request({ action: 'rate', id, value }));
        if (inProfile) profileStatus.textContent = '';
      } catch (error) {
        if (error.status === 401 || error.status === 403) {
          apply({ username: null, ratings: {}, csrf: '' });
          profile.close();
          onRatingError('Войдите снова, чтобы сохранить оценку в аккаунте.');
        } else {
          if (!inProfile) {
            accountRatings = { ...accountRatings };
            if (previous) accountRatings[id] = previous;
            else delete accountRatings[id];
          }
          const feedback = 'Не удалось сохранить оценку. Попробуйте снова.';
          if (inProfile && profile.open) profileStatus.textContent = feedback;
          else onRatingError(feedback);
        }
      } finally {
        busy = false;
        render();
      }
    },
  };
}
