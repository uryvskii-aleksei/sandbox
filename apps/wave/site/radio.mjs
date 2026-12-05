import { setupAccount } from './account.mjs?v=10';
import { setupEmbedPlayer } from './embed-player.mjs?v=7';
import { setupLibrary, sharedWaveKey } from './library.mjs?v=7';
import { playbackSignal, watchedReplay } from './playback.mjs?v=2';
import { isRutubeClipId, pickClip } from './selection.mjs?v=10';
import { setupSoundscape, trackHue } from './soundscape.mjs?v=5';

const get = (id) => document.getElementById(id);
const toggle = get('toggle');
const previous = get('previous');
const next = get('next');
const like = get('like');
const dislike = get('dislike');
const clipPreview = get('clip-preview');
const poster = get('clip-poster');
const screen = get('video-screen');
const deck = screen.closest('.deck');
const soundscape = setupSoundscape(get('soundscape'), get('viewport-glow'));
const trackDetails = get('track-details');
const clipDetails = get('clip-details');
const source = get('video-source');
const message = get('player-message');
const recentKey = 'wave:recent-clips';
const shared = sharedWaveKey() !== null;
const historyLimit = 100;
const recentLimit = 600;
const noRecommendations =
  'В подборке больше нет клипов. Измените оценки или найдите клип в поиске.';
const noPlayable = 'Доступные клипы не загрузились. Нажмите «Воспроизвести», чтобы повторить.';

const shortcuts = new Map([
  ['ArrowLeft', previous],
  ['ArrowRight', next],
  ['KeyL', like],
  ['KeyD', dislike],
  ['KeyI', trackDetails],
]);

let catalog = [];
let catalogFailed = false;
let history = [];
let position = -1;
let recent = shared ? [] : readRecent();
let previewing = true;
let previewWave;
let seed;
let queued;
let discoveries = false;
let detailClip;
const linkedId = new URLSearchParams(location.search).get('clip');
let pendingLink = linkedId !== null;
let explicitPreview = false;
let embedState = 'idle';
let recordedPlayback = false;
let replay = false;
let selectedRecommendation = false;
let unlistedEmbed = false;
let nextAfterEmbed;
const unavailable = new Set();
const account = setupAccount(
  () => {
    if (previewing && !pendingLink && catalog.length && !account.busy && library.canPlay) {
      if (previewWave !== account.wave && !explicitPreview) {
        history = [];
        position = -1;
      }
      previewWave = account.wave;
      const clip = selectedClip();
      if (!clip || (!explicitPreview && activeRatings()[clip.id] === -1)) advance(clip?.id);
    }
    render();
  },
  (error) => {
    message.textContent = error;
  },
  () => {
    if (shared || !current()) return;
    // Просмотр, начатый до сброса, не должен снова добавить реакцию.
    recordedPlayback = true;
    replay = false;
    history = history.slice(0, position + 1);
  },
);
const selectedClip = () => history[position];
const current = () => (previewing ? null : selectedClip());
const embedded = setupEmbedPlayer(screen, {
  onState: onEmbedState,
  onProgress: checkReplay,
  onSelection: selectEmbeddedClip,
});
const activeRatings = () => (shared ? {} : account.ratings);
const library = setupLibrary(
  account,
  selectClip,
  () => ({ catalog, catalogFailed }),
  (clip) => {
    queued = clip;
    render();
  },
);

function rateableClip() {
  const clip = selectedClip();
  if (shared || unlistedEmbed || unavailable.has(clip?.id)) return null;
  if (pendingLink) return null;
  return clip ?? catalog.find((item) => account.ratings[item.id] === -1);
}

function readRecent() {
  try {
    const ids = JSON.parse(localStorage.getItem(recentKey));
    return Array.isArray(ids) ? ids.filter(isRutubeClipId).slice(-recentLimit) : [];
  } catch {
    return [];
  }
}

function rememberClip(clip) {
  if (recent.at(-1) === clip.id) return;
  recent = [...recent.filter((id) => id !== clip.id), clip.id].slice(-recentLimit);
  if (shared) return;
  try {
    localStorage.setItem(recentKey, JSON.stringify(recent));
  } catch {
    // В приватном режиме историю можно продолжать в памяти текущей страницы.
  }
}

