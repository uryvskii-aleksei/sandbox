import { fireLit, outdoor, rainAt } from './camp.mjs';

const tau = Math.PI * 2;
const noise = () => Math.random() * 2 - 1;
const samples = {
  siren: [1.05, (t) => 0.46 * Math.sin(tau * 780 * t - 30 * Math.sin(tau * 2 * t))],
  glass: [
    0.31,
    (t) => 0.3 * Math.sin(t * 17000) * Math.exp(-t * 34) + 0.65 * noise() * Math.exp(-t * 14),
  ],
  alarm: [
    0.43,
    (t) => {
      const beat = t % 0.15;
      return beat < 0.08 ? Math.sin(t * tau * 920) * Math.sin((beat / 0.08) * Math.PI) * 0.6 : 0;
    },
  ],
  wood: [
    0.16,
    (t) => 0.52 * Math.sin(t * tau * 154) * Math.exp(-t * 38) + noise() * 0.17 * Math.exp(-t * 69),
  ],
  impact: [
    0.21,
    (t) => 0.75 * Math.sin(t * tau * (94 - 120 * t)) * Math.min(1, t * 90) * Math.exp(-t * 26),
  ],
  step: [
    0.17,
    (t) => (0.46 * Math.sin(t * tau * (91 - t * 175)) + noise() * 0.24) * Math.exp(-t * 30),
  ],
  gunshot: [
    0.32,
    (t) => (noise() * 0.76 + Math.sin(t * tau * (95 - 70 * t)) * 0.48) * Math.exp(-t * 24),
  ],
  bow: [
    0.26,
    (t) =>
      (Math.sin(t * tau * (230 - 240 * t)) * 0.55 + Math.sin(t * tau * 482) * 0.14) *
      Math.exp(-t * 21),
  ],
  swing: [0.18, (t) => noise() * Math.sin((t / 0.18) * Math.PI) ** 3 * 0.37],
  engine: [
    0.94,
    (t) =>
      (Math.sin(t * tau * 49 + 0.25 * Math.sin(t * tau * 12)) * 0.35 +
        Math.sin(t * tau * 98) * 0.17 +
        noise() * 0.12) *
      Math.min(1, t * 14, (0.94 - t) * 12),
  ],
  rain: [2, () => noise() * 0.55],
  fire: [2, (t) => noise() * (0.04 + 0.55 * Math.exp(-65 * ((t + 0.08 * Math.sin(t * 9)) % 0.39)))],
};

// Восемь тактов авторской темы. Низкие ноты держат гармонию, верхний голос оставляет паузы.
const score = [
  [50, 57, 65, 69],
  [50, 57, 64, 67],
  [46, 53, 62, 65],
  [46, 53, 60, null],
  [48, 55, 64, 67],
  [48, 55, 62, 64],
  [45, 52, 60, 64],
  [45, 52, 61, null],
];
const barSeconds = 3.6;
const storageKey = 'relay17.audio.v1';

function preferences() {
  const levels = { music: 32, effects: 75 };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    for (const key of Object.keys(levels))
      if (Number.isInteger(saved?.[key]) && saved[key] >= 0 && saved[key] <= 100)
        levels[key] = saved[key];
  } catch {
    /* Настройки действуют и без локального хранилища. */
  }
  return levels;
}

