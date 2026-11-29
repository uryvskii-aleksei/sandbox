import { createSoundscapeArt } from './soundscape-art.mjs?v=3';

const genreHues = { electronic: 264, jazz: 202, folk: 141, 'hip-hop': 23, pop: 326 };

export function trackHue(clip) {
  let hash = 0;
  for (const character of clip.id) {
    hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  }
  const base = genreHues[clip.tags[0]] ?? hash % 360;
  return base + (hash % 61) - 30;
}

export function setupSoundscape(canvas, glow) {
  const graphics = canvas.getContext('2d');
  const art = graphics && createSoundscapeArt(graphics);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let frame;
  let lastDraw = 0;
  let bass = 0;
  let floor = 0;
  let accent = 0;
  let palette = 330;
  let hue = palette;
  let playing = false;

  function cue(themeHue) {
    palette = themeHue;
    hue = palette;
    bass = floor = accent = 0;
    art?.start();
  }

  function draw(time) {
    frame = requestAnimationFrame(draw);
    if (time - lastDraw < 32) return;
    const delta = Math.min(70, time - lastDraw);
    lastDraw = time;

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio || 1, 1.5);
    const pixelWidth = Math.round(width * scale);
    const pixelHeight = Math.round(height * scale);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      graphics.setTransform(scale, 0, 0, scale, 0, 0);
    }

    const low = 0.12;
    const mid = 0.2;
    const high = 0.05;
    const brightness = (mid * 0.42 + high) / Math.max(0.14, low + mid + high);
    bass += (low - bass) * 0.23;
    floor += (low - floor) * 0.065;
    accent = Math.min(1, Math.max(accent * 0.84, (low - floor - 0.04) * 4));
    hue += (palette + (brightness - 0.4) * 88 - hue) * 0.14;
    art.draw(delta, { width, height, bass, accent, mid, high, first: hue, second: hue + 58 });
    glow.style.setProperty('--glow-pulse', (bass * 0.35 + accent * 0.65).toFixed(3));
  }

  function sync() {
    const active = art && playing && !reduceMotion.matches && !document.hidden;
    canvas.classList.toggle('is-playing', Boolean(active));
    if (!active) {
      cancelAnimationFrame(frame);
      frame = undefined;
      glow.style.removeProperty('--glow-pulse');
    } else if (frame === undefined) {
      lastDraw = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }

  document.addEventListener('visibilitychange', sync);
  reduceMotion.addEventListener('change', sync);

  return {
    cue,
    setPlaying(value) {
      playing = value;
      sync();
    },
  };
}