function render() {
  const clip = selectedClip();
  const rated = rateableClip();
  const track = unlistedEmbed || unavailable.has(clip?.id) ? null : (clip ?? rated);
  const pause = embedState === 'playing';
  const label = pause ? 'Пауза' : 'Воспроизвести';
  get('toggle-icon').className = 'symbol ' + (pause ? 'pause' : 'play');
  toggle.setAttribute('aria-label', label);
  toggle.dataset.tooltip = label + ' · Пробел';
  toggle.disabled = !library.canPlay || (!history.length && !catalogFailed && !unavailable.size);
  previous.disabled =
    !unlistedEmbed && (position <= 0 || !history.slice(0, position).some(canRevisit));
  next.disabled = !library.canPlay || pendingLink || (!clip && !queued);
  get('discoveries').setAttribute('aria-pressed', String(discoveries));
  get('seed-status').hidden = !seed;
  get('queue-status').hidden = !queued;
  if (seed) get('seed-title').textContent = 'В духе ' + clipTitle(seed);
  if (queued) get('queue-title').textContent = 'Следующим будет ' + clipTitle(queued);
  if (clipDetails.open && detailClip) {
    const saved = Boolean(account.bookmarks[detailClip.id]);
    get('bookmark').disabled = account.busy;
    get('bookmark').textContent = saved ? 'Убрать из отложенных' : 'Посмотреть позже';
    get('bookmark').setAttribute('aria-pressed', String(saved));
  }
  like.hidden = dislike.hidden = shared;
  like.disabled = dislike.disabled = !rated || account.busy;
  like.setAttribute('aria-pressed', String(account.ratings[rated?.id] === 1));
  dislike.setAttribute('aria-pressed', String(account.ratings[rated?.id] === -1));
  trackDetails.hidden = !track;
  library.render();
  if (track) {
    get('track-artist').textContent = track.artist;
    get('track-title').textContent = track.title;
  }
}

function checkReplay() {
  const clip = current();
  if (!replay || !clip || unlistedEmbed || shared || unavailable.has(clip.id)) return;
  const { watched, duration } = embedded.playback;
  if (!watchedReplay(watched, duration)) return;
  replay = false;
  account.likeReplay(clip.id);
}

function recordPlayback(outcome) {
  const clip = current();
  if (shared || !clip || unlistedEmbed || recordedPlayback || unavailable.has(clip.id)) return;
  checkReplay();
  if (account.ratings[clip.id]) return;
  const details = embedded.playback;
  if (outcome === 'skip' && !details.canSkip) return;
  const signal = playbackSignal(outcome, details.watched, details.duration);
  if (!signal || (signal === -1 && selectedRecommendation)) return;
  account.recordPlayback(clip.id, signal);
  recordedPlayback = true;
  history = history.slice(0, position + 1);
}

function onEmbedState(state) {
  embedState = state;
  soundscape.setPlaying(state === 'playing');
  const clip = current();
  if (state === 'ended') {
    recordPlayback('ended');
    clearTimeout(nextAfterEmbed);
    // Оставляем финальный экран плеера доступным перед автопереходом.
    nextAfterEmbed = setTimeout(() => advance(), 4000);
    render();
    return;
  }
  if (state === 'playing' && clip) {
    clearTimeout(nextAfterEmbed);
    if (!unlistedEmbed) {
      unavailable.delete(clip.id);
      rememberClip(clip);
      message.textContent = '';
    }
  } else if (state === 'error' && clip) {
    if (!unlistedEmbed) unavailable.add(clip.id);
    advance();
    return;
  } else if (state === 'ready') {
    message.textContent = 'Нажмите ▶ в плеере, если клип не запустился.';
  }
  render();
}

function applyTrackTheme(clip) {
  const hue = trackHue(clip);
  const root = document.documentElement;
  root.style.setProperty('--accent', `hsl(${hue} 88% 72%)`);
  root.classList.add('has-clip');
  return hue;
}

function show(
  clip,
  { keepPreviewRatio = false, returning = false, recommended = false, adoptEmbed = false } = {},
) {
  clearTimeout(nextAfterEmbed);
  recordedPlayback = false;
  previewing = false;
  explicitPreview = false;
  replay = returning && recent.includes(clip.id);
  selectedRecommendation = recommended;
  unlistedEmbed = false;
  clipPreview.hidden = true;
  soundscape.setPlaying(false);
  soundscape.cue(applyTrackTheme(clip));
  if (!keepPreviewRatio) deck.style.removeProperty('--video-ratio');
  embedState = 'loading';
  message.textContent = 'Загружаем плеер…';
  if (!adoptEmbed) embedded.load(clip);
  render();
}

function chooseClip(afterDislike) {
  const calibration = !shared && recent.length < 5 ? recent : [];
  const browsed = history.slice(0, position + 1).map((clip) => clip.id);
  return pickClip(catalog, activeRatings(), {
    recent: [...recent, ...browsed],
    seed,
    discoveries,
    unavailable,
    calibration,
    waveGenres: library.genres,
    playback: shared ? {} : account.playback,
    afterDislike,
  });
}

