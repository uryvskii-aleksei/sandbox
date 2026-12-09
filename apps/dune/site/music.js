export function initMusic(button) {
  const track = new Audio();
  track.loop = true;
  track.preload = 'none';
  track.volume = 0.57;
  let enabled = false,
    attempt = 0;
  try {
    enabled = localStorage.getItem('dune-music') === 'on';
  } catch {}
  function label() {
    button.textContent = enabled ? '♫ Музыка вкл.' : '♫ Музыка выкл.';
    button.setAttribute('aria-pressed', String(enabled));
  }
  async function update() {
    const revision = ++attempt;
    if (!enabled || document.hidden) {
      track.pause();
      return;
    }
    if (!track.src) track.src = new URL('./assets/before-sunrise.m4a', import.meta.url).href;
    try {
      await track.play();
    } catch (error) {
      if (revision !== attempt || error.name === 'NotAllowedError') return;
      if (error.name !== 'AbortError') {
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
  const unlock = (ev) => {
    if (enabled && ev.target !== button && track.paused) void update();
  };
  document.addEventListener('pointerdown', unlock);
  document.addEventListener('keydown', unlock);
  document.addEventListener('visibilitychange', () => {
    if (track.src) void update();
  });
  label();
}
