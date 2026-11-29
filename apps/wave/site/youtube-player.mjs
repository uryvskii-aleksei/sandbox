import { createPlaybackProgress } from './playback.mjs?v=1';
import { youtubeEmbed, youtubeClipId } from './youtube.mjs?v=1';

let apiPromise;

function youtubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    function fail() {
      clearTimeout(timeout);
      script.remove();
      delete window.onYouTubeIframeAPIReady;
      reject(new Error('YouTube не загрузился.'));
    }
    const timeout = setTimeout(fail, 12000);
    script.addEventListener('error', fail, { once: true });
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      delete window.onYouTubeIframeAPIReady;
      resolve(window.YT);
    };
    document.head.append(script);
  }).catch((error) => {
    apiPromise = undefined;
    throw error;
  });
  return apiPromise;
}

export function setupYouTubePlayer(screen, { onState, onProgress, onSelection }) {
  let active;

  function clear() {
    const current = active;
    active = undefined;
    if (!current) return;
    clearTimeout(current.timeout);
    clearInterval(current.timer);
    current.player?.destroy();
    current.frame?.remove();
  }

  function visible(current, state) {
    clearTimeout(current.timeout);
    current.frame.style.visibility = '';
    current.frame.inert = false;
    onState(state);
  }

  function sample(current) {
    if (!current.playing) return;
    const { player, frame } = current;
    const url = player.getVideoUrl?.();
    const id = url && URL.canParse(url) ? new URL(url).searchParams.get('v') : null;
    if (id && youtubeClipId(id) && id !== current.videoId) {
      const fromGesture = document.activeElement === frame && navigator.userActivation?.isActive;
      current.clip = onSelection(id, fromGesture);
      current.videoId = id;
      current.progress = createPlaybackProgress();
    }
    const duration = player.getDuration();
    // У IFrame API нет событий рекламы. Засчитываем время при совпадении ID и длительности клипа.
    current.duration =
      id === current.videoId && Math.abs(duration - current.clip?.duration) < 2 ? duration : 0;
    if (!current.duration) {
      current.progress.interrupt();
      return;
    }
    current.progress.sample(player.getCurrentTime(), performance.now());
    onProgress();
  }

  function providerError(current) {
    if (active !== current) return;
    const clip = current.clip;
    clear();
    active = { clip };
    onState('provider-error');
  }

  function load(clip) {
    clear();
    const frame = document.createElement('iframe');
    frame.className = 'embed-player';
    frame.dataset.provider = 'youtube';
    frame.title = clip.artist + ' — ' + clip.title;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.allowFullscreen = true;
    frame.style.visibility = 'hidden';
    frame.inert = true;
    const src = new URL(youtubeEmbed(clip.videoId));
    src.search = new URLSearchParams({
      enablejsapi: '1',
      playsinline: '1',
      origin: location.origin,
    });
    frame.src = src;
    const current = {
      frame,
      clip,
      videoId: clip.videoId,
      progress: createPlaybackProgress(),
      duration: 0,
      playing: false,
    };
    active = current;
    screen.prepend(frame);
    current.timeout = setTimeout(() => providerError(current), 16000);
    void youtubeApi()
      .then((api) => {
        if (active !== current) return;
        current.player = new api.Player(frame, {
          events: {
            onReady({ target }) {
              if (active !== current) return;
              visible(current, 'ready');
              target.playVideo();
              current.timer = setInterval(() => sample(current), 500);
            },
            onAutoplayBlocked() {
              if (active === current) visible(current, 'ready');
            },
            onStateChange({ data }) {
              if (active !== current) return;
              current.playing = data === api.PlayerState.PLAYING;
              if (current.playing) {
                sample(current);
                visible(current, 'playing');
              } else {
                current.progress.interrupt();
                if (data === api.PlayerState.PAUSED) onState('paused');
                if (data === api.PlayerState.ENDED) onState('ended');
              }
            },
            onError({ data }) {
              if (active !== current) return;
              if (data === 153) {
                providerError(current);
                return;
              }
              clear();
              onState('error');
            },
          },
        });
      })
      .catch(() => providerError(current));
  }

  return {
    load,
    clear,
    command(action) {
      if (!active) return;
      if (!active.player) {
        if (active.clip && !active.frame) {
          onState('loading');
          load(active.clip);
        }
      } else if (action === 'play') active.player.playVideo();
      else active.player.pauseVideo();
    },
    get element() {
      return active?.frame;
    },
    get playback() {
      return {
        watched: active?.progress?.watched ?? 0,
        duration: active?.duration ?? 0,
        canSkip: Boolean(active?.duration),
      };
    },
  };
}