function canRevisit(clip) {
  return activeRatings()[clip.id] !== -1 && !unavailable.has(clip.id);
}

function appendClip(clip) {
  history = [...history.slice(0, position + 1), clip].slice(-historyLimit);
  position = history.length - 1;
}

function advance(afterDislike, { useQueue = true } = {}) {
  if (!library.canPlay || pendingLink) return false;
  const manual = useQueue && queued;
  if (manual) queued = null;
  const forward = history.findIndex((clip, index) => index > position && canRevisit(clip));
  if (manual) {
    unavailable.delete(manual.id);
    appendClip(manual);
  } else if (forward >= 0) {
    position = forward;
  } else {
    const clip = chooseClip(afterDislike);
    if (!clip) {
      if (previewing) {
        history = [];
        position = -1;
        clipPreview.hidden = true;
      }
      message.textContent = unavailable.size ? noPlayable : noRecommendations;
      render();
      return false;
    }
    appendClip(clip);
  }
  explicitPreview = previewing && Boolean(manual);
  if (previewing) showPreview(selectedClip());
  else show(current());
  return true;
}

function selectClip(clip, { recommended = false, adoptEmbed = false } = {}) {
  if (!library.canPlay) return;
  if (clip === current() && !unlistedEmbed) return;
  pendingLink = false;
  get('ordinary-wave').hidden = true;
  recordPlayback('leave');
  if (!shared && recommended && !account.ratings[clip.id]) account.recordPlayback(clip.id, 1);
  unavailable.delete(clip.id);
  if (clip !== selectedClip()) appendClip(clip);
  show(clip, { recommended, adoptEmbed });
}

function selectEmbeddedClip(id, fromGesture) {
  clearTimeout(nextAfterEmbed);
  const clip = catalog.find((item) => item.id === 'rutube-' + id);
  if (clip) {
    selectClip(clip, { recommended: fromGesture, adoptEmbed: true });
    return;
  }
  recordPlayback('leave');
  unlistedEmbed = true;
  message.textContent = 'Видео вне каталога Wave';
  render();
}

function rateCurrent(direction) {
  const clip = rateableClip();
  if (!clip) return;
  const before = account.ratings[clip.id];
  if (before !== -1 && direction === -1) explicitPreview = false;
  void account.rate(clip.id, before === direction ? 0 : direction);
  const after = account.ratings[clip.id];
  if (clip !== current() || before === after) return;

  // После реакции следующий клип выбирается с учётом новых предпочтений.
  history = history.slice(0, position + 1);
  if (after === -1) advance(clip.id);
}

function playOrPause() {
  if (!library.canPlay) return;
  if (!catalog.length) {
    if (catalogFailed) void loadCatalog();
  } else if (previewing && selectedClip()) {
    show(selectedClip(), { keepPreviewRatio: true });
  } else if (!current()) {
    if (unavailable.size) unavailable.clear();
    if (advance()) show(selectedClip());
  } else if (unavailable.has(current().id)) {
    unavailable.delete(current().id);
    show(current());
  } else {
    embedded.command(embedState === 'playing' ? 'pause' : 'play');
  }
}

function showPreview(first) {
  clipPreview.hidden = false;
  deck.style.removeProperty('--video-ratio');
  applyTrackTheme(first);
  poster.hidden = !first.poster;
  if (first.poster) poster.src = first.poster;
  else poster.removeAttribute('src');
  message.textContent = '';
  render();
}

async function refreshCatalog() {
  try {
    const response = await fetch('./api.php?catalog=1', { signal: AbortSignal.timeout(6500) });
    if (!response.ok) return;
    const { clips } = await response.json();
    const combined = new Map(catalog.map((clip) => [clip.id, clip]));
    for (const clip of clips) {
      if (clip.provider === 'rutube' && !combined.has(clip.id)) combined.set(clip.id, clip);
    }
    catalog = [...combined.values()];
    if (!history.length && !pendingLink) advance();
    render();
  } catch {
    // Стартовая подборка работает, пока внешний каталог временно недоступен.
  }
}