export function createGameAudio() {
  const levels = preferences();
  const played = new WeakSet();
  const buffers = new Map();
  const voices = new Set();
  const ambience = new Map();
  let context;
  let mix;
  let music;
  let effects;
  let bar = 0;
  let nextBar = 0;
  let nextStep = 0;

  function unlock() {
    if (!globalThis.AudioContext) return;
    try {
      if (!context) {
        context = new AudioContext();
        music = context.createGain();
        effects = context.createGain();
        music.gain.value = levels.music / 100;
        effects.gain.value = levels.effects / 100;
      }
      if (context.state === 'suspended') context.resume().catch(() => {});
    } catch {
      /* Браузер может отключить аудиовыход. */
    }
  }

  function setLevel(key, value) {
    if (!Object.hasOwn(levels, key) || !Number.isFinite(value)) return;
    levels[key] = Math.round(Math.max(0, Math.min(100, value)));
    const channel = key === 'music' ? music : effects;
    channel?.gain.setTargetAtTime(levels[key] / 100, context.currentTime, 0.025);
    try {
      localStorage.setItem(storageKey, JSON.stringify(levels));
    } catch {
      /* Только на эту сессию. */
    }
  }

  function track(source, gain) {
    voices.add(source);
    source.onended = () => {
      voices.delete(source);
      source.disconnect();
      gain.disconnect();
    };
  }

  function sample(kind, volume, loop = false) {
    if (!buffers.has(kind)) {
      const [duration, wave] = samples[kind];
      const buffer = context.createBuffer(
        1,
        Math.floor(context.sampleRate * duration),
        context.sampleRate,
      );
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = wave(i / context.sampleRate);
      buffers.set(kind, buffer);
    }
    const source = context.createBufferSource();
    source.buffer = buffers.get(kind);
    source.loop = loop;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(effects);
    track(source, gain);
    source.start();
    return { source, gain };
  }

  function environment(kind, volume) {
    const layer = ambience.get(kind);
    if (volume > 0 && !layer) ambience.set(kind, sample(kind, volume, true));
    if (layer && volume > 0 && layer.volume !== volume) {
      layer.gain.gain.setTargetAtTime(volume, context.currentTime, 0.2);
      layer.volume = volume;
    } else if (layer && volume <= 0) {
      layer.gain.gain.setTargetAtTime(0, context.currentTime, 0.04);
      layer.source.stop(context.currentTime + 0.18);
      ambience.delete(kind);
    }
  }

  function note(midi, start, duration, level, type) {
    const source = context.createOscillator();
    source.type = type;
    source.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + (type === 'sine' ? 0.35 : 0.045));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(gain).connect(music);
    track(source, gain);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  function stop() {
    if (!mix) return;
    for (const voice of voices) voice.stop();
    voices.clear();
    ambience.clear();
    music.disconnect();
    effects.disconnect();
    mix.disconnect();
    mix = null;
    nextStep = 0;
    nextBar = 0;
  }

  function play(game, minute) {
    if (context?.state !== 'running') return;
    if (!mix) {
      mix = context.createGain();
      mix.connect(context.destination);
      music.connect(mix);
      effects.connect(mix);
    }
    const now = context.currentTime;
    if (now + 0.1 >= nextBar) {
      const start = Math.max(now + 0.02, nextBar);
      const [bass, fifth, melody, answer] = score[bar];
      if (levels.music) {
        note(bass, start, 3.55, 0.13, 'sine');
        note(fifth, start + 0.12, 3.2, 0.07, 'sine');
        note(melody, start + 0.65, 1.8, 0.085, 'triangle');
        if (answer) note(answer, start + 2.4, 1.13, 0.055, 'triangle');
      }
      nextBar = start + barSeconds;
      bar = (bar + 1) % score.length;
    }
    for (const sound of game.sounds) {
      if (played.has(sound)) continue;
      played.add(sound);
      if (!levels.effects || !Object.hasOwn(samples, sound.kind)) continue;
      const reach = Math.hypot(sound.x - game.player.x, sound.y - game.player.y);
      const volume = 0.28 * Math.max(0, 1 - reach / (sound.radius + 3));
      if (volume > 0) sample(sound.kind, volume);
    }
    if (
      levels.effects &&
      game.player.moving &&
      !game.vehicle &&
      !game.player.climb &&
      !game.sleep &&
      now >= nextStep
    ) {
      sample('step', game.crouching ? 0.07 : 0.22);
      nextStep = now + (game.crouching ? 0.61 : 0.39);
    }
    environment(
      'rain',
      levels.effects && rainAt(minute) ? (outdoor(game.player) ? 0.1 : 0.025) : 0,
    );
    let fireLevel = 0;
    if (levels.effects) {
      for (const fire of game.campfires) {
        if (fireLit(fire, game.elapsed)) {
          const reach = Math.hypot(fire.x - game.player.x, fire.y - game.player.y);
          fireLevel = Math.max(fireLevel, 0.32 * (1 - reach / 7));
        }
      }
    }
    environment('fire', fireLevel);
  }
  return { unlock, play, stop, levels, setLevel };
}
