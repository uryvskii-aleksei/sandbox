import { setupAccount } from './account.mjs?v=8';
import { setupEmbedPlayer } from './embed-player.mjs?v=6';
import { setupLibrary, sharedWaveKey } from './library.mjs?v=5';
import { playbackSignal, watchedReplay, watchedSeconds } from './playback.mjs?v=1';
import { pickClip } from './selection.mjs?v=8';
import { setupSoundscape, trackHue } from './soundscape.mjs?v=4';
import { setupYouTubePlayer } from './youtube-player.mjs?v=1';
import { youtubeClipId } from './youtube.mjs?v=1';

const get = (id) => document.getElementById(id);
const toggle = get('toggle');
const previous = get('previous');
const next = get('next');
const like = get('like');
const dislike = get('dislike');
const video = get('video');
const clipPreview = get('clip-preview');
const poster = get('clip-poster');
const screen = get('video-screen');
const deck = screen.closest('.deck');
const soundscape = setupSoundscape(video, get('soundscape'), get('viewport-glow'));
const trackDetails = get('track-details');
const clipDetails = get('clip-details');
const source = get('video-source');
const license = get('clip-license');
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
let archive = [];
let catalogFailed = false;
let history = [];
let position = -1;
let playbackRequest = 0;
let recent = shared ? [] : readRecent();
let previewRatings;
let embedState = 'idle';
let recordedPlayback = false;
let replay = false;
let selectedRecommendation = false;
let unlistedEmbed = false;
let nextAfterEmbed;
const unavailable = new Set();
const account = setupAccount(
  () => {
    if (position < 0 && catalog.length && previewRatings !== account.ratings) preparePreview();
    render();
  },
  (error) => {
    message.textContent = error;
  },
);
const current = () => history[position];
const trackOnScreen = () => current() ?? history[0];
const embedEvents = {
  onState: onEmbedState,
  onProgress: checkReplay,
};
const rutube = setupEmbedPlayer(screen, {
  ...embedEvents,
  onSelection: (id, fromGesture) => selectEmbeddedClip('rutube-' + id, fromGesture),
});
const youtube = setupYouTubePlayer(screen, {
  ...embedEvents,
  onSelection: (id, fromGesture) => selectEmbeddedClip(youtubeClipId(id), fromGesture),
});
let embedded = rutube;
const activeRatings = () => (shared ? {} : account.ratings);
const library = setupLibrary(account, selectClip, () => ({ catalog, archive, catalogFailed }));

function rateableClip() {
  if (shared || unlistedEmbed || unavailable.has(current()?.id)) return null;
  return (
    current() ?? (history.length ? null : catalog.find((clip) => account.ratings[clip.id] === -1))
  );
}

function readRecent() {
  try {
    const ids = JSON.parse(localStorage.getItem(recentKey));
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').slice(-recentLimit) : [];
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
  const clip = current();
  const rated = rateableClip();
  const track = unlistedEmbed || unavailable.has(clip?.id) ? null : (clip ?? history[0] ?? rated);
  const pause = clip?.embed
    ? embedState === 'playing'
    : !video.paused && !video.ended && !video.error;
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
    source.textContent =
      track.provider === 'youtube' ? 'YouTube' : track.embed ? 'RUTUBE' : 'Wikimedia Commons';
    license.hidden = !track.license;
    if (track.license) {
      license.textContent = track.license.name;
      license.href = track.license.url;
    }
    video.setAttribute('aria-label', track.artist + ' — ' + track.title);
  }
}

function playbackDetails() {
  return current()?.embed
    ? embedded.playback
    : {
        watched: watchedSeconds(video.played),
        duration: video.duration,
        canSkip:
          !video.error && !video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA,
      };
}

function checkReplay() {
  const clip = current();
  if (!replay || !clip || unlistedEmbed || shared || unavailable.has(clip.id)) return;
  const { watched, duration } = playbackDetails();
  if (!watchedReplay(watched, duration)) return;
  replay = false;
  account.likeReplay(clip.id);
}

function recordPlayback(outcome) {
  const clip = current();
  if (shared || !clip || unlistedEmbed || recordedPlayback || unavailable.has(clip.id)) return;
  checkReplay();
  if (account.ratings[clip.id]) return;
  const details = playbackDetails();
  if (outcome === 'skip' && !details.canSkip) return;
  const signal = playbackSignal(outcome, details.watched, details.duration);
  if (!signal || (signal === -1 && selectedRecommendation)) return;
  account.recordPlayback(clip.id, signal);
  recordedPlayback = true;
  history = history.slice(0, position + 1);
}

function rejectClip(clip) {
  unavailable.add(clip.id);
  if (current()) {
    clearNativeVideo();
    advance();
    return;
  }
  preparePreview();
  render();
}

function onEmbedState(state) {
  embedState = state;
  soundscape.setEmbeddedPlaying(state === 'playing');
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
    if (unlistedEmbed) advance();
    else rejectClip(clip);
    return;
  } else if (state === 'ready') {
    message.textContent = 'Нажмите ▶ в плеере, если клип не запустился.';
  } else if (state === 'provider-error') {
    message.textContent = 'YouTube не загрузился. Нажмите «Воспроизвести», чтобы повторить.';
  } else if (state === 'loading') {
    message.textContent = 'Загружаем плеер…';
  }
  render();
}

