import { cellIndex, center } from './map.js';

const quiet = ['windward', 'stone-echo', 'caravan'];
const battle = 'red-horizon';

// Перезарядка после выстрела видна и в сетевом снимке между двумя короткими вспышками.
export function audibleCombat(world) {
  const visible = (p) => Boolean(world.seen[cellIndex(world, p.x, p.y)]);
  return (
    world.effects.some((fx) => visible(fx.b)) ||
    world.objects.some(
      (unit) => unit.cool > 0 && (unit.house === world.house || visible(center(unit))),
    )
  );
}

export function initMusic(button) {
  const Context = window.AudioContext || window.webkitAudioContext;
  let enabled = false,
    context,
    next = 0,
    blend = 0,
    lastTime = 0;
  let holdUntil = 0,
    checkedClock = -1;
  const buffers = new Map();
  const loading = new Map();
  // Тихая дорожка хранит позицию, пока её целиком перекрывает боевая.
  const calm = { source: null, offset: 0 },
    combat = { source: null, offset: 0 };
  try {
    enabled = localStorage.getItem('dune-music') === 'on';
  } catch {}

  function label() {
    button.textContent = enabled ? '♫ Музыка вкл.' : '♫ Музыка выкл.';
    button.setAttribute('aria-pressed', String(enabled));
  }
  function reset() {
    checkedClock = -1;
    holdUntil = 0;
  }
  function load(name) {
    if (buffers.has(name) || loading.has(name)) return;
    const request = fetch(new URL('./assets/' + name + '.m4a', import.meta.url))
      .then((res) => {
        if (!res.ok) throw Error(String(res.status));
        return res.arrayBuffer();
      })
      .then((bytes) => context.decodeAudioData(bytes))
      .then((buffer) => {
        buffers.set(name, buffer);
        loading.delete(name);
      })
      .catch(() => {
        // При обрыве связи действующая дорожка продолжает играть.
        setTimeout(() => loading.delete(name), 8000);
      });
    loading.set(name, request);
  }
  function start(deck, name, loop) {
    const buffer = buffers.get(name);
    if (deck.source || !buffer) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.connect(deck.gain);
    deck.source = source;
    deck.started = context.currentTime;
    source.onended = () => {
      source.disconnect();
      if (deck.source !== source) return;
      deck.source = null;
      deck.offset = 0;
      if (!loop) {
        buffers.delete(name);
        next = (next + 1) % quiet.length;
      }
    };
    source.start(0, deck.offset % buffer.duration);
  }
  function stop(deck, remember) {
    const source = deck.source;
    if (!source) return;
    deck.offset = remember
      ? (deck.offset + context.currentTime - deck.started) % source.buffer.duration
      : 0;
    deck.source = null;
    source.onended = null;
    source.stop();
    source.disconnect();
  }
  function wake() {
    if (!enabled || document.hidden || !Context) return;
    if (!context) {
      context = new Context();
      for (const deck of [calm, combat]) {
        deck.gain = context.createGain();
        deck.gain.gain.value = 0;
        deck.gain.connect(context.destination);
      }
    }
    if (context.state !== 'running') void context.resume().catch(() => {});
    load(quiet[next]);
  }
  function volume(deck, value, time) {
    if (deck.volume === value) return;
    deck.volume = value;
    deck.gain.gain.setTargetAtTime(value, time, 0.035);
  }
  function frame(world, now) {
    if (!enabled || !context || document.hidden || context.state !== 'running') return;
    const time = context.currentTime;
    const dt = Math.min(0.2, Math.max(0, time - lastTime));
    lastTime = time;
    if (world?.status === 'playing' && world.clock !== checkedClock) {
      checkedClock = world.clock;
      if (audibleCombat(world)) holdUntil = now + 8500;
    }
    const danger = world?.status === 'playing' && now < holdUntil;
    load(quiet[next]);
    if (buffers.has(quiet[next]) || danger) load(battle);
    if (danger) start(combat, battle, true);
    if (blend < 1 || !danger) start(calm, quiet[next], false);
    if (danger && combat.source) blend = Math.min(1, blend + dt / 1.8);
    else if (!danger && calm.source) blend = Math.max(0, blend - dt / 6);
    if (blend === 1 && danger) stop(calm, true);
    if (blend === 0 && !danger) stop(combat, false);
    let edge = 1;
    if (calm.source) {
      const position = calm.offset + time - calm.started;
      const remaining = calm.source.buffer.duration - position;
      if (remaining < 6) load(quiet[(next + 1) % quiet.length]);
      edge = Math.max(0, Math.min(1, position / 0.7, remaining / 0.95));
    }
    volume(calm, 0.59 * edge * Math.cos((blend * Math.PI) / 2), time);
    volume(combat, 0.59 * Math.sin((blend * Math.PI) / 2), time);
  }
  button.onclick = () => {
    enabled = !enabled;
    try {
      localStorage.setItem('dune-music', enabled ? 'on' : 'off');
    } catch {}
    label();
    if (enabled) wake();
    else if (context) void context.suspend().catch(() => {});
  };
  const unlock = (ev) => {
    if (ev.target !== button && context?.state !== 'running') wake();
  };
  document.addEventListener('pointerdown', unlock);
  document.addEventListener('keydown', unlock);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (context) void context.suspend().catch(() => {});
    } else if (context) wake();
  });
  label();
  button.disabled = !Context;
  return { frame, reset };
}
