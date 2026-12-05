import { canApproach, distance } from './navigation.mjs';
import { weatherAt, snowOnTile } from './weather.mjs';
import { items } from './items.mjs';
import { daylightAt } from './daylight.mjs';
import { interiorAt, size, terrain, visible } from './world.mjs';

export const maxCampfires = 64;
export const campFuelSeconds = 75;
export const cookSeconds = 6;
export const outdoor = (point) => !interiorAt(point);

export const rainAt = (minute, seed = 0) => weatherAt(minute, seed).kind === 'rain';
export const allFires = (game) => [...game.campfires, game.stove];

export const fireLit = (fire, elapsed) => fire.until > elapsed;
export const fuelItem = ({ boards, log, sticks }) =>
  sticks ? 'sticks' : boards ? 'boards' : log ? 'log' : null;
export const fuelDuration = (key) => (key === 'sticks' ? 25 : campFuelSeconds);

export function advanceExposure(game, delta, minute) {
  const { player, vehicle, equipment } = game;
  const surface = terrain(Math.floor(player.x), Math.floor(player.y));
  const sheltered = Boolean(vehicle) || ['clinic', 'shop', 'store', 'house'].includes(surface);
  const weather = weatherAt(minute, game.weatherSeed);
  const wetOutside =
    !sheltered &&
    (weather.kind === 'rain' || weather.kind === 'blizzard' || weather.kind === 'snow');
  const coat = items[equipment.coat];
  const fire = allFires(game).some(
    (f) =>
      fireLit(f, game.elapsed) &&
      distance(f, player) < 2.5 &&
      visible(player, f, 0, game.sightBlocked),
  );
  const night = daylightAt(minute).darkness;
  const wetRate = wetOutside ? 1.7 * (1 - coat.waterproof) : -0.3;
  player.wetness = Math.min(
    100,
    Math.max(0, player.wetness + delta * (wetRate - (fire ? 3.2 : sheltered ? 0.7 : 0))),
  );
  const chill =
    Math.max(0, 4 - weather.temperature) * 0.085 +
    (weather.kind === 'blizzard' ? 0.6 : weather.kind === 'wind' ? 0.23 : 0);
  const cooling = night * 0.86 + player.wetness * 0.012 + chill;
  const insulation =
    coat.insulation * (1 - player.wetness / 170) + items[equipment.under].insulation;
  const rate = fire ? 3 : sheltered ? 0.85 : 0.42 - cooling * (1 - insulation);
  player.warmth = Math.min(100, Math.max(0, player.warmth + delta * rate));
}
export const cookedItems = {
  rawMeat: 'cookedMeat',
  untreatedWater: 'water',
  med: 'sterileBandage',
  snowPot: 'meltPot',
  meltPot: 'boiledPot',
};
export const cookLabels = {
  snowPot: 'Растопить снег в котелке',
  meltPot: 'Прокипятить талую воду',
  rawMeat: 'Пожарить мясо',
  untreatedWater: 'Вскипятить воду',
  med: 'Прокипятить бинт · бинт и чистая вода',
};

const shore = ({ x, y }) => {
  if (x < 1 || y < 1 || x >= size.width - 1 || y >= size.height - 1) return false;
  if (terrain(x, y) === 'water') return false;
  return [terrain(x - 1, y), terrain(x + 1, y), terrain(x, y - 1), terrain(x, y + 1)].includes(
    'water',
  );
};

export function waterStands(point, blocked) {
  const x = Math.floor(point.x);
  const y = Math.floor(point.y);
  if (shore({ x, y })) return blocked(x + 0.5, y + 0.5) ? [] : [{ x: x + 0.5, y: y + 0.5 }];
  if (x < 0 || y < 0 || x >= size.width || y >= size.height || terrain(x, y) !== 'water') return [];
  const stands = [];
  for (let row = y - 4; row <= y + 4; row++) {
    for (let col = x - 2; col <= x + 2; col++) {
      if (shore({ x: col, y: row }) && !blocked(col + 0.5, row + 0.5))
        stands.push({ x: col + 0.5, y: row + 0.5 });
    }
  }
  return stands;
}

export const makeBedroll = (x, y) => ({ kind: 'bedroll', name: 'Спальник', x, y });

export function canLayBedroll(game, spot) {
  return (
    !game.blocked(spot.x, spot.y, 0.43) &&
    game.campfires.every((f) => distance(f, spot) >= 0.8) &&
    game.bedrolls.every((b) => distance(b, spot) >= 1)
  );
}

