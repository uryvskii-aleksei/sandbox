import { items } from './items.mjs';

export const shelfLife = (key) => (items[key]?.shelfDays ?? 0) * 1440;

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
