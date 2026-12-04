const protectedCodes = [
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyE',
  'KeyF',
  'KeyI',
  'KeyH',
  'KeyM',
  'KeyR',
  'ArrowLeft',
  'ArrowRight',
  'F4',
  'F5',
  ...Array.from({ length: 9 }, (_, i) => 'Digit' + (i + 1)),
];

export function browserShortcut(event) {
  if (event.code === 'F5') return true;
  if (event.altKey && ['F4', 'ArrowLeft', 'ArrowRight'].includes(event.code)) return true;
  return (event.ctrlKey || event.metaKey) && protectedCodes.includes(event.code);
}

export function installFullscreen(button, scene, notify) {
  const root = document.documentElement;
  button.hidden = !document.fullscreenEnabled;
  let requested = false;
  let denied = false;
  function syncKeyboard() {
    const capture =
      document.fullscreenElement === root &&
      document.activeElement === scene &&
      document.hasFocus() &&
      !document.hidden;
    if (!navigator.keyboard?.lock || capture === requested) return;
    requested = capture;
    if (!capture) {
      navigator.keyboard.unlock();
    } else if (!denied) {
      navigator.keyboard.lock(protectedCodes).catch(() => {
        if (!requested || !document.fullscreenElement) return;
        denied = true;
        notify('Браузер сохранил свои сочетания клавиш. Для скрытности нажмите C, для бега — R.');
      });
    }
  }
  document.addEventListener('fullscreenchange', () => {
    const active = document.fullscreenElement === root;
    const label = active ? 'Выйти из полного экрана (F8)' : 'На весь экран (F8)';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(active));
    if (!active) denied = false;
    syncKeyboard();
  });
  document.addEventListener('focusin', syncKeyboard);
  document.addEventListener('focusout', () => queueMicrotask(syncKeyboard));
  document.addEventListener('visibilitychange', syncKeyboard);
  window.addEventListener('blur', syncKeyboard);
  window.addEventListener('focus', syncKeyboard);
  async function toggle() {
    if (button.hidden) return;
    try {
      if (document.fullscreenElement === root) await document.exitFullscreen();
      else {
        scene.focus({ preventScroll: true });
        await root.requestFullscreen();
      }
    } catch {
      notify('Браузер отклонил переключение полного экрана.');
    }
  }
  button.addEventListener('click', toggle);
  return toggle;
}
