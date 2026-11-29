import { clipGenre, normalizeName } from './selection.mjs?v=8';

const genreNames = {
  pop: 'Поп',
  rock: 'Рок',
  metal: 'Метал',
  indie: 'Инди',
  'hip-hop': 'Хип-хоп',
  electronic: 'Электроника',
  folk: 'Фолк',
  jazz: 'Джаз',
  blues: 'Блюз',
  classical: 'Классика',
  chanson: 'Шансон',
  country: 'Кантри',
  reggae: 'Регги',
  rnb: 'Ритм-н-блюз',
  latin: 'Латиноамериканская музыка',
};

const get = (id) => document.getElementById(id);

function waveUrl(slug) {
  return new URL('./' + slug, location.href).href;
}

export function sharedWaveKey() {
  const slug = location.pathname.match(/\/([a-f0-9]{32})$/)?.[1];
  if (slug) return slug;

  const legacy = new URLSearchParams(location.search).get('wave');
  if (legacy && /^[a-f0-9]{32}$/.test(legacy)) {
    history.replaceState(history.state, '', waveUrl(legacy));
  }
  return legacy;
}

export function searchClips(catalog, query) {
  const terms = normalizeName(query).split(' ').filter(Boolean);
  if (!terms.length) return [];
  return catalog.filter((clip) => {
    let text = searchText.get(clip);
    if (text === undefined) {
      text = normalizeName(
        [
          clip.artist,
          clip.title,
          ...(clip.aliases ?? []),
          ...clip.tags,
          ...clip.tags.map((tag) => genreNames[tag] ?? ''),
        ].join(' '),
      );
      searchText.set(clip, text);
    }
    return terms.every((term) => text.includes(term));
  });
}

const searchText = new WeakMap();

