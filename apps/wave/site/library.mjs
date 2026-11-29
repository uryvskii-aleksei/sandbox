import { clipGenre, normalizeName, pickClip } from './selection.mjs?v=7';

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
};

const get = (id) => document.getElementById(id);

function waveUrl(slug) {
  const url = new URL('./', location.href);
  url.searchParams.set('wave', slug);
  return url.href;
}

export function sharedWaveKey() {
  return new URLSearchParams(location.search).get('wave');
}

export function setupLibrary(account, selectClip, getStation) {
  const query = get('search-query');
  const search = get('search-dialog');
  const related = get('related-dialog');
  const profile = get('profile-dialog');
  const link = get('wave-link');
  const wave = sharedWaveKey();
  let genres = null;
  let waveError = '';
  let subscriptionError = '';
  let previousProfile;
  let previousSearch;

  function showClips(list, clips, dialog, kind) {
    list.replaceChildren(
      ...clips.map((clip) => {
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'text-button';
        button.textContent = clip.artist + ' — ' + clip.title;
        const genre = genreNames[clipGenre(clip)];
        if (genre && kind !== 'profile') {
          const label = document.createElement('small');
          label.textContent = genre;
          button.append(label);
        }
        button.addEventListener('click', () => {
          dialog.close();
          selectClip(clip, kind);
        });
        row.append(button);
        return row;
      }),
    );
  }

  function renderSearch() {
    const { catalog, catalogFailed } = getStation();
    const normalized = normalizeName(query.value);
    const state = [catalog, catalogFailed, normalized];
    if (previousSearch?.every((value, i) => value === state[i])) return;
    previousSearch = state;
    const terms = normalized.split(' ').filter(Boolean);
    const matches = terms.length
      ? catalog.filter((clip) => {
          const text = normalizeName(
            [
              clip.artist,
              clip.title,
              ...clip.tags,
              ...clip.tags.map((tag) => genreNames[tag] ?? ''),
            ].join(' '),
          );
          return terms.every((term) => text.includes(term));
        })
      : [];
    const limit = 60;
    get('search-status').textContent = catalogFailed
      ? 'Каталог не загрузился. Закройте поиск и повторите загрузку в плеере.'
      : !catalog.length
        ? 'Загружаем каталог…'
        : !terms.length
          ? 'Введите запрос, чтобы найти клип.'
          : matches.length
            ? (matches.length > limit ? 'Первые ' + limit + ' из ' : 'Найдено: ') + matches.length
            : 'Клипы по этому запросу не найдены.';
    showClips(get('search-results'), matches.slice(0, limit), search, 'search');
  }

  function renderProfile() {
    const { catalog } = getStation();
    if (!account.wave || !profile.open) return;
    const state = [account.wave, account.ratings, account.subscriptions, catalog];
    if (previousProfile?.every((value, i) => value === state[i])) return;
    previousProfile = state;
    link.value = waveUrl(account.wave);
    for (const [kind, value] of [
      ['liked', 1],
      ['disliked', -1],
    ]) {
      const clips = catalog.filter((clip) => account.ratings[clip.id] === value);
      const count = Object.values(account.ratings).filter((rating) => rating === value).length;
      get(kind + '-count').textContent = String(count);
      get(kind + '-empty').textContent = !count
        ? 'Здесь появятся ваши оценки.'
        : count > clips.length
          ? 'Часть клипов сейчас недоступна в каталоге.'
          : '';
      showClips(get(kind + '-clips'), clips, profile, 'profile');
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
    get('search-button').disabled = genres === null;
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

  get('search-button').addEventListener('click', () => {
    search.showModal();
    renderSearch();
  });
  query.addEventListener('input', renderSearch);
  query.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    search.close();
  });
  get('account-button').addEventListener('click', renderProfile);
  get('related-button').addEventListener('click', () => {
    const { catalog, track, unavailable, ratings } = getStation();
    if (!track) return;
    const excluded = new Set([...unavailable, track.id]);
    const byGenre = catalog.filter((clip) => clipGenre(clip) === clipGenre(track));
    const clips = [];
    for (let i = 0; i < 6; i++) {
      const clip = pickClip(
        byGenre,
        { ...ratings, [track.id]: 1 },
        {
          unavailable: excluded,
          recent: [track.id, ...clips.map(({ id }) => id)],
        },
      );
      if (!clip) break;
      clips.push(clip);
      excluded.add(clip.id);
    }
    get('related-status').textContent = clips.length ? '' : 'Похожие клипы пока не найдены.';
    showClips(get('related-results'), clips, related, 'recommendation');
    related.showModal();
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
      if (search.open) renderSearch();
    },
  };
}
