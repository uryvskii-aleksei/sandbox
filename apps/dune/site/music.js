// Оригинальная тема: низкий бурдон, ответ струнных и редкий удар мембраны.
export function initMusic(button) {
  let context,
    master,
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
  function note(time, hz, length, level, type, end = hz) {
    const osc = context.createOscillator(),
      gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, time);
    if (end !== hz) osc.frequency.exponentialRampToValueAtTime(end, time + length);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(level, time + Math.min(0.18, length / 5));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
    osc.connect(gain);
    gain.connect(master);
    osc.start(time);
    osc.stop(time + length + 0.02);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }
  const melody = [0, 3, 5, 1, 0, 7, 5, 3, 8, 7, 3, 1, 5, 3, 1, -2];
  function schedule() {
    if (!enabled || document.hidden || context.state !== 'running') return;
    next = Math.max(next, context.currentTime + 0.02);
    while (next < context.currentTime + 0.32) {
      const bar = Math.floor(beat / 8),
        root = [73.42, 73.42, 65.41, 82.41][Math.floor(bar / 2) % 4];
      if (beat % 8 === 0) {
        note(next, root, 3.55, 0.26, 'sine');
        note(next, root * 1.5, 3.2, 0.085, 'triangle');
      }
      if (beat % 4 === 0 || beat % 16 === 11) note(next, 95, 0.19, 0.22, 'sine', 40);
      if ([1, 4, 7].includes(beat % 8))
        note(
          next,
          root * 2 * 2 ** (melody[(bar * 3 + (beat % 8)) % melody.length] / 12),
          0.75,
          0.17,
          'triangle',
        );
      beat++;
      next += 0.48;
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
      if (!master) {
        master = context.createGain();
        master.gain.value = 0.16;
        master.connect(context.destination);
      }
      await context.resume();
      if (rev !== revision) return;
      next = context.currentTime + 0.04;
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
