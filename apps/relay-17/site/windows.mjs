import { barricadeCommands, barricadeHits, openingSide } from './openings.mjs';

export { canUseOpening as canUseWindow, openingSide as windowSide } from './openings.mjs';

const closed = Object.freeze({ mode: 'closed', rattleAt: 0 });

export function windowState(game, window) {
  return game.windows.get(window) || closed;
}

export function windowIsTransparent(game, window, x, y) {
  const offset = window.axis === 'x' ? x - window.x : y - window.y;
  return Math.abs(offset) < 0.34 && !game.curtains.has(window) && !barricadeHits(game, window);
}

export function windowCommands(game, window) {
  const pane = windowState(game, window);
  const extras = barricadeCommands(game, window);
  if (openingSide(game.player, window) === Number(window.back)) {
    extras.unshift(
      game.curtains.has(window)
        ? { id: 'curtain-open', label: 'Раздвинуть шторы' }
        : { id: 'curtain-close', label: 'Задёрнуть шторы' },
    );
  }
  if (barricadeHits(game, window)) return extras;
  if (pane.mode === 'closed') {
    return [
      { id: 'open', label: window.stuck ? 'Попробовать открыть окно' : 'Открыть окно' },
      { id: 'break', label: 'Разбить стекло' },
      ...extras,
    ];
  }
  if (pane.mode === 'broken') {
    return [
      { id: 'clear', label: 'Убрать осколки' },
      { id: 'climb', label: 'Перелезть через осколки' },
      ...extras,
    ];
  }

  const actions = [{ id: 'climb', label: 'Перелезть через окно' }];
  if (pane.mode === 'open') {
    actions.push({ id: 'close', label: 'Закрыть окно' }, { id: 'break', label: 'Разбить стекло' });
    if (pane.rattleAt) actions.push({ id: 'latch', label: 'Зафиксировать створку' });
  }
  return [...actions, ...extras];
}
