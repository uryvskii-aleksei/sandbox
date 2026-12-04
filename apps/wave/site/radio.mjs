import { setupAccount } from './account.mjs?v=9';
import { setupEmbedPlayer } from './embed-player.mjs?v=7';
import { setupLibrary, sharedWaveKey } from './library.mjs?v=6';
import { playbackSignal, watchedReplay } from './playback.mjs?v=2';
import { isRutubeClipId, pickClip } from './selection.mjs?v=9';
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
let previewWave;
let embedState = 'idle';
let recordedPlayback = false;
let replay = false;
let selectedRecommendation = false;
let unlistedEmbed = false;
let nextAfterEmbed;
const unavailable = new Set();
const account = setupAccount(
  () => {
    if (position < 0 && catalog.length && !account.busy) {
      const preview = history[0];
      if (preview && activeRatings()[preview.id] === -1) preparePreview(preview.id);
      else if (!preview || previewWave !== account.wave) preparePreview();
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
const current = () => history[position];
const selectedClip = () => current() ?? history[0];
const embedded = setupEmbedPlayer(screen, {
  onState: onEmbedState,
  onProgress: checkReplay,
  onSelection: selectEmbeddedClip,
});
const activeRatings = () => (shared ? {} : account.ratings);
const library = setupLibrary(account, selectClip, () => ({ catalog, catalogFailed }));

function rateableClip() {
  const clip = selectedClip();
  if (shared || unlistedEmbed || unavailable.has(clip?.id)) return null;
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
    !unlistedEmbed &&
    (position <= 0 || !history.slice(0, position).some((item) => !unavailable.has(item.id)));
  next.disabled = !clip;
  like.hidden = dislike.hidden = shared;
  like.disabled = dislike.disabled = !rated || account.busy;
  like.setAttribute('aria-pressed', String(account.ratings[rated?.id] === 1));
  dislike.setAttribute('aria-pressed', String(account.ratings[rated?.id] === -1));
  trackDetails.hidden = !track;
  library.render();
  if (track) {
    get('track-artist').textContent = track.artist;
    get('track-title').textContent = track.title;
    get('clip-credit').textContent = track.credit;
    source.href = track.source;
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
  replay = returning;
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
  const selected = selectedClip();
  return pickClip(catalog, activeRatings(), {
    recent: selected && recent.at(-1) !== selected.id ? [...recent, selected.id] : recent,
    unavailable,
    calibration,
    waveGenres: library.genres,
    playback: shared ? {} : account.playback,
    afterDislike,
  });
}

function advance(afterDislike) {
  const preview = position < 0 ? history[0] : null;
  const forward = history.findIndex(
    (clip, index) =>
      index > position && activeRatings()[clip.id] !== -1 && !unavailable.has(clip.id),
  );
  if (forward >= 0) {
    position = forward;
  } else {
    const clip = chooseClip(afterDislike);
    if (!clip) {
      message.textContent = unavailable.size ? noPlayable : noRecommendations;
      render();
      return false;
    }
    history = [...history.slice(0, position + 1), clip].slice(-historyLimit);
    position = history.length - 1;
  }
  show(current(), { keepPreviewRatio: current() === preview });
  return true;
}

function selectClip(clip, { recommended = false, adoptEmbed = false } = {}) {
  if (!library.canPlay) return;
  if (clip === current() && !unlistedEmbed) return;
  recordPlayback('leave');
  if (!shared && recommended && !account.ratings[clip.id]) account.recordPlayback(clip.id, 1);
  unavailable.delete(clip.id);
  history = [...history.slice(0, position + 1), clip].slice(-historyLimit);
  position = history.length - 1;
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
  } else if (!current()) {
    if (!advance() && unavailable.size) {
      unavailable.clear();
      advance();
    }
  } else if (unavailable.has(current().id)) {
    unavailable.delete(current().id);
    show(current());
  } else {
    embedded.command(embedState === 'playing' ? 'pause' : 'play');
  }
}

function preparePreview(afterDislike) {
  previewWave = account.wave;
  if (!library.canPlay) return;
  const first = chooseClip(afterDislike);
  if (first === history[0] && first) return;

  history = first ? [first] : [];
  clipPreview.hidden = !first;
  deck.style.removeProperty('--video-ratio');
  if (!first) {
    message.textContent = unavailable.size ? noPlayable : noRecommendations;
    return;
  }
  applyTrackTheme(first);
  poster.hidden = !first.poster;
  if (first.poster) poster.src = first.poster;
  else poster.removeAttribute('src');
  message.textContent = '';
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
    if (!history.length && position < 0) {
      preparePreview();
      render();
    }
  } catch {
    // Стартовая подборка работает, пока внешний каталог временно недоступен.
  }
}

async function loadCatalog() {
  catalogFailed = false;
  message.textContent = '';
  render();
  try {
    const response = await fetch('./catalog.json?v=11', { signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw new Error();
    const clips = await response.json();
    if (!Array.isArray(clips) || !clips.length) throw new Error();
    await Promise.all([account.ready, library.ready]);
    catalog = clips.filter((clip) => clip.provider === 'rutube');
    if (!catalog.length) throw new Error();
    preparePreview();
    void refreshCatalog();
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

trackDetails.addEventListener('click', () => clipDetails.showModal());
clipPreview.addEventListener('click', playOrPause);
toggle.addEventListener('click', playOrPause);
next.addEventListener('click', () => {
  if (position < 0) {
    preparePreview();
    render();
    return;
  }
  recordPlayback('skip');
  advance();
});
previous.addEventListener('click', () => {
  if (unlistedEmbed) {
    show(current());
    return;
  }
  if (position <= 0) return;
  const index = history.slice(0, position).findLastIndex((clip) => !unavailable.has(clip.id));
  if (index >= 0) {
    recordPlayback('leave');
    position = index;
    show(current(), { returning: true });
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
