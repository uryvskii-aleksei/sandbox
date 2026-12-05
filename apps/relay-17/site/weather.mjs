import { districts, noise } from './region.mjs';

const dayLength = 1440;
const names = {
  clear: 'Ясно',
  fog: 'Туман',
  wind: 'Ветер',
  rain: 'Дождь',
  frost: 'Заморозки',
  snow: 'Снег',
  blizzard: 'Метель',
};

function roll(index, seed) {
  let n = Math.imul(index + 1, 1597334677) ^ Math.imul(seed + 17, 3812015801);
  n = Math.imul(n ^ (n >>> 16), 2246822507);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

export function seasonAt(minute) {
  const day = Math.floor(minute / dayLength) % 32;
  const winter = Math.min(1, Math.max(0, (day - 2) / 7), (32 - day) / 8);
  return { winter, label: day < 8 ? 'Осень' : day < 25 ? 'Зима' : 'Оттепель' };
}

export function weatherAt(minute, seed = 0) {
  const { winter, label: season } = seasonAt(minute);
  const slot = Math.floor(minute / 360);
  const start = (s) => s * 360 + 35 + Math.floor(roll(s + 170, seed) * 110);
  const front = minute >= start(slot) ? slot : slot - 1;
  const next = start(front + 1);
  const chance = roll(front + 89, seed);
  const hour = (minute % dayLength) / 60;
  const temperature = Math.round(
    8 - winter * 20 + Math.cos(((hour - 14) * Math.PI) / 12) * 4 + (chance - 0.5) * 5,
  );
  let kind = chance < 0.33 ? 'clear' : chance < 0.51 ? 'wind' : chance < 0.7 ? 'fog' : 'rain';
  if (kind === 'fog' && hour >= 11 && hour < 18) kind = 'clear';
  if (temperature <= 0 && kind === 'rain') kind = chance > 0.9 ? 'blizzard' : 'snow';
  if (temperature <= 0 && kind === 'clear') kind = 'frost';
  const clearing =
    Math.min(1, Math.max(0, (hour - 8) / 3)) * Math.min(1, Math.max(0, (20 - hour) / 2));
  const sight =
    kind === 'fog' ? 3.1 + clearing * 16 : kind === 'blizzard' ? 2.4 : kind === 'snow' ? 7 : 24;
  const snowDepth = Math.max(
    kind === 'snow' || kind === 'blizzard' ? 1 : 0,
    Math.round(winter * 4),
  );
  return {
    kind,
    label: names[kind],
    season,
    temperature,
    sight,
    snowDepth,
    next,
  };
}

export const snowOnTile = (depth, x, y) =>
  depth > 0 && (depth === 4 || noise(Math.floor(x), Math.floor(y), 92) < depth / 4);

const circuits = [{ x: 25, y: 17, label: 'Пост 17' }, ...districts];
const circuitOf = (point) => {
  let best = 0;
  let nearest = Infinity;
  for (let i = 0; i < circuits.length; i++) {
    const d = (circuits[i].x - point.x) ** 2 + (circuits[i].y - point.y) ** 2;
    if (d < nearest) {
      best = i;
      nearest = d;
    }
  }
  return best;
};

export function gridSchedule(point, seed = 0, since = 0) {
  const id = circuitOf(point);
  const first = 2880 + Math.floor(roll(id + 390, seed) * 2600);
  const period = 4320;
  return {
    district: circuits[id].label,
    first: first + Math.max(0, Math.ceil((since - first) / period)) * period,
    period,
    duration: 180 + Math.floor(roll(id + 570, seed) * 180),
  };
}

export function gridAt(grid, minute) {
  const current = grid.first + Math.floor((minute - grid.first) / grid.period) * grid.period;
  const down = minute >= grid.first && minute < current + grid.duration;
  return {
    down,
    since: current,
    next: down ? current + grid.duration : Math.max(grid.first, current + grid.period),
  };
}

export const clockText = (minute) =>
  [Math.floor(minute / 60) % 24, Math.floor(minute % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');

export function radioBulletin(minute, seed, point, since = 0) {
  const current = weatherAt(minute, seed);
  const next = weatherAt(current.next, seed);
  const grid = gridSchedule(point, seed, since);
  const power = gridAt(grid, minute);
  const when = (time) => 'день ' + (Math.floor(time / dayLength) + 1) + ', ' + clockText(time);
  return (
    'Радио · ' +
    current.label +
    ', ' +
    current.temperature +
    ' °C. Около ' +
    clockText(current.next) +
    ' — ' +
    next.label.toLowerCase() +
    '. ' +
    grid.district +
    ' · ' +
    (power.down ? 'питание вернётся' : 'отключение') +
    ' (' +
    when(power.next) +
    ').'
  );
}