export function setupLibrary(account, selectClip, getStation) {
  const query = get('search-query');
  const search = get('header-search');
  const searchButton = get('search-button');
  const searchPanel = get('search-panel');
  const searchResults = get('search-results');
  const profile = get('profile-dialog');
  const link = get('wave-link');
  const wave = sharedWaveKey();
  let genres = null;
  let waveError = '';
  let subscriptionError = '';
  let previousProfile;
  let previousSearch;
  let backdropPressed = false;

  function clipButton(text, play) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'text-button clip-play';
    button.textContent = text;
    button.addEventListener('click', play);
    return button;
  }

  function closeSearch(returnFocus) {
    search.hidden = true;
    searchButton.setAttribute('aria-expanded', 'false');
    if (returnFocus) searchButton.focus();
  }

  function searchResult(clip) {
    const row = document.createElement('li');
    const button = clipButton(clip.artist + ' — ' + clip.title, () => {
      closeSearch(true);
      selectClip(clip);
    });
    const genre = genreNames[clipGenre(clip)];
    if (genre) {
      const label = document.createElement('small');
      label.textContent = genre;
      button.append(label);
    }
    row.append(button);
    return row;
  }

  function renderSearch() {
    const { catalog, catalogFailed } = getStation();
    const normalized = normalizeName(query.value);
    const state = [catalog, catalogFailed, normalized];
    if (previousSearch?.every((value, i) => value === state[i])) return;
    previousSearch = state;
    searchPanel.hidden = !normalized;
    const matches = searchClips(catalog, normalized);
    const limit = 60;
    get('search-status').textContent = !normalized
      ? ''
      : catalogFailed
        ? 'Каталог не загрузился. Закройте поиск и повторите загрузку в плеере.'
        : !catalog.length
          ? 'Загружаем каталог…'
          : matches.length
            ? (matches.length > limit ? 'Первые ' + limit + ' из ' : 'Найдено: ') + matches.length
            : 'Клипы по этому запросу не найдены.';
    searchResults.replaceChildren(...matches.slice(0, limit).map(searchResult));
  }

  function ratedClipRow(id, clip, playable) {
    const row = document.createElement('li');
    row.className = 'rated-clip';
    row.dataset.clipId = id;
    const title = clip ? clip.artist + ' — ' + clip.title : id;
    if (clip && playable.has(id)) {
      row.append(
        clipButton(title, () => {
          profile.close();
          selectClip(clip);
        }),
      );
    } else {
      const unavailable = document.createElement('span');
      const key = document.createElement('small');
      unavailable.textContent = clip ? title : 'Клип недоступен';
      key.textContent = clip ? 'Архив' : id;
      unavailable.append(key);
      row.append(unavailable);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'text-button remove-rating';
    remove.title = 'Снять оценку';
    remove.setAttribute('aria-label', 'Снять оценку: ' + title);
    const icon = document.createElement('span');
    icon.className = 'remove-rating-icon';
    icon.setAttribute('aria-hidden', 'true');
    remove.append(icon);
    remove.setAttribute('aria-disabled', String(account.busy));
    remove.addEventListener('click', () => {
      if (!account.busy) void account.rate(id, 0);
    });
    row.append(remove);
    return row;
  }

  function renderRatings(list, ids, byId, playable) {
    const active = document.activeElement;
    const focusedRow = list.contains(active) ? active.closest('li') : null;
    const previousIndex = focusedRow ? Array.from(list.children).indexOf(focusedRow) : -1;
    const rows = ids.map((id) => ratedClipRow(id, byId.get(id), playable));
    list.replaceChildren(...rows);
    if (!focusedRow) return;

    const same = rows.find((row) => row.dataset.clipId === focusedRow.dataset.clipId);
    const selector = active.matches('.remove-rating') ? '.remove-rating' : '.clip-play';
    const next = rows[Math.min(previousIndex, rows.length - 1)];
    const target =
      same?.querySelector(selector) ??
      next?.querySelector('.remove-rating') ??
      list.closest('details').querySelector('summary');
    target.focus();
  }

  function renderProfile() {
    const { catalog, archive } = getStation();
    if (!account.wave || !profile.open) return;
    const status = String(account.busy);
    for (const button of profile.querySelectorAll('.remove-rating')) {
      button.setAttribute('aria-disabled', status);
    }
    const state = [account.wave, account.ratings, account.subscriptions, catalog, archive];
    if (previousProfile?.every((value, i) => value === state[i])) return;
    previousProfile = state;
    link.value = waveUrl(account.wave);
    const playable = new Set(catalog.map((clip) => clip.id));
    const byId = new Map([...archive, ...catalog].map((clip) => [clip.id, clip]));
    const ratings = Object.entries(account.ratings);
    for (const [kind, value] of [
      ['liked', 1],
      ['disliked', -1],
    ]) {
      const ids = catalog.filter(({ id }) => account.ratings[id] === value).map(({ id }) => id);
      for (const [id, rating] of ratings) {
        if (rating === value && !playable.has(id)) ids.push(id);
      }
      get(kind + '-count').textContent = String(ids.length);
      get(kind + '-empty').textContent = ids.length ? '' : 'Здесь появятся ваши оценки.';
      renderRatings(get(kind + '-clips'), ids, byId, playable);
    }
    get('subscriptions-count').textContent = String(account.subscriptions.length);
    get('subscriptions-empty').textContent = account.subscriptions.length
      ? ''
      : 'Подпишитесь на волну по ссылке, чтобы открыть её здесь.';
    get('subscriptions').replaceChildren(
      ...account.subscriptions.map((slug) => {
        const row = document.createElement('li');
        const anchor = document.createElement('a');
        anchor.href = waveUrl(slug);
        anchor.textContent = 'Волна · ' + slug.slice(-8);
        row.append(anchor);
        return row;
      }),
    );
  }

  function renderShared() {
    if (wave === null) return;
    const shared = get('shared-wave');
    const follow = get('follow-wave');
    shared.hidden = false;
    searchButton.disabled = genres === null;
    const title = get('shared-title');
    title.textContent = genres ? 'Волна · ' + wave.slice(-8) : 'Общая волна';
    get('shared-description').textContent =
      subscriptionError ||
      waveError ||
      (genres
        ? genres.length
          ? genres
              .map((genre) => genreNames[genre])
              .filter(Boolean)
              .join(' · ')
          : 'Пока без избранных жанров'
        : 'Открываем волну…');
    follow.hidden = !genres || account.wave === wave;
    follow.disabled = account.busy;
    follow.textContent = account.subscriptions.includes(wave) ? 'Отписаться' : 'Подписаться';
  }

  async function loadShared() {
    if (wave === null) return;
    renderShared();
    try {
      const response = await fetch('./api.php?' + new URLSearchParams({ wave }), {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        waveError = response.status === 404 ? 'Волна не найдена.' : 'Не удалось открыть волну.';
      } else {
        const data = await response.json();
        genres = data.genres;
      }
    } catch {
      waveError = 'Не удалось открыть волну.';
    }
    renderShared();
  }

  searchButton.addEventListener('click', () => {
    search.hidden = false;
    searchButton.setAttribute('aria-expanded', 'true');
    query.focus();
    query.select();
    renderSearch();
  });
  get('search-close').addEventListener('click', () => closeSearch(true));
  query.addEventListener('input', renderSearch);
  search.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch(true);
    } else if (event.target === query && event.key === 'ArrowDown' && !searchPanel.hidden) {
      const first = searchResults.querySelector('button');
      if (first) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  const header = search.closest('header');
  document.addEventListener('click', (event) => {
    if (!search.hidden && !header.contains(event.target)) closeSearch(false);
  });
  get('account-button').addEventListener('click', renderProfile);
  function onBackdrop(event) {
    if (event.target !== profile) return false;
    const { left, right, top, bottom } = profile.getBoundingClientRect();
    return (
      event.clientX < left ||
      event.clientX >= right ||
      event.clientY < top ||
      event.clientY >= bottom
    );
  }

  profile.addEventListener('pointerdown', (event) => {
    backdropPressed = onBackdrop(event);
  });
  profile.addEventListener('click', (event) => {
    if (backdropPressed && onBackdrop(event)) profile.close();
    backdropPressed = false;
  });
  get('copy-wave').addEventListener('click', async () => {
    const feedback = get('profile-status');
    try {
      await navigator.clipboard.writeText(link.value);
      feedback.textContent = 'Ссылка скопирована.';
    } catch {
      link.select();
      feedback.textContent = 'Ссылка выделена. Скопируйте её из поля.';
    }
  });
  get('follow-wave').addEventListener('click', async () => {
    if (!account.wave) {
      account.openLogin();
      return;
    }
    subscriptionError = '';
    try {
      await account.follow(wave, !account.subscriptions.includes(wave));
    } catch (error) {
      subscriptionError = error.status
        ? error.message
        : 'Не удалось сохранить подписку. Попробуйте снова.';
      renderShared();
    }
  });

  return {
    ready: loadShared(),
    get genres() {
      return genres ?? [];
    },
    get canPlay() {
      return wave === null || genres !== null;
    },
    render() {
      renderShared();
      renderProfile();
      if (!search.hidden) renderSearch();
    },
  };
}