async function loadCatalog() {
  catalogFailed = false;
  message.textContent = '';
  render();
  try {
    const response = await fetch('./catalog.json?v=12', { signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw new Error();
    const clips = await response.json();
    if (!Array.isArray(clips) || !clips.length) throw new Error();
    await Promise.all([account.ready, library.ready]);
    catalog = clips.filter((clip) => clip.provider === 'rutube');
    if (!catalog.length) throw new Error();
    previewWave = account.wave;
    if (pendingLink) {
      let clip = catalog.find((item) => item.id === linkedId);
      if (!clip && isRutubeClipId(linkedId)) {
        await refreshCatalog();
        clip = catalog.find((item) => item.id === linkedId);
      } else void refreshCatalog();
      if (pendingLink && clip && library.canPlay) {
        pendingLink = false;
        explicitPreview = true;
        appendClip(clip);
        showPreview(clip);
      } else if (pendingLink) {
        message.textContent = 'Клип по ссылке недоступен.';
        get('ordinary-wave').hidden = false;
      }
    } else {
      advance();
      void refreshCatalog();
    }
  } catch {
    catalogFailed = true;
    message.textContent =
      'Подборка не загрузилась. Нажмите «Воспроизвести», чтобы попробовать снова.';
  }
  render();
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await (embedded.element ?? screen).requestFullscreen();
  } catch {
    message.textContent = 'Не удалось включить полноэкранный режим.';
  }
}

document.addEventListener('keydown', (event) => {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;
  const target = event.target;
  if (
    !(target instanceof Element) ||
    target.closest(
      '#header-search, input, textarea, select, [contenteditable]:not([contenteditable="false"])',
    ) ||
    document.querySelector('dialog[open]')
  )
    return;

  if (event.code === 'KeyF' && current()) {
    event.preventDefault();
    void toggleFullscreen();
    return;
  }

  const space = event.code === 'Space' || event.key === ' ';
  if (space && target.closest('button, a[href]')) return;

  const button = space ? toggle : shortcuts.get(event.code);
  if (!button || button.disabled || button.hidden) return;
  event.preventDefault();
  button.click();
});

function clipTitle(clip) {
  return clip.artist + ' — ' + clip.title;
}

trackDetails.addEventListener('click', () => {
  detailClip = selectedClip() ?? rateableClip();
  if (!detailClip) return;
  get('details-track').textContent = clipTitle(detailClip);
  get('clip-credit').textContent = detailClip.credit;
  source.href = detailClip.source;
  get('clip-feedback').textContent = '';
  const url = new URL('./', location.href);
  url.searchParams.set('clip', detailClip.id);
  get('clip-link').value = url.href;
  get('clip-link').hidden = true;
  clipDetails.showModal();
  render();
});

get('share-clip').addEventListener('click', async () => {
  const field = get('clip-link');
  try {
    await navigator.clipboard.writeText(field.value);
    get('clip-feedback').textContent = 'Ссылка на клип скопирована.';
  } catch {
    field.hidden = false;
    field.select();
    get('clip-feedback').textContent = 'Скопируйте ссылку из поля.';
  }
});
get('bookmark').addEventListener('click', async () => {
  const id = detailClip.id;
  try {
    await account.bookmark(id, !account.bookmarks[id]);
    get('clip-feedback').textContent = account.bookmarks[id]
      ? 'Клип отложен.'
      : 'Клип удалён из списка.';
  } catch {
    get('clip-feedback').textContent = 'Не удалось сохранить изменение. Попробуйте снова.';
  }
});
function resetForward() {
  history = history.slice(0, position + 1);
}
get('start-seed').addEventListener('click', () => {
  seed = detailClip;
  clipDetails.close();
  recordPlayback('leave');
  resetForward();
  advance(undefined, { useQueue: false });
});
get('clear-seed').addEventListener('click', () => {
  seed = null;
  resetForward();
  render();
});
get('discoveries').addEventListener('click', () => {
  discoveries = !discoveries;
  resetForward();
  render();
});
get('clear-queue').addEventListener('click', () => {
  queued = null;
  render();
  get('search-button').focus();
});
clipPreview.addEventListener('click', playOrPause);
toggle.addEventListener('click', playOrPause);
next.addEventListener('click', () => {
  recordPlayback('skip');
  advance();
});
previous.addEventListener('click', () => {
  if (unlistedEmbed) {
    show(current());
    return;
  }
  if (position <= 0) return;
  const index = history.slice(0, position).findLastIndex(canRevisit);
  if (index >= 0) {
    recordPlayback('leave');
    position = index;
    explicitPreview = false;
    if (previewing) showPreview(selectedClip());
    else show(current(), { returning: true });
  }
});
like.addEventListener('click', () => rateCurrent(1));
dislike.addEventListener('click', () => rateCurrent(-1));

poster.addEventListener('load', () => {
  if (!current() && poster.naturalWidth && poster.naturalHeight) {
    deck.style.setProperty('--video-ratio', String(poster.naturalWidth / poster.naturalHeight));
  }
});
poster.addEventListener('error', () => {
  poster.hidden = true;
});
void loadCatalog();