function play() {
  const request = ++playbackRequest;
  soundscape.activate();
  const promise = video.play();
  render();
  promise.catch((error) => {
    if (request !== playbackRequest || error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError') {
      message.textContent = 'Нажмите «Воспроизвести», чтобы продолжить.';
    } else {
      rejectClip(current());
      return;
    }
    render();
  });
}

function applyTrackTheme(clip) {
  const hue = trackHue(clip);
  const root = document.documentElement;
  root.style.setProperty('--accent', `hsl(${hue} 88% 72%)`);
  root.classList.add('has-clip');
  return hue;
}

function clearNativeVideo() {
  video.hidden = true;
  if (!video.hasAttribute('src')) return;
  playbackRequest++;
  video.removeAttribute('src');
  video.load();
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
  soundscape.setEmbeddedPlaying(false);
  soundscape.cue(applyTrackTheme(clip));
  if (!keepPreviewRatio) deck.style.removeProperty('--video-ratio');
  if (clip.embed) {
    clearNativeVideo();
    embedState = 'loading';
    message.textContent = 'Загружаем плеер…';
    if (!adoptEmbed) {
      const player = clip.provider === 'youtube' ? youtube : rutube;
      if (embedded !== player) embedded.clear();
      embedded = player;
      embedded.load(clip);
    }
    render();
    return;
  }
  embedded.clear();
  video.hidden = false;
  video.controls = true;
  if (clip.poster) video.poster = clip.poster;
  else video.removeAttribute('poster');
  video.src = clip.video;
  message.textContent = 'Загружаем клип…';
  play();
}

function chooseClip(afterDislike) {
  const calibration = !shared && recent.length < 5 ? recent : [];
  return pickClip(catalog, activeRatings(), {
    recent: current() && recent.at(-1) !== current().id ? [...recent, current().id] : recent,
    unavailable,
    calibration,
    waveGenres: library.genres,
    playback: shared ? {} : account.playback,
    archive,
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
  const clip = catalog.find((item) => item.id === id);
  if (clip) {
    selectClip(clip, { recommended: fromGesture, adoptEmbed: true });
    return clip;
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
  } else if (current().embed) {
    embedded.command(embedState === 'playing' ? 'pause' : 'play');
  } else if (video.paused || video.ended) {
    play();
  } else {
    video.pause();
  }
}

function preparePreview() {
  previewRatings = account.ratings;
  if (!library.canPlay) return;
  const first = chooseClip();
  if (first === history[0] && first) return;

  history = first ? [first] : [];
  clearNativeVideo();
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
      if (!combined.has(clip.id)) combined.set(clip.id, clip);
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
    const [stationResponse, legacyResponse] = await Promise.all([
      fetch('./api.php?station=1', { signal: AbortSignal.timeout(25000) }),
      fetch('./catalog.json?v=9', { signal: AbortSignal.timeout(8000) }),
    ]);
    if (!stationResponse.ok || !legacyResponse.ok) throw new Error();
    const [station, legacy] = await Promise.all([stationResponse.json(), legacyResponse.json()]);
    const clips = station.provider === 'youtube' ? station.clips : legacy;
    if (!Array.isArray(clips) || !clips.length) throw new Error();
    await Promise.all([account.ready, library.ready]);
    catalog = clips;
    archive =
      station.provider === 'youtube'
        ? [...new Map([...station.archive, ...legacy].map((clip) => [clip.id, clip])).values()]
        : [];
    preparePreview();
    if (station.provider === 'legacy') void refreshCatalog();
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
    else if (embedded.element) await embedded.element.requestFullscreen();
    else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen();
    else if (document.fullscreenEnabled) await video.requestFullscreen();
    else if (video.webkitSupportsFullscreen) video.webkitEnterFullscreen();
    else throw new Error();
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
  const arrow = event.code === 'ArrowLeft' || event.code === 'ArrowRight';
  // Когда в фокусе встроенный видеоплеер, его клавиши управляют просмотром и перемоткой.
  if ((space || arrow) && target === video && video.controls) return;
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
  if (
    !current() &&
    trackOnScreen()?.provider !== 'youtube' &&
    poster.naturalWidth &&
    poster.naturalHeight
  ) {
    deck.style.setProperty('--video-ratio', String(poster.naturalWidth / poster.naturalHeight));
  }
});
poster.addEventListener('error', () => {
  poster.hidden = true;
});
video.addEventListener('resize', () => {
  if (!trackOnScreen()?.embed && video.videoWidth && video.videoHeight) {
    deck.style.setProperty('--video-ratio', String(video.videoWidth / video.videoHeight));
  }
});
video.addEventListener('play', render);
video.addEventListener('playing', () => {
  const clip = current();
  if (clip?.embed) return;
  if (clip) {
    unavailable.delete(clip.id);
    rememberClip(clip);
  }
  message.textContent = '';
  render();
});
video.addEventListener('timeupdate', checkReplay);
video.addEventListener('pause', () => {
  if (!trackOnScreen()?.embed && video.paused && !video.ended && !video.error)
    message.textContent = '';
  render();
});
video.addEventListener('waiting', () => {
  if (!trackOnScreen()?.embed && !video.paused) message.textContent = 'Загружаем клип…';
});
video.addEventListener('ended', () => {
  if (!current() || current().embed || !video.ended) return;
  recordPlayback('ended');
  advance();
});
video.addEventListener('error', () => {
  const track = trackOnScreen();
  if (track && !track.embed && video.error) rejectClip(track);
});

void loadCatalog();