export function fireCommands(game, fire) {
  const lit = fireLit(fire, game.elapsed);
  const fuel = fuelItem(game.inventory);
  const rack = fire.garment
    ? [
        {
          id: 'coat-take',
          label:
            'Надеть с сушилки · ' +
            items[fire.garment.key].label +
            ' · намокание ' +
            Math.ceil(fire.garment.wetness) +
            '%',
        },
      ]
    : game.equipment.coat !== 'noCoat' && lit
      ? [{ id: 'coat-hang', label: 'Снять куртку и повесить сушиться' }]
      : [];
  if (!lit)
    return [
      {
        id: 'fire-light',
        label: fire.stove
          ? 'Растопить печь · топливо и зажигалка'
          : 'Разжечь снова · топливо и зажигалка',
        disabled: !fuel || !game.inventory.lighter,
      },
      ...rack,
    ];
  const commands = [
    {
      id: 'fire-fuel',
      label: 'Подложить дрова',
      disabled: !fuel || fire.until - game.elapsed > campFuelSeconds,
    },
  ];
  commands.push(...rack);
  if (fire.job) {
    commands.push({ id: 'fire-wait', label: 'Готовится…', disabled: true });
  } else {
    for (const [key, label] of Object.entries(cookLabels))
      commands.push({
        id: key,
        label,
        disabled: !game.inventory[key] || (key === 'med' && !game.inventory.water),
      });
  }
  if (game.inventory.bedroll)
    commands.push({ id: 'bedroll-by-fire', label: 'Разложить спальник у костра' });
  commands.push({ id: 'fire-out', label: 'Потушить костёр' });
  return commands;
}

export function groundCommands(game, point, minute) {
  if (game.vehicle || game.sleep || game.player.climb) return [];
  const bottle = game.inventory.bottle;
  const shoreOptions = waterStands(point, game.blocked);
  const commands = [];
  if (game.inventory.bedroll && canLayBedroll(game, point))
    commands.push({ id: 'bedroll-lay', label: 'Разложить спальник здесь' });
  if (shoreOptions.length)
    commands.push({
      id: 'collect-river',
      label: bottle ? 'Набрать воду из реки' : 'Набрать воду · нужна пустая бутылка',
      disabled: !bottle,
    });
  if (outdoor(point) && !game.blocked(point.x, point.y)) {
    if (snowOnTile(weatherAt(minute, game.weatherSeed).snowDepth, point.x, point.y))
      commands.push({
        id: 'collect-snow',
        label: game.inventory.pot ? 'Набрать снег в котелок' : 'Набрать снег · нужен котелок',
        disabled: !game.inventory.pot,
      });
    if (rainAt(minute, game.weatherSeed))
      commands.push({
        id: 'collect-rain',
        label: bottle ? 'Собрать дождевую воду' : 'Собрать дождь · нужна пустая бутылка',
        disabled: !bottle,
      });
    const ready = game.inventory.lighter && fuelItem(game.inventory);
    commands.push({
      id: 'fire-build',
      label: ready ? 'Развести костёр' : 'Развести костёр · нужны зажигалка и дрова',
      disabled: !ready,
    });
  }
  if (
    !game.blocked(point.x, point.y) &&
    game.caches.length < 48 &&
    !game.caches.some((c) => distance(c, point) < 1)
  )
    commands.push({
      id: 'cache-build',
      label: 'Устроить тайник · 2 доски',
      disabled: game.inventory.boards < 2,
    });
  return commands;
}

export function canBuildFire(game, target) {
  return (
    outdoor(target) &&
    !game.blocked(target.x, target.y, 0.34) &&
    distance(game.player, target) >= 0.36 &&
    canApproach(game.player, target, game.blocked) &&
    !game.bedrolls.some((b) => distance(b, target) < 0.8) &&
    !game.campfires.some((fire) => distance(fire, target) < 0.8)
  );
}

export const rabbitSpots = [
  [4.5, 12.5],
  [24.5, 12.5],
  [35.5, 21.5],
  [22.5, 32.5],
  [48.5, 34.5],
  [61.5, 38.5],
  [86.5, 75.5],
  [116.5, 92.5],
  [165.5, 133.5],
  [204.5, 78.5],
  [234.5, 154.5],
  [268.5, 190.5],
  [316.5, 98.5],
  [348.5, 235.5],
];

export function makeWildlife() {
  return rabbitSpots.map(([x, y], index) => ({
    x,
    y,
    index,
    kind: 'rabbit',
    name: 'Кролик',
    returnAt: 0,
  }));
}
