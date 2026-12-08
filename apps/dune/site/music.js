// «Под песками Арракиса». Авторская партитура, 32 такта с репризой.
export const stepTime = 60 / 78 / 4;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// Вопрос и ответ солиста. Длительности и паузы заданы в шестнадцатых.
const calls = [
  [
    [2, 62, 5],
    [9, 63, 2],
    [12, 67, 7],
  ],
  [
    [6, 65, 3],
    [11, 63, 3],
    [15, 62, 6],
  ],
  [
    [0, 69, 6],
    [8, 70, 2],
    [11, 67, 5],
  ],
  [
    [4, 65, 3],
    [9, 63, 3],
    [13, 62, 8],
  ],
  [
    [3, 74, 5],
    [10, 75, 2],
    [13, 70, 6],
  ],
  [
    [5, 69, 4],
    [12, 65, 8],
  ],
  [
    [1, 67, 6],
    [10, 63, 3],
  ],
  [[4, 62, 10]],
];
const roots = [38, 38, 39, 38, 34, 36, 39, 38, 38, 41, 39, 38, 34, 36, 33, 38];
export function createScore(ctx) {
  const mix = ctx.createGain();
  mix.gain.value = 0.59;
  const bus = ctx.createDynamicsCompressor();
  bus.threshold.value = -16;
  bus.ratio.value = 3;
  mix.connect(bus);
  bus.connect(ctx.destination);
  const echo = ctx.createDelay(2),
    echoTone = ctx.createBiquadFilter(),
    send = ctx.createGain();
  echo.delayTime.value = stepTime * 3;
  echoTone.frequency.value = 1060;
  send.gain.value = 0.24;
  echo.connect(echoTone);
  echoTone.connect(send);
  send.connect(mix);
  send.connect(echo);
  const air = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate),
    samples = air.getChannelData(0);
  let seed = 2609;
  for (let i = 0; i < samples.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    samples[i] = seed / 2147483648 - 1;
  }
  function envelope(source, t, len, attack, level, filter, pan, delay = false) {
    const gain = ctx.createGain(),
      position = ctx.createStereoPanner();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + attack);
    gain.gain.exponentialRampToValueAtTime(level * 0.68, t + Math.max(attack, len * 0.58));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(position);
    position.pan.value = pan;
    position.connect(mix);
    if (delay) position.connect(echo);
    source.start(t);
    source.stop(t + len + 0.015);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
      position.disconnect();
    };
  }
  function tone(t, note, len, voice, level, pan = 0, bend = 0) {
    const osc = ctx.createOscillator(),
      filter = ctx.createBiquadFilter(),
      f = hz(note);
    const reed = voice === 'reed',
      brass = voice === 'brass',
      pluck = voice === 'pluck';
    osc.type = reed || brass ? 'sawtooth' : pluck ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(f * 2 ** (bend / 12), t);
    osc.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.24, len * 0.29));
    filter.type = 'lowpass';
    filter.Q.value = reed ? 2.4 : 0.72;
    filter.frequency.setValueAtTime(reed ? 520 : brass ? 160 : pluck ? 1560 : 600, t);
    filter.frequency.exponentialRampToValueAtTime(
      reed ? 1460 : brass ? 680 : pluck ? 480 : 390,
      t + Math.min(len * 0.34, 0.6),
    );
    filter.frequency.exponentialRampToValueAtTime(reed ? 700 : brass ? 250 : 320, t + len);
    if (reed) {
      for (let i = 1; i <= Math.floor((len - 0.2) * 10); i++)
        osc.detune.linearRampToValueAtTime(i % 2 ? 11 : -9, t + 0.2 + i * 0.1);
    }
    envelope(
      osc,
      t,
      len,
      pluck ? 0.009 : reed ? 0.09 : brass ? Math.min(0.58, len / 4) : 0.035,
      level,
      filter,
      pan,
      reed || pluck,
    );
  }
  function breath(t, len, filterHz, level, pan, resonance) {
    const source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter();
    source.buffer = air;
    source.loop = true;
    filter.type = 'bandpass';
    filter.frequency.value = filterHz;
    filter.Q.value = resonance;
    envelope(source, t, len, len > 0.7 ? len * 0.39 : 0.009, level, filter, pan);
  }
  function drum(t, accent) {
    const skin = ctx.createOscillator(),
      filter = ctx.createBiquadFilter();
    skin.frequency.setValueAtTime(accent ? 116 : 172, t);
    skin.frequency.exponentialRampToValueAtTime(accent ? 45 : 76, t + 0.19);
    filter.frequency.value = 840;
    envelope(
      skin,
      t,
      accent ? 0.39 : 0.22,
      0.006,
      accent ? 0.31 : 0.13,
      filter,
      accent ? -0.07 : 0.18,
    );
    breath(t, 0.075, accent ? 710 : 1260, 0.1, accent ? -0.15 : 0.22, 0.8);
  }
  return {
    play(step, t) {
      const bar = Math.floor(step / 16) % 32,
        p = step % 16,
        act = Math.floor(bar / 8),
        root = roots[bar % roots.length];
      if (!p) {
        tone(t, root, stepTime * 15.8, 'bass', 0.25);
        if (!(bar % 2)) {
          tone(t, root + 12, stepTime * 29, 'brass', 0.1, -0.38, -0.06);
          tone(t, root + 19, stepTime * 27, 'brass', 0.066, 0.42, 0.09);
          breath(t, stepTime * 26, 430 + (bar % 4) * 130, 0.063, 0.36, 0.65);
        }
      }
      if ((!(bar % 2) && !p) || (act !== 3 && p === 10) || (act === 2 && p === 6)) drum(t, p === 0);
      if (act === 1 || act === 2) {
        if ([3, 7, 13].includes(p))
          tone(
            t,
            root + [12, 19, 13][[3, 7, 13].indexOf(p)],
            stepTime * 2.3,
            'pluck',
            0.095,
            p === 7 ? 0.42 : -0.33,
          );
        if (p === 14 || (p === 5 && bar % 2)) breath(t, 0.11, 2570, 0.09, 0.4, 1.5);
      }
      const phrase = calls[(bar + (act === 1 ? 4 : 0)) % 8];
      if (
        (act === 0 && bar % 4 < 3) ||
        act === 2 ||
        (act === 1 && bar % 2 === 0) ||
        (act === 3 && bar % 4 === 3)
      )
        for (const [at, pitch, hold] of phrase)
          if (at === p)
            tone(
              t,
              pitch + (act === 3 ? -12 : 0),
              hold * stepTime,
              'reed',
              act === 2 ? 0.145 : 0.128,
              -0.13,
              hold >= 5 ? -0.8 : 0.25,
            );
    },
  };
}
export function initMusic(button) {
  let context,
    score,
    timer,
    beat = 0,
    next = 0,
    enabled = false,
    revision = 0;
  try {
    enabled = localStorage.getItem('dune-music') === 'on';
  } catch {}
  function label() {
    button.textContent = enabled ? '♫ Музыка вкл.' : '♫ Музыка выкл.';
    button.setAttribute('aria-pressed', String(enabled));
  }
  function schedule() {
    if (!enabled || document.hidden || context.state !== 'running') return;
    next = Math.max(next, context.currentTime + 0.02);
    while (next < context.currentTime + 0.32) {
      score.play(beat++, next);
      next += stepTime;
    }
  }
  async function update() {
    const rev = ++revision;
    clearInterval(timer);
    timer = null;
    if (!enabled || document.hidden) {
      if (context) await context.suspend();
      return;
    }
    try {
      context ??= new AudioContext();
      score ??= createScore(context);
      await context.resume();
      if (rev !== revision) return;
      next = Math.max(next, context.currentTime + 0.04);
      schedule();
      timer = setInterval(schedule, 120);
    } catch {
      if (rev === revision) {
        enabled = false;
        label();
      }
    }
  }
  button.onclick = () => {
    enabled = !enabled;
    try {
      localStorage.setItem('dune-music', enabled ? 'on' : 'off');
    } catch {}
    label();
    void update();
  };
  document.addEventListener('pointerdown', (ev) => {
    if (enabled && ev.target !== button && !timer) void update();
  });
  document.addEventListener('visibilitychange', () => {
    if (context) void update();
  });
  label();
}
