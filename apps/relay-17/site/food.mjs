import { items } from './items.mjs';

export const shelfLife = (key) => (items[key]?.shelfDays ?? 0) * 1440;

// Смещение срока годности равно времени порчи, сэкономленному холодильником.
// Потерянное охлаждение интегрируется по полным отключениям и одному неполному.
function gridLoss(minute, grid) {
  if (!grid || minute <= grid.first) return 0;
  const elapsed = minute - grid.first;
  const lost = (t) => t - Math.min(t, 60) * (1 - Math.min(t, 60) / 120);
  return (
    0.75 *
    (Math.floor(elapsed / grid.period) * lost(grid.duration) +
      lost(Math.min(elapsed % grid.period, grid.duration)))
  );
}

export function coldStorageOffset(state, minute, start, grid) {
  const duration = minute - (state?.since ?? start);
  const cooling = 0.75;
  if (state?.powered !== false)
    return (
      (state?.offset ?? 0) +
      duration * cooling -
      (gridLoss(minute, grid) - gridLoss(state?.since ?? start, grid))
    );
  const warmup = 60;
  const t = Math.min(duration, warmup);
  const prior = state.warmMinutes ?? 0;
  const remaining = Math.min(t, warmup - prior);
  return state.offset + cooling * remaining * (1 - (prior + remaining / 2) / warmup);
}

export function freshness(key, expires, minute) {
  return Math.max(0, Math.min(100, Math.round((100 * (expires - minute)) / shelfLife(key))));
}

// Еда без отдельной даты относится к исходным запасам персонажа.
export function nextExpiry(game, key) {
  const dates = game.player.foodDates[key] ?? [];
  const baseline = game.player.freshSince + shelfLife(key);
  return dates.length && (dates.length >= game.inventory[key] || dates[0] < baseline)
    ? dates[0]
    : baseline;
}

export function storePortion(game, key, expires) {
  const dates = (game.player.foodDates[key] ??= []);
  dates.push(expires);
  dates.sort((a, b) => a - b);
}

export function takePortion(game, key) {
  if (!shelfLife(key)) return undefined;
  const expiry = nextExpiry(game, key);
  const dates = game.player.foodDates[key];
  if (dates?.[0] === expiry) dates.shift();
  return expiry;
}

export function conditionLabel(key, expires, minute) {
  const percent = freshness(key, expires, minute);
  return percent < 35 ? `Свежесть ${percent}% · риск отравления` : `Свежесть ${percent}%`;
}
