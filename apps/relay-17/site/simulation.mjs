import {
  blocked as terrainBlocks,
  buildings,
  weatherVisibility,
  cutsToFell,
  directions,
  districts,
  furnitureBoards,
  isFurniture,
  looseItems,
  noise,
  size,
  spawn,
  shopAlarmAt,
  supplies,
  terrain,
  treesNear,
  visible,
  openingsNear,
  zombieSpawns,
} from './world.mjs';
import { snowOnTile, weatherAt, radioBulletin, gridAt, gridSchedule } from './weather.mjs';
import { stoveSpot } from './region.mjs';
import { indoorSpawn } from './spawn.mjs';
import { canApproach, distance, routeTo } from './navigation.mjs';
import {
  canUseCar,
  carDistance,
  carStances,
  drive,
  makeVehicles,
  worldCollision,
} from './vehicles.mjs';
import { windowCommands, windowIsTransparent, windowState } from './windows.mjs';
import {
  barricadeHits,
  doorBlocks,
  doorCommands,
  doorState,
  canUseOpening,
  isOpening,
  maxBoardHits,
  openingSide,
} from './openings.mjs';
import { advanceHordes, followHorde, makeHordes } from './hordes.mjs';

import {
  storeWetCoat,
  takeWetCoat,
  bagCapacity,
  bagUsed,
  craftBlock,
  defaultHotbar,
  items,
  pickup,
  recipes,
} from './items.mjs';
import { addWound, advanceWounds, canTreat, treatWound, woundEffects } from './wounds.mjs';
import {
  braceDoor,
  bracePosition,
  furnitureBlocks,
  furnitureMoveError,
  originalFurniture,
  roomFurniture,
} from './furniture.mjs';
import {
  fuelDuration,
  advanceExposure,
  allFires,
  canBuildFire,
  canLayBedroll,
  makeBedroll,
  cookedItems,
  cookLabels,
  cookSeconds,
  fireCommands,
  fireLit,
  fuelItem,
  makeWildlife,
  maxCampfires,
  outdoor,
  rabbitSpots,
  rainAt,
  waterStands,
} from './camp.mjs';

import { coldStorageOffset, freshness, shelfLife, storePortion, takePortion } from './food.mjs';

export { items } from './items.mjs';

export const startMinute = 18 * 60 + 42;
const worldMinutesPerSecond = 1.12;
export const maxSleepMinutes = 6 * 60;
export const deathCauses = {
  bite: 'Укус зомби',
  attack: 'Нападение зомби',
  glass: 'Порез осколками стекла',
  hunger: 'Голод',
  thirst: 'Жажда',
  cold: 'Переохлаждение',
  deprivation: 'Голод и жажда',
  bleeding: 'Кровопотеря',
  inflammation: 'Инфекция раны',
  infection: 'Зомби-инфекция',
};

export function createGame({ random = Math.random } = {}) {
  const vehicles = makeVehicles();
  const obstacle = (transparent, ignore) => (x, y, radius) =>
    terrainBlocks(
      x,
      y,
      radius,
      transparent,
      (prop) => prop === ignore || game.brokenFurniture.has(prop) || game.movedFurniture.has(prop),
    ) || furnitureBlocks(game, x, y, radius, ignore);
  const movementObstacle = worldCollision(vehicles, obstacle(undefined));
  const sightObstacle = worldCollision(
    vehicles,
    obstacle((window, x, y) => windowIsTransparent(game, window, x, y)),
  );
  const game = {
    random,
    phase: 'ready',
    elapsed: 0,
    nextArrival: 150,
    retiredKills: 0,
    sleep: null,
    sleepMinutes: 0,
    deathCause: null,
    crouching: false,
    player: {
      ...spawn,
      health: 100,
      stamina: 100,
      warmth: 85,
      fatigue: 0,
      foodDates: {},
      wetCoats: {},
      hotbar: [...defaultHotbar],
      freshSince: startMinute,
      foodPoisoned: false,
      wetness: 0,
      food: 83,
      water: 76,
      moving: false,
      heading: 1,
      swing: 0,
      hit: 0,
      attackedAt: -Infinity,
      bleeding: 0,
      wounds: [],
      infection: null,
      turned: false,
      climb: null,
    },
    inventory: Object.fromEntries(
      Object.keys(items).map((key) => [key, Number(['water', 'food', 'med', 'bat'].includes(key))]),
    ),
    equipment: {
      flashlight: false,
      gloves: false,
      pack: 'satchel',
      coat: 'scoutcoat',
      under: 'shirt',
      weapon: 'bat',
    },
    pickups: new Set(looseItems),
    alarms: [],
    shopAlarms: new Map(),
    opened: new Set(),
    containerItems: new Map(),
    containerDates: new Map(),
    containerCoats: new Map(),
    fridgePower: new Map(),
    searchTarget: null,
    searchSerial: 0,
    windows: new Map(),
    curtains: new Set(),
    doors: new Map(),
    barricades: new Map(),
    treeCuts: new Map(),
    gatheredBranches: new Map(),
    brokenFurniture: new Set(),
    movedFurniture: new Map(),
    doorBraces: new Map(),
    movingFurniture: null,
    campfires: [],
    stove: {
      ...stoveSpot,
      kind: 'campfire',
      name: 'Печь лесничего',
      stove: true,
      until: 0,
      job: null,
    },
    weatherSeed: 0,
    gridSince: startMinute,
    pins: [],
    caches: [],
    bedrolls: [],
    wildlife: makeWildlife(),
    hordes: makeHordes(random),
    vehicles,
    vehicle: null,
    blocked: (x, y, radius = 0.2, except, ignore) =>
      (ignore ? worldCollision(vehicles, obstacle(undefined, ignore)) : movementObstacle)(
        x,
        y,
        radius,
        except,
      ) || Boolean(doorBlocks(game, x, y, radius)),
    sightBlocked: (x, y, radius, except) =>
      sightObstacle(x, y, radius, except) || Boolean(doorBlocks(game, x, y, radius)),
    sounds: [],
    zombies: zombieSpawns.map(([x, y], index) => makeZombie(x, y, index)),
    log: [{ time: startMinute, text: 'На посту тихо. Пока что.', kind: 'normal' }],
    flow: null,
    order: null,
  };
  for (const horde of game.hordes) {
    for (let i = 0; i < horde.count; i++) {
      const angle = i * 2.39996;
      const radius = i === 0 ? 0 : 0.4 + Math.sqrt(i) * 0.36;
      const formation = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
      let x = horde.anchor.x + formation.x;
      let y = horde.anchor.y + formation.y;
      if (game.blocked(x, y)) ({ x, y } = horde.anchor);
      game.zombies.push({ ...makeZombie(x, y, game.zombies.length), horde, formation });
    }
  }
  return game;
}

export function newShift(options) {
  const game = createGame(options);
  game.weatherSeed = Math.floor(game.random() * 65536);
  const room = buildings[Math.floor(game.random() * buildings.length)];
  const position = indoorSpawn(game, { x: room.x + room.w / 2, y: room.y + room.h / 2 });
  if (!position) throw new Error('Не найдено свободное помещение для новой смены.');
  Object.assign(game.player, position);
  const homeAlarm = shopAlarmAt(position.x, position.y);
  if (homeAlarm) game.shopAlarms.set(homeAlarm, 0);
  const district = districts.reduce((a, b) =>
    distance(a, position) < distance(b, position) ? a : b,
  );
  game.log[0].text = 'Начало смены · ' + (room.service ?? district.label);
  return game;
}

function replenish(game) {
  if (game.elapsed < game.nextArrival) return;
  game.nextArrival = game.elapsed + 150 + Math.floor(game.random() * 90);
  const dead = game.zombies.filter((zombie) => !zombie.health);
  if (dead.length < game.zombies.length * 0.55 || !dead.length || !game.hordes.length) return;
  const observers = [game.player, ...(game.companions ?? []).map((peer) => peer.player)];
  const unseen = (point) => observers.every((player) => distance(player, point) > 28);
  const entries = [
    { x: 1.5, y: 58.5 },
    { x: size.width - 2, y: 109.5 },
    { x: 185.5, y: 1.5 },
    { x: 68.5, y: size.height - 2 },
  ].filter((p) => unseen(p) && !game.blocked(p.x, p.y));
  if (!entries.length) return;
  const point = entries[Math.floor(game.random() * entries.length)];
  const horde = game.hordes.reduce((a, b) =>
    distance(a.anchor, point) < distance(b.anchor, point) ? a : b,
  );
  const candidates = dead.filter(unseen);
  for (let index = 0; index < 5 && candidates.length; index++) {
    const x = point.x + (index % 2) * 0.48;
    const y = point.y + Math.floor(index / 2) * 0.48;
    if (game.blocked(x, y)) continue;
    const zombie = candidates.pop();
    game.opened.delete(zombie);
    game.containerItems.delete(zombie);
    const slot = game.zombies.indexOf(zombie);
    game.zombies[slot] = {
      ...makeZombie(x, y, zombie.index),
      horde,
      formation: { x: x - point.x, y: y - point.y },
    };
    game.retiredKills++;
  }
}

function makeZombie(x, y, index) {
  return {
    x,
    y,
    index,
    health: 2,
    heading: [0, 3, 4, 1, 2, 7, 5, 6][index % 8],
    patrol: index % directions.length,
    moving: false,
    alerted: false,
    lastSeen: null,
    cooldown: 0,
    recoil: 0,
  };
}

const pocketLoot = ['rags', 'bottle', 'med', 'nails', 'lighter', 'charcoal'];
const clothingLoot = ['gloves', 'scoutcoat', 'sweater'];
export function prepareCorpse(zombie) {
  const { x, y, index } = zombie;
  const common = pocketLoot[Math.floor(noise(x, y, index) * pocketLoot.length)];
  const clothing = clothingLoot[Math.floor(noise(y, x, index + 71) * clothingLoot.length)];
  Object.assign(zombie, {
    kind: 'corpse',
    name: 'Тело заражённого',
    items: { [common]: 1, ...(noise(x, y, index + 37) < 0.15 && { [clothing]: 1 }) },
    moving: false,
    climb: null,
  });
}

const limit = (value) => Math.max(0, Math.min(100, value));

function damagePlayer(game, amount, cause, flash = 0.52) {
  const { player } = game;
  if (amount <= 0 || player.health <= 0) return;
  player.health = limit(player.health - amount);
  player.hit = Math.max(player.hit, flash);
  if (!player.health) game.deathCause = cause;
}

function soundAt(game, { x, y }, radius, duration, kind, breach = false) {
  game.sounds.push({ x, y, radius, kind, breach, until: game.elapsed + duration });
  if (game.sounds.length > 12) game.sounds.shift();
}

function shatter(game, position) {
  soundAt(game, position, 12, 5, 'glass');
}

function layBedroll(game, spot) {
  if (game.vehicle || !game.inventory.bedroll) return;
  if (!spot || !canLayBedroll(game, spot) || !canApproach(game.player, spot, game.blocked)) {
    report(game, 'Для спальника нужен свободный участок рядом.');
    return;
  }
  game.inventory.bedroll--;
  game.bedrolls.push(makeBedroll(spot.x, spot.y));
  report(game, 'Спальник разложен. Нажмите E рядом с ним, чтобы лечь.', 'good');
}

function interactGround(game, target, action) {
  if (action === 'bedroll-lay') return layBedroll(game, target);
  const { player, inventory } = game;
  if (action === 'collect-snow') {
    if (
      inventory.pot &&
      snowOnTile(weatherAt(gameMinute(game), game.weatherSeed).snowDepth, target.x, target.y) &&
      outdoor(target) &&
      !game.blocked(target.x, target.y) &&
      canApproach(player, target, game.blocked)
    ) {
      inventory.pot--;
      inventory.snowPot++;
      report(game, 'Котелок наполнен снегом. Растопите его у огня.');
    }
    return;
  }
  if (action === 'cache-build') {
    if (
      game.caches.length < 48 &&
      inventory.boards >= 2 &&
      !game.blocked(target.x, target.y) &&
      canApproach(player, target, game.blocked) &&
      !game.caches.some((c) => distance(target, c) < 1)
    ) {
      inventory.boards -= 2;
      const cache = {
        kind: 'cache',
        name: 'Тайник',
        x: target.x,
        y: target.y,
        items: {},
        author: (game.actorName || 'Выживший').slice(0, 80),
        minute: gameMinute(game),
      };
      game.caches.push(cache);
      game.searchTarget = cache;
      game.searchSerial++;
      report(game, 'Тайник отмечен на карте.', 'good');
    }
    return;
  }
  if (action === 'collect-river' || action === 'collect-rain') {
    const available =
      action === 'collect-river'
        ? waterStands(target, game.blocked).some((stand) => distance(player, stand) <= 0.65)
        : rainAt(gameMinute(game), game.weatherSeed) &&
          outdoor(player) &&
          outdoor(target) &&
          canApproach(player, target, game.blocked);
    if (!available || !inventory.bottle) {
      report(game, 'Нужны пустая бутылка и доступ к воде.');
      return;
    }
    inventory.bottle--;
    inventory.untreatedWater++;
    report(game, 'Бутылка наполнена. Воду можно вскипятить у костра.', 'good');
    return;
  }
  if (action !== 'fire-build') return;
  const fuel = fuelItem(inventory);
  if (
    !inventory.lighter ||
    !fuel ||
    !canBuildFire(game, target) ||
    game.campfires.length >= maxCampfires
  ) {
    report(game, 'Для костра нужны свободное место под открытым небом, зажигалка и дрова.');
    return;
  }
  inventory[fuel]--;
  game.campfires.push({
    kind: 'campfire',
    name: 'Костёр',
    x: target.x,
    y: target.y,
    until: game.elapsed + fuelDuration(fuel),
    job: null,
  });
  report(game, 'Костёр разгорелся.', 'good');
}

function finishFireJob(game, fire, cooked) {
  const { key, expires } = fire.job;
  const result = cooked ? cookedItems[key] : key;
  const minute = gameMinute(game);
  const expiry =
    cooked && key === 'rawMeat' && expires !== undefined
      ? minute + (shelfLife(result) * freshness(key, expires, minute)) / 100
      : expires;
  leavePickup(game, result, fire, expiry);
  fire.job = null;
  if (key === 'snowPot' || key === 'meltPot') {
    if (distance(game.player, fire) < 8)
      report(
        game,
        (cooked ? 'Готово · ' : 'Огонь погас · ') + items[result].label + '. Заберите котелок.',
      );
    return;
  }
  if (key === 'med') {
    if (distance(game.player, fire) < 8)
      report(
        game,
        cooked ? 'Стерильный бинт готов. Заберите его у костра.' : 'У костра остался обычный бинт.',
      );
    return;
  }
  if (cooked && distance(game.player, fire) < 8)
    report(
      game,
      key === 'rawMeat'
        ? 'Мясо готово. Заберите его у костра.'
        : 'Вода вскипела. Заберите бутылку у костра.',
      'good',
    );
}

function interactFire(game, fire, action) {
  if (!fireCommands(game, fire).some(({ id, disabled }) => id === action && !disabled)) return;
  if (action === 'coat-hang' || action === 'coat-take') {
    const previous = game.equipment.coat;
    const hanging = fire.garment;
    fire.garment = previous === 'noCoat' ? null : { key: previous, wetness: game.player.wetness };
    game.equipment.coat = hanging?.key ?? 'noCoat';
    game.player.wetness = hanging?.wetness ?? 0;
    report(game, hanging ? 'Куртка с сушилки надета.' : 'Куртка висит у огня.');
    return;
  }
  if (action === 'bedroll-by-fire') {
    const near = [game.player];
    for (let i = 0; i < 8; i++)
      near.push({
        x: fire.x + Math.cos((i * Math.PI) / 4) * 1.15,
        y: fire.y + Math.sin((i * Math.PI) / 4) * 1.15,
      });
    layBedroll(
      game,
      near.find((p) => canLayBedroll(game, p) && canApproach(game.player, p, game.blocked)),
    );
    return;
  }
  if (action === 'fire-light' || action === 'fire-fuel') {
    const fuel = fuelItem(game.inventory);
    game.inventory[fuel]--;
    fire.until = Math.max(fire.until, game.elapsed) + fuelDuration(fuel);
    report(
      game,
      action === 'fire-light'
        ? fire.stove
          ? 'Печь растоплена.'
          : 'Костёр разгорелся.'
        : 'Дрова подложены.',
    );
  } else if (action === 'fire-out') {
    fire.until = game.elapsed;
    if (fire.job) finishFireJob(game, fire, false);
    report(game, 'Костёр потушен.');
  } else {
    const expires = takePortion(game, action);
    game.inventory[action]--;
    if (action === 'med') {
      game.inventory.water--;
      game.inventory.bottle++;
    }
    fire.job = { key: action, readyAt: game.elapsed + cookSeconds, expires };
    report(
      game,
      action === 'med'
        ? 'Бинт кипятится. Пустая бутылка в рюкзаке.'
        : action === 'rawMeat'
          ? 'Мясо жарится.'
          : 'Вода греется.',
    );
  }
}

export function huntCommand(game) {
  const equipped = game.equipment.weapon === 'huntingBow';
  return {
    id: 'hunt',
    label: equipped
      ? game.inventory.arrows
        ? 'Охотиться'
        : 'Охотиться · нужны стрелы'
      : 'Охотиться · возьмите лук в руки',
    disabled: !equipped || !game.inventory.arrows,
  };
}

function shoot(game, animal) {
  const { player, inventory, elapsed } = game;
  const weapon = items[game.equipment.weapon]?.ranged;
  if (
    !weapon ||
    (animal && game.equipment.weapon !== 'huntingBow') ||
    game.phase !== 'playing' ||
    game.vehicle ||
    game.sleep ||
    player.climb ||
    player.swing > 0 ||
    player.stamina < weapon.cost
  )
    return;
  if (!inventory[weapon.ammo]) {
    report(
      game,
      weapon.ammo === 'arrows' ? 'Нет стрел.' : `Нужны боеприпасы · ${items[weapon.ammo].label}.`,
    );
    return;
  }
  const canHit = (target) =>
    distance(player, target) <=
      Math.min(
        weapon.range,
        weatherVisibility(player, target, weatherAt(gameMinute(game), game.weatherSeed).sight),
      ) && visible(player, target, 0, game.blocked);
  const target = animal
    ? game.wildlife.includes(animal) && !animal.returnAt && canHit(animal)
      ? animal
      : null
    : game.zombies
        .filter(
          (enemy) => enemy.health && canHit(enemy) && inFront(player, enemy, Math.cos(Math.PI / 8)),
        )
        .sort((a, b) => distance(player, a) - distance(player, b))[0];
  if (animal && !target) {
    report(game, 'Цель слишком далеко или за препятствием.');
    return;
  }
  const rounds = Math.min(inventory[weapon.ammo], weapon.burst ?? 1);
  player.stamina -= weapon.cost;
  player.swing = weapon.cooldown;
  inventory[weapon.ammo] -= rounds;
  if (animal) turnActor(player, target.x - player.x, target.y - player.y);
  let impact = target;
  if (!impact) {
    const forward = lookDirection(player.heading);
    impact = { x: player.x, y: player.y };
    for (let step = 0.125; step <= weapon.range; step += 0.125) {
      const x = player.x + step * forward.x;
      const y = player.y + step * forward.y;
      if (game.blocked(x, y, 0)) break;
      impact = { x, y };
    }
  }
  game.shot = {
    from: { x: player.x, y: player.y },
    to: { x: impact.x, y: impact.y },
    until: elapsed + 0.18,
  };
  if (weapon.noise) soundAt(game, player, weapon.noise, 2.4, 'gunshot');
  else soundAt(game, impact, 4, 1.2, 'bow');
  if (!target) return;
  if (animal) {
    target.returnAt = elapsed + 105;
    leavePickup(game, 'rawMeat', target);
    report(game, 'Кролик добыт. Мясо осталось на земле.', 'good');
  } else {
    target.health = Math.max(
      0,
      target.health - weapon.power * rounds * woundEffects(player).hitPower,
    );
    target.recoil = 0.38;
    target.alerted = true;
    if (!target.health) {
      prepareCorpse(target);
      report(game, 'Заражённый повержен.', 'good');
    }
  }
}

function advanceWildlife(game, delta) {
  const { player, elapsed } = game;
  for (const rabbit of game.wildlife) {
    if (rabbit.returnAt > elapsed) continue;
    if (rabbit.returnAt) {
      const [x, y] = rabbitSpots[rabbit.index];
      if (distance(player, { x, y }) < 7 || game.blocked(x, y, 0.1)) continue;
      Object.assign(rabbit, { x, y, returnAt: 0 });
    }
    const reach = distance(player, rabbit);
    if (reach < 0.12 || reach > (game.crouching ? 1.6 : 4.2)) continue;
    const speed = (2.9 * delta) / reach;
    move(
      rabbit,
      (rabbit.x - player.x) * speed,
      (rabbit.y - player.y) * speed,
      (x, y) => !outdoor({ x, y }) || game.blocked(x, y, 0.1),
    );
  }
}

export function gameMinute(game) {
  return startMinute + Math.floor(game.elapsed * worldMinutesPerSecond + game.sleepMinutes);
}

export function markMap(game, point, label, author = game.actorName) {
  if (
    game.phase !== 'playing' ||
    !Number.isFinite(point?.x) ||
    !Number.isFinite(point?.y) ||
    point.x < 0 ||
    point.y < 0 ||
    point.x >= size.width ||
    point.y >= size.height ||
    typeof label !== 'string'
  )
    return;
  const title = label.trim().slice(0, 48);
  if (game.sendCommand) return game.sendCommand({ name: 'mark', point, key: title });
  const near = game.pins.findIndex((p) => distance(p, point) <= 1.5);
  if (!title) {
    if (near >= 0) game.pins.splice(near, 1);
    return;
  }
  const pin = {
    x: point.x,
    y: point.y,
    label: title,
    author: (author || 'Выживший').slice(0, 80),
    minute: gameMinute(game),
  };
  if (near >= 0) game.pins[near] = pin;
  else if (game.pins.length < 96) game.pins.push(pin);
  else report(game, 'Карта заполнена. Сотрите одну из старых меток.');
}

export function report(game, text, kind = 'normal') {
  if (game.log.at(-1)?.text === text) return;
  game.log.push({ time: gameMinute(game), text, kind });
  if (game.log.length > 5) game.log.shift();
}

export function nearby(game) {
  const { player, blocked } = game;
  if (game.vehicle) return game.vehicle;
  if (game.sleep) return game.sleep.bed;
  if (player.climb) return undefined;
  const corpses = game.zombies.filter((zombie) => zombie.kind === 'corpse');
  const reachable = [...supplies, ...game.caches, ...game.pickups, ...corpses].filter((target) =>
    canApproach(player, target, blocked),
  );
  reachable.push(
    ...openingsNear(player).filter((opening) => canUseOpening(player, opening, blocked)),
  );
  reachable.push(
    ...game.vehicles.filter(
      (car) => carDistance(car, player) < 1.1 && canUseCar(player, car, blocked),
    ),
  );
  reachable.push(
    ...game.bedrolls.filter((b) => canApproach(player, b, blocked)),
    ...allFires(game).filter((fire) => canApproach(player, fire, blocked)),
    ...roomFurniture(game, player).filter(
      (prop) =>
        prop.kind === 'bed' &&
        !braceDoor(game, originalFurniture(prop)) &&
        canApproach(player, prop, blocked),
    ),
  );
  if (reachable.length)
    return reachable.sort((a, b) => distance(player, a) - distance(player, b))[0];
  if (!game.inventory.axe) return undefined;
  return treesNear(player)
    .filter((tree) => treeCommand(game, tree) && canApproach(player, tree, blocked))
    .sort((a, b) => distance(player, a) - distance(player, b))[0];
}

const bedSleep = { id: 'bed-sleep', label: 'Спать' };
const bedWake = { id: 'bed-wake', label: 'Проснуться' };

function sleepCommand(game, bed) {
  return game.bedOccupied?.(bed) ? { label: 'Спальное место занято', disabled: true } : bedSleep;
}

export function bedrollCommands(game, bed) {
  if (game.sleep?.bed === bed) return [bedWake];
  const sleep = sleepCommand(game, bed);
  return [
    sleep,
    {
      id: 'bedroll-pack',
      label: 'Свернуть и убрать в рюкзак',
      disabled: Boolean(sleep.disabled || bagUsed(game) >= bagCapacity(game)),
    },
  ];
}

export function furnitureCommands(game, prop) {
  const original = originalFurniture(prop);
  if (game.brokenFurniture.has(original)) return [];
  if (game.sleep) return game.sleep.bed === prop ? [bedWake] : [];
  if (game.bedOccupied?.(prop)) return [sleepCommand(game, prop)];
  const brace = braceDoor(game, original);
  const transfer = { id: 'furniture-move', label: brace ? 'Отодвинуть мебель' : 'Передвинуть' };
  if (brace) return [transfer];
  const tool = game.inventory.axe || game.inventory.crowbar;
  const dismantle = {
    id: 'furniture-break',
    label: tool ? 'Разобрать на доски' : 'Разобрать · нужен топор или лом',
    disabled: !tool,
  };
  return prop.kind === 'bed'
    ? [sleepCommand(game, prop), transfer, dismantle]
    : [transfer, dismantle];
}

export function branchCommand(game, tree) {
  const today = Math.floor(gameMinute(game) / 1440);
  const disabled =
    game.gatheredBranches.get(tree) === today || game.treeCuts.get(tree) === cutsToFell;
  return {
    id: 'gather-branches',
    label: disabled ? 'Хворост уже собран' : 'Собрать хворост',
    disabled,
  };
}

export function treeCommand(game, tree) {
  const cuts = game.treeCuts.get(tree) ?? 0;
  if (cuts >= cutsToFell) return null;
  return {
    id: 'tree-chop',
    label: game.inventory.axe
      ? `Рубить дерево · ${cuts}/${cutsToFell}`
      : 'Рубить дерево · нужен топор',
    disabled: !game.inventory.axe,
  };
}

export function quickCommand(game, target, key = 'E') {
  if (key === 'F') {
    if (target?.kind === 'car') {
      if (game.vehicle === target) return { id: 'car-exit', label: 'Выйти из машины' };
      if (!target.glassBroken && !target.glassOpen)
        return { id: 'car-break', label: 'Разбить стекло' };
    }
    if (target?.kind === 'window' && !barricadeHits(game, target)) {
      const { mode } = windowState(game, target);
      if (mode === 'closed' || mode === 'open') return { id: 'break', label: 'Разбить стекло' };
    }
    return null;
  }
  if (target?.kind === 'window') {
    if (barricadeHits(game, target)) return { label: 'Окно заколочено' };
    const { mode } = windowState(game, target);
    if (mode === 'closed') {
      return { id: 'open', label: target.stuck ? 'Попробовать открыть окно' : 'Открыть окно' };
    }
    return {
      id: 'climb',
      label: mode === 'broken' ? 'Перелезть через осколки' : 'Перелезть через окно',
    };
  }
  if (target?.kind === 'door') {
    const { mode, locked } = doorState(game, target);
    if (game.doorBraces.has(target)) return { label: 'Дверь подпёрта мебелью' };
    if (barricadeHits(game, target)) return { label: 'Дверь заколочена' };
    if (mode === 'broken') return { label: 'Дверь выбита' };
    if (mode === 'open') return { id: 'door-close', label: 'Закрыть дверь' };
    return { id: 'door-open', label: locked ? 'Дверь заперта' : 'Открыть дверь' };
  }
  if (target?.kind === 'tree') return treeCommand(game, target);
  if (target?.kind === 'bed' || target?.kind === 'bedroll')
    return game.sleep ? bedWake : sleepCommand(game, target);
  if (target?.kind === 'campfire') {
    if (!fireLit(target, game.elapsed)) return fireCommands(game, target)[0];
    return {
      label: target.job ? cookLabels[target.job.key] + ' · в процессе' : 'Костёр · действия по ПКМ',
    };
  }
  if (target?.kind === 'car') {
    if (game.vehicle === target) {
      if (!target.durability) return { label: 'Двигатель сломан' };
      return target.running
        ? { id: 'car-stop', label: 'Заглушить двигатель' }
        : { id: 'car-start', label: 'Завести двигатель' };
    }
    if (target.doorOpen) return { id: 'car-enter', label: 'Сесть в машину' };
    if (target.glassBroken || target.glassOpen)
      return { id: 'car-enter', label: 'Забраться в салон' };
    return { id: 'car-open', label: target.locked ? 'Дверца заперта' : 'Открыть дверцу' };
  }
  return null;
}

export function quickInteract(game, key = 'E') {
  if (game.sendCommand) return game.sendCommand({ name: 'quick', key });
  if (game.phase !== 'playing' || game.player.climb) return;
  const target = nearby(game);
  const command = quickCommand(game, target, key);
  if (key === 'F' && !command) return;
  if (command && !command.id) {
    report(game, `${command.label}.`);
    return;
  }
  interact(game, target, command?.id);
}

export function interact(game, target = nearby(game), action) {
  if (game.sendCommand) return game.sendCommand({ name: 'interact', target, action });
  if (game.phase !== 'playing' || game.player.climb || (game.vehicle && game.vehicle !== target))
    return;
  if (game.sleep) {
    if (target === game.sleep.bed && action === 'bed-wake') wake(game, 'Вы проснулись.');
    return;
  }
  if (target?.kind === 'rabbit') {
    if (action === 'hunt') shoot(game, target);
    return;
  }
  if (target?.kind === 'ground' || target?.kind === 'river') {
    interactGround(game, target, action);
    return;
  }
  if (target?.kind === 'car') {
    if (game.vehicle === target || canUseCar(game.player, target, game.blocked))
      interactCar(game, target, action);
    else report(game, 'Подойдите ближе к машине.');
    return;
  }
  if (isOpening(target)) {
    if (!canUseOpening(game.player, target, game.blocked)) {
      report(game, 'Подойдите к проёму вплотную.');
    } else if (action === 'barricade' || action === 'unbar') {
      interactBarricade(game, target, action);
    } else if (target.kind === 'door') interactDoor(game, target, action);
    else interactWindow(game, target, action);
    return;
  }
  if (!target || !canApproach(game.player, target, game.blocked)) {
    report(game, 'Подойдите ближе к предмету.');
    return;
  }
  if (target.kind === 'tree') {
    if (action === 'gather-branches' && !branchCommand(game, target).disabled) {
      game.gatheredBranches.set(target, Math.floor(gameMinute(game) / 1440));
      leavePickup(game, 'sticks', game.player);
      report(game, 'Вы собрали хворост. Подберите его у ног.', 'good');
    } else if (!action || action === 'tree-chop') chopTree(game, target);
    return;
  }
  if (target.kind === 'bedroll') {
    if (!game.bedrolls.includes(target) || game.bedOccupied?.(target)) return;
    if (!action || action === 'bed-sleep') startSleep(game, target);
    else if (action === 'bedroll-pack' && bagUsed(game) < bagCapacity(game)) {
      game.bedrolls.splice(game.bedrolls.indexOf(target), 1);
      game.inventory.bedroll++;
      report(game, 'Спальник убран в рюкзак.', 'good');
    }
    return;
  }
  if (isFurniture(target)) {
    interactFurniture(game, target, action);
    return;
  }
  if (target.kind === 'campfire') {
    if (allFires(game).includes(target)) interactFire(game, target, action);
    return;
  }
  if (!target.items && target.kind !== 'pickup') return;
  if (target.kind === 'pickup') {
    if (bagUsed(game) >= bagCapacity(game)) {
      report(game, 'Рюкзак заполнен.');
      return;
    }
    if (!game.pickups.delete(target)) return;
    if (shelfLife(target.key))
      storePortion(game, target.key, target.expires ?? startMinute + shelfLife(target.key));
    storeWetCoat(game.player.wetCoats, target.key, target.wetness);
    game.inventory[target.key]++;
    report(game, `Подобран предмет. ${target.name}.`, 'good');
    return;
  }
  if (
    supplies.includes(target) ||
    game.caches.includes(target) ||
    (target.kind === 'corpse' && game.zombies.includes(target))
  ) {
    if (target.fridge && (action === 'fridge-on' || action === 'fridge-off')) {
      const powered = action === 'fridge-on';
      const prior = game.fridgePower.get(target);
      if (powered === (prior?.powered ?? true)) return;
      const since = gameMinute(game);
      const grid = fridgeGrid(game, target);
      const circuit = gridAt(grid, since);
      if (powered && circuit.down)
        return report(game, 'В районе нет электричества. Время включения передают по радио.');
      game.fridgePower.set(target, {
        warmMinutes: !powered && circuit.down ? Math.min(60, since - circuit.since) : 0,
        powered,
        since,
        offset: coldStorageOffset(prior, since, startMinute, grid),
      });
      report(
        game,
        powered ? 'Холодильник включён.' : 'Питание отключено. Холодильник постепенно согреется.',
      );
      return;
    }
    game.searchTarget = target;
    game.searchSerial++;
    game.order = null;
  }
}

export function containerContents(game, target) {
  return game.containerItems.get(target) ?? (game.opened.has(target) ? {} : target.items);
}

function storedPortions(game, target, key) {
  const dated = game.containerDates.get(target)?.[key];
  if (dated) return dated;
  const count = containerContents(game, target)[key] ?? 0;
  const original = target.items[key] ?? 0;
  return Array.from(
    { length: count },
    (_, i) =>
      startMinute +
      shelfLife(key) *
        (0.12 + 0.88 * noise(target.x, target.y, original - count + i + key.charCodeAt(0))),
  ).sort((a, b) => a - b);
}

function fridgeGrid(game, target) {
  return gridSchedule(target, game.weatherSeed, game.gridSince);
}

export function fridgeStatus(game, target) {
  const grid = fridgeGrid(game, target);
  return gridAt(grid, gameMinute(game)).down
    ? 'отключение в районе'
    : game.fridgePower.get(target)?.powered === false
      ? 'питание отключено'
      : 'охлаждает';
}

function storageOffset(game, target) {
  return target.fridge
    ? coldStorageOffset(
        game.fridgePower.get(target),
        gameMinute(game),
        startMinute,
        fridgeGrid(game, target),
      )
    : 0;
}

export function containerPortions(game, target, key) {
  const stored = storedPortions(game, target, key);
  if (!target.fridge) return stored;
  const offset = storageOffset(game, target);
  return stored.map((expiry) => expiry + offset);
}

export function transferItem(game, target, key, direction) {
  if (
    !target ||
    target !== game.searchTarget ||
    !Object.hasOwn(items, key) ||
    !['take', 'store'].includes(direction) ||
    (target.kind === 'corpse' && (direction !== 'take' || !game.zombies.includes(target))) ||
    game.phase !== 'playing' ||
    game.vehicle ||
    game.sleep ||
    game.player.climb ||
    !canApproach(game.player, target, game.blocked)
  )
    return false;
  const stock = { ...containerContents(game, target) };
  const take = direction === 'take';
  if (
    (take && (!stock[key] || bagUsed(game) >= bagCapacity(game))) ||
    (!take && !game.inventory[key])
  )
    return false;
  if (game.sendCommand) {
    game.sendCommand({ name: 'transfer', target, key, action: direction });
    return true;
  }
  if (shelfLife(key)) {
    const dates = game.containerDates.get(target) ?? {};
    const portions = [...storedPortions(game, target, key)];
    const offset = storageOffset(game, target);
    if (take) storePortion(game, key, portions.shift() + offset);
    else {
      portions.push(takePortion(game, key) - offset);
      portions.sort((a, b) => a - b);
    }
    if (portions.length) dates[key] = portions;
    else delete dates[key];
    if (Object.keys(dates).length) game.containerDates.set(target, dates);
    else game.containerDates.delete(target);
  }
  if (items[key].slot === 'coat') {
    const stockCoats = game.containerCoats.get(target) ?? {};
    const bagCoats = game.player.wetCoats;
    storeWetCoat(take ? bagCoats : stockCoats, key, takeWetCoat(take ? stockCoats : bagCoats, key));
    if (Object.keys(stockCoats).length) game.containerCoats.set(target, stockCoats);
    else game.containerCoats.delete(target);
  }
  game.inventory[key] += take ? 1 : -1;
  if (!game.inventory[key]) {
    if (items[key].gear) game.equipment[key] = false;
    if (game.equipment.weapon === key) game.equipment.weapon = null;
  }
  stock[key] = (stock[key] ?? 0) + (take ? -1 : 1);
  if (!stock[key]) delete stock[key];
  if (Object.keys(stock).length) {
    game.opened.delete(target);
    game.containerItems.set(target, stock);
  } else {
    game.opened.add(target);
    game.containerItems.delete(target);
  }
  return true;
}

function beginClimb(actor, window, duration, dirty = false) {
  const side = openingSide(actor, window);
  const from = { x: actor.x, y: actor.y };
  const stand = window.sides[side];
  const to = window.sides[1 - side];
  actor.climb = { window, from, stand, to, duration, progress: 0, dirty };
  turnActor(actor, to.x - stand.x, to.y - stand.y);
}

function advanceClimb(actor, delta) {
  const climb = actor.climb;
  climb.progress = Math.min(1, climb.progress + delta / climb.duration);
  const liningUp = climb.progress < 0.2;
  const from = liningUp ? climb.from : climb.stand;
  const to = liningUp ? climb.stand : climb.to;
  const t = liningUp ? climb.progress / 0.2 : (climb.progress - 0.2) / 0.8;
  actor.x = from.x + (to.x - from.x) * t;
  actor.y = from.y + (to.y - from.y) * t;
  actor.moving = true;
  if (climb.progress < 1) return null;
  actor.climb = null;
  return climb;
}

function interactWindow(
  game,
  window,
  action = barricadeHits(game, window) ? undefined : windowCommands(game, window)[0]?.id,
) {
  const pane = windowState(game, window);
  const { player } = game;
  if (!windowCommands(game, window).some(({ id }) => id === action)) return;
  switch (action) {
    case 'open':
      if (window.stuck) {
        report(game, 'Раму заклинило. Нажмите F, чтобы разбить стекло.');
        return;
      }
      game.windows.set(window, { mode: 'open', rattleAt: window.windy ? game.elapsed + 6 : 0 });
      soundAt(game, window, 2.2, 1);
      report(game, window.windy ? 'Окно открыто. Створка качается на ветру.' : 'Окно открыто.');
      break;
    case 'close':
      if (game.zombies.some((zombie) => zombie.health && zombie.climb?.window === window)) {
        report(game, 'Створку держит заражённый на подоконнике.', 'danger');
        return;
      }
      game.windows.delete(window);
      report(game, 'Окно закрыто.');
      break;
    case 'break':
      if (player.stamina < 4) {
        report(game, 'Нужно восстановить силы.');
        return;
      }
      player.stamina -= 4;
      game.windows.set(window, { mode: 'broken', rattleAt: 0 });
      shatter(game, window);
      report(game, 'Стекло разбилось. На раме остались осколки.', 'danger');
      break;
    case 'clear':
      game.windows.set(window, { mode: 'clear', rattleAt: 0 });
      soundAt(game, window, 2.8, 1.4);
      report(game, 'Осколки убраны. Через раму можно безопасно перелезть.');
      break;
    case 'curtain-close':
      game.curtains.add(window);
      report(game, 'Шторы задёрнуты.');
      break;
    case 'curtain-open':
      game.curtains.delete(window);
      report(game, 'Шторы раздвинуты.');
      break;
    case 'latch':
      pane.rattleAt = 0;
      report(game, 'Створка зафиксирована. Ветер её больше не раскачивает.');
      break;
    case 'climb':
      if (player.stamina < 6) {
        report(game, 'Нужно восстановить силы, чтобы перелезть.');
        return;
      }
      if (game.zombies.some((zombie) => zombie.health && zombie.climb?.window === window)) {
        report(game, 'На подоконнике заражённый.', 'danger');
        return;
      }
      player.stamina -= 6;
      beginClimb(
        player,
        window,
        0.92 * woundEffects(player).climbTime,
        pane.mode === 'broken' && !game.equipment.gloves,
      );
      break;
  }
}

function startAxeSwing(game, target) {
  const { player } = game;
  if (!game.inventory.axe || player.swing > 0) return false;
  if (player.stamina < 6) {
    report(game, 'Не хватает сил для удара.');
    return false;
  }
  player.stamina -= 6;
  player.swing = 0.42;
  game.equipment.weapon = 'axe';
  turnActor(player, target.x - player.x, target.y - player.y);
  soundAt(game, target, 10, 2, 'wood');
  return true;
}

function sleepThreat(game) {
  const { player } = game;
  return game.zombies.some((zombie) => {
    if (!zombie.health) return false;
    const reach = distance(zombie, player);
    return reach < 2.2 || (reach < 5 && visible(zombie, player, 0, game.sightBlocked));
  });
}

function wake(game, message, kind) {
  game.sleep = null;
  if (message) report(game, message, kind);
}

const sleepReserve = 5;
const sleepFoodPerMinute = 0.005;
const sleepWaterPerMinute = 0.004;

function advanceSleep(game, delta, previousHealth, actorOnly) {
  const { player, sleep } = game;
  if (!player.health || player.infection?.turnAt <= game.elapsed) {
    wake(game);
    return;
  }
  if (player.health < previousHealth || sleepThreat(game)) {
    wake(game, 'Опасность прервала сон.', 'danger');
    return;
  }
  const waterRate = sleepWaterPerMinute * (player.foodPoisoned ? 2 : 1);
  const safeMinutes = Math.max(
    0,
    Math.min(
      (player.food - sleepReserve) / sleepFoodPerMinute,
      (player.water - sleepReserve) / waterRate,
    ),
  );
  const minutes = Math.min(
    safeMinutes,
    sleep.remaining,
    delta * (game.cooperative && !game.fastSleep ? worldMinutesPerSecond : 60),
  );
  sleep.remaining -= minutes;
  if (!actorOnly && (!game.cooperative || game.fastSleep)) game.sleepMinutes += minutes;
  player.fatigue = limit(player.fatigue - minutes * (100 / maxSleepMinutes));
  player.health = limit(player.health + minutes * 0.05);
  player.stamina = Math.min(player.foodPoisoned ? 65 : 100, player.stamina + minutes * 0.4);
  player.food = limit(player.food - minutes * sleepFoodPerMinute);
  player.water = limit(player.water - minutes * waterRate);
  if (minutes === safeMinutes)
    wake(
      game,
      player.food <= player.water ? 'Вы проснулись от голода.' : 'Вы проснулись от жажды.',
    );
  else if (sleep.remaining < 0.001) wake(game, 'Вы отдохнули и проснулись.', 'good');
}

function startSleep(game, prop) {
  if (Math.min(game.player.food, game.player.water) <= sleepReserve) {
    report(
      game,
      game.player.food <= game.player.water ? 'Сначала нужно поесть.' : 'Сначала нужно попить.',
    );
    return;
  }
  if (sleepThreat(game)) {
    report(game, 'Заражённые слишком близко. Спать опасно.', 'danger');
    return;
  }
  game.order = null;
  game.crouching = false;
  game.player.moving = false;
  game.sleep = { bed: prop, remaining: maxSleepMinutes };
  report(game, 'Вы легли спать. Нажмите E, чтобы проснуться.');
}

function interactFurniture(game, prop, action) {
  if (!furnitureCommands(game, prop).some((command) => command.id === action && !command.disabled))
    return;
  if (action === 'furniture-move') {
    game.movingFurniture = originalFurniture(prop);
    report(game, 'Мебель выбрана. Укажите место на полу или закрытую дверь.');
    return;
  }
  if (action === 'bed-sleep') return startSleep(game, prop);
  if (game.inventory.crowbar) soundAt(game, prop, 6, 1.5, 'wood');
  else if (!startAxeSwing(game, prop)) return;
  const original = originalFurniture(prop);
  game.movedFurniture.delete(original);
  game.brokenFurniture.add(original);
  if (game.movingFurniture === original) game.movingFurniture = null;
  game.flow = null;
  const count = furnitureBoards[prop.kind];
  const carried = Math.min(count, Math.max(0, bagCapacity(game) - bagUsed(game)));
  game.inventory.boards += carried;
  for (let left = carried; left < count; left++) leavePickup(game, 'boards');
  report(
    game,
    `Мебель разобрана. Доски ×${count}.${carried < count ? ' Часть досок осталась на полу.' : ''}`,
    'good',
  );
}

export function placeFurniture(game, point, target) {
  if (game.sendCommand) return game.sendCommand({ name: 'place', point, target });
  const prop = game.movingFurniture;
  if (game.phase !== 'playing' || !prop || game.vehicle || game.player.climb || game.sleep) return;
  if (game.bedOccupied?.(furnitureAt(game, prop))) return;
  const door = target?.kind === 'door' ? target : null;
  const destination = door ? bracePosition(door, prop) : point;
  const error = furnitureMoveError(game, prop, destination, door);
  if (error) {
    report(game, error);
    return;
  }
  const previous = braceDoor(game, prop);
  if (previous) game.doorBraces.delete(previous);
  game.movedFurniture.set(prop, { ...prop, ...destination, origin: prop });
  if (door) game.doorBraces.set(door, { prop, hits: furnitureBoards[prop.kind] * 3 });
  game.movingFurniture = null;
  game.order = null;
  game.flow = null;
  soundAt(game, destination, 5, 1.5, 'wood');
  report(game, door ? 'Дверь подпёрта мебелью.' : 'Мебель передвинута.', 'good');
}

function chopTree(game, tree) {
  const command = treeCommand(game, tree);
  if (!command) return;
  if (command.disabled) {
    report(game, 'Нужен топор.');
    return;
  }
  if (!startAxeSwing(game, tree)) return;
  const cuts = (game.treeCuts.get(tree) ?? 0) + 1;
  game.treeCuts.set(tree, cuts);
  if (cuts === cutsToFell) {
    leavePickup(game, 'log');
    report(game, 'Дерево срублено. Бревно лежит рядом.', 'good');
  } else report(game, `Надрубы на стволе · ${cuts}/${cutsToFell}.`);
}

function weakenBarricade(game, opening, force) {
  const remaining = barricadeHits(game, opening) - force;
  if (remaining > 0) game.barricades.set(opening, remaining);
  else {
    game.barricades.delete(opening);
    game.flow = null;
  }
  return remaining > 0;
}

function damageDoor(game, door, state, force) {
  const hits = state.hits + force;
  const broken = hits >= (state.locked ? 6 : 4);
  game.doors.set(door, broken ? { mode: 'broken', locked: false, hits } : { ...state, hits });
  if (broken) game.flow = null;
  return broken;
}

function interactBarricade(game, opening, action) {
  const commands =
    opening.kind === 'door' ? doorCommands(game, opening) : windowCommands(game, opening);
  if (!commands.some((command) => command.id === action && !command.disabled)) return;
  const hits = barricadeHits(game, opening);
  if (action === 'unbar') {
    const remaining = weakenBarricade(game, opening, 3);
    const salvage = game.inventory.crowbar && hits >= 3;
    if (salvage) {
      if (bagUsed(game) < bagCapacity(game)) game.inventory.boards++;
      else leavePickup(game, 'boards');
    }
    soundAt(game, opening, 5, 1.5, 'wood');
    report(game, remaining ? 'Доска снята.' : 'Баррикада снята.');
    return;
  }
  if (game.zombies.some((zombie) => zombie.health && zombie.climb?.window === opening)) {
    report(game, 'Заражённый уже лезет через проём.', 'danger');
    return;
  }
  if (opening.kind === 'door' && !doorwayClear(game, opening)) return;
  game.inventory.boards--;
  game.inventory.nails--;
  game.barricades.set(opening, Math.min(maxBoardHits, hits + 3));
  game.flow = null;
  soundAt(game, opening, 7, 2, 'wood');
  report(game, hits ? 'Баррикада укреплена.' : 'Проём заколочен.');
}

function doorwayClear(game, door) {
  const inDoorway = ({ x, y }) => Math.abs(x - door.x) < 0.65 && Math.abs(y - door.y) < 0.32;
  if (
    !inDoorway(game.player) &&
    !game.zombies.some((zombie) => zombie.health && inDoorway(zombie))
  ) {
    return true;
  }
  report(game, 'Проход занят.');
  return false;
}

function interactDoor(game, door, action = 'door-open') {
  const state = doorState(game, door);
  if (game.doorBraces.has(door)) {
    report(game, 'Дверь подпёрта. Отодвиньте мебель изнутри.');
    return;
  }
  if (action === 'door-chop' || action === 'door-pry') {
    if (!doorCommands(game, door).some((command) => command.id === action && !command.disabled))
      return;
    if (action === 'door-pry') {
      game.doors.set(door, { ...state, mode: 'open', locked: false });
      game.flow = null;
      soundAt(game, door, 6, 1.5, 'wood');
      report(game, 'Дверь вскрыта ломом.');
    } else if (startAxeSwing(game, door)) {
      if (barricadeHits(game, door)) {
        const remaining = weakenBarricade(game, door, 3);
        report(game, remaining ? 'Доски трещат под топором.' : 'Баррикада разрублена.');
      } else {
        const broken = damageDoor(game, door, state, 2);
        report(game, broken ? 'Дверь разрублена.' : 'Дверь повреждена.');
      }
    }
    return;
  }
  if (state.mode === 'broken' || barricadeHits(game, door)) return;
  if (action === 'door-open' && state.mode === 'open') return;
  if (action === 'door-open' && state.locked) {
    report(game, 'Дверь заперта. Действия доступны по ПКМ.');
    return;
  }
  if (!doorCommands(game, door).some((command) => command.id === action && !command.disabled))
    return;
  if ((action === 'door-close' || action === 'door-lock') && !doorwayClear(game, door)) return;
  const mode = action === 'door-open' ? 'open' : 'closed';
  const locked = action === 'door-lock';
  game.doors.set(door, { ...state, mode, locked });
  game.flow = null;
  const message = {
    'door-open': 'Дверь открыта.',
    'door-close': 'Дверь закрыта.',
    'door-lock': 'Дверь заперта изнутри.',
    'door-unlock': 'Дверь отперта.',
  };
  report(game, message[action]);
}

function interactCar(game, car, action = 'car-open') {
  if (action === 'car-enter' && game.occupiedCar?.(car)) {
    report(game, 'Место водителя занято.');
    return;
  }
  const { player } = game;
  const inside = game.vehicle === car;
  switch (action) {
    case 'car-open':
      if (car.doorOpen) report(game, 'Дверца уже открыта.');
      else if (!inside && car.locked && !car.glassBroken && !car.glassOpen)
        report(game, 'Дверца заперта. Нажмите F, чтобы разбить стекло.');
      else {
        car.doorOpen = true;
        report(game, 'Дверца открыта.');
      }
      break;
    case 'car-close':
      if (!car.doorOpen) return;
      car.doorOpen = false;
      report(game, 'Дверца закрыта.');
      break;
    case 'car-window-open':
    case 'car-window-close':
      if (!inside || car.glassBroken) return;
      car.glassOpen = action === 'car-window-open';
      report(game, car.glassOpen ? 'Стекло опущено.' : 'Стекло поднято.');
      break;
    case 'car-break':
      if (inside || car.glassBroken || car.glassOpen) return;
      if (player.stamina < 4) {
        report(game, 'Нужно восстановить силы.');
        return;
      }
      player.stamina -= 4;
      car.glassBroken = true;
      shatter(game, car);
      report(game, 'Стекло машины разбилось. Заражённые услышали звон.', 'danger');
      break;
    case 'car-enter':
      if (inside || (!car.doorOpen && !car.glassBroken && !car.glassOpen)) return;
      game.vehicle = car;
      car.doorOpen = false;
      game.order = null;
      player.x = car.x;
      player.y = car.y;
      player.moving = false;
      report(
        game,
        car.running ? 'Вы в салоне. Двигатель работает.' : 'Вы в салоне. Двигатель заглушён.',
      );
      break;
    case 'car-start':
      if (!inside || car.running) return;
      if (!car.durability) {
        report(game, 'Двигатель сломан. Машина не заведётся.', 'danger');
        return;
      }
      car.running = true;
      car.nextNoise = game.elapsed + 1;
      soundAt(game, car, 12, 2.5, 'engine');
      report(
        game,
        'Двигатель завёлся. W или ↑ — газ, S или ↓ — тормоз и задний ход, A/D или ←/→ — руль.',
        'good',
      );
      break;
    case 'car-stop':
      if (!inside || !car.running) return;
      car.running = false;
      car.moving = false;
      car.speed = 0;
      report(game, 'Двигатель заглушён.');
      break;
    case 'car-exit': {
      if (!inside) return;
      const outside = carStances(car).find(
        (point) =>
          !game.blocked(point.x, point.y) &&
          visible(car, point, 0, (x, y, radius) => game.blocked(x, y, radius, car)),
      );
      if (!outside) {
        report(game, 'Рядом с машиной нет места, чтобы выйти.');
        return;
      }
      game.vehicle = null;
      car.doorOpen = true;
      car.moving = false;
      car.speed = 0;
      car.bump = 0;
      player.x = outside.x;
      player.y = outside.y;
      turnActor(player, outside.x - car.x, outside.y - car.y);
      report(game, 'Вы вышли из машины.');
      break;
    }
  }
}

function approachRoute(game, target) {
  const { player, blocked } = game;
  let stances;
  if (isOpening(target)) {
    if (canUseOpening(player, target, blocked)) return [];
    const side = openingSide(player, target);
    stances = [target.sides[side], target.sides[1 - side]];
  } else {
    if (canUseCar(player, target, blocked)) return [];
    stances = carStances(target).sort((a, b) => distance(player, a) - distance(player, b));
  }
  for (const stand of stances) {
    if (blocked(stand.x, stand.y)) continue;
    const route = routeTo(player, stand, false, blocked);
    if (route && distance(route.at(-1) ?? player, stand) < 0.08) return route;
  }
  return null;
}

export function travel(game, destination, { sprint = false, target = null, action } = {}) {
  if (game.sendCommand)
    return game.sendCommand({ name: 'walk', point: destination, sprint, target, action });
  if (game.phase !== 'playing' || game.player.climb) return;
  if (game.sleep) {
    if (action === 'bed-wake') interact(game, target, action);
    return;
  }
  if (game.vehicle) {
    if (target === game.vehicle) interact(game, target, action);
    return;
  }
  game.order = null;
  if (target?.kind === 'rabbit') {
    interact(game, target, action);
    return;
  }
  let route = null;
  if (target?.kind === 'river') {
    const stands = waterStands(target, game.blocked).sort(
      (a, b) => distance(game.player, a) - distance(game.player, b),
    );
    for (const stand of stands) {
      if (distance(game.player, stand) <= 0.65) {
        route = [];
        break;
      }
      route = routeTo(game.player, stand, false, game.blocked);
      if (route && distance(route.at(-1) ?? game.player, stand) < 0.08) break;
      route = null;
    }
  } else if (isOpening(target) || target?.kind === 'car') route = approachRoute(game, target);
  else route = routeTo(game.player, destination, Boolean(target), game.blocked);
  if (!route) {
    report(game, 'Сюда не пройти.');
    return;
  }
  if (!route.length) {
    if (target) interact(game, target, action);
    return;
  }
  game.order = { route, index: 0, sprint, target, action };
}

export function useItem(game, key, action = 'use') {
  if (game.sendCommand) return game.sendCommand({ name: action, key });
  if (game.phase !== 'playing' || !game.inventory[key] || game.player.climb || game.sleep) return;
  const { player, equipment, inventory } = game;
  if (key === 'radio')
    return report(game, radioBulletin(gameMinute(game), game.weatherSeed, player, game.gridSince));
  if (key === 'bottle') {
    if (game.vehicle) return report(game, 'Выйдите из машины, чтобы набрать воду.');
    const source = { kind: 'ground', x: player.x, y: player.y };
    const bank = waterStands(source, game.blocked).some((stand) => distance(player, stand) <= 0.65);
    if (bank) return interactGround(game, source, 'collect-river');
    if (outdoor(player) && rainAt(gameMinute(game), game.weatherSeed))
      return interactGround(game, source, 'collect-rain');
    return report(game, 'Подойдите к берегу или дождитесь дождя под открытым небом.');
  }
  if (key === 'untreatedWater' && action !== 'drink-untreated') {
    const fire = allFires(game).find(
      (f) => !f.job && fireLit(f, game.elapsed) && canApproach(player, f, game.blocked),
    );
    if (game.vehicle || !fire)
      return report(game, 'Для кипячения подойдите к свободному горящему костру или печи.');
    return interact(game, fire, key);
  }
  if (key === 'boiledPot') {
    if (!inventory.bottle) return report(game, 'Для кипячёной воды нужна пустая бутылка.');
    inventory.boiledPot--;
    inventory.bottle--;
    inventory.water++;
    inventory.pot++;
    return report(game, 'Вода перелита. Пустой котелок в рюкзаке.', 'good');
  }
  if (key === 'bedroll') return layBedroll(game, player);
  if (key === 'charcoal') {
    if (!player.foodPoisoned) {
      report(game, 'Сейчас таблетки не требуются.');
      return;
    }
    inventory[key]--;
    player.foodPoisoned = false;
    report(game, 'Пищевое отравление прошло.', 'good');
    return;
  }
  const { label, effects, gear, medical, slot, capacity, melee, ranged } = items[key];
  if (melee || ranged) {
    if (game.vehicle) return;
    equipment.weapon = equipment.weapon === key ? null : key;
    report(game, equipment.weapon ? `В руках · ${label}.` : 'Оружие убрано.');
    return;
  }
  if (slot) {
    if (slot === 'coat') {
      const next = takeWetCoat(player.wetCoats, key);
      if (equipment.coat !== 'noCoat')
        storeWetCoat(player.wetCoats, equipment.coat, player.wetness);
      player.wetness = next;
    }
    if (capacity && bagUsed(game) > capacity) {
      report(game, 'Освободите место, чтобы сменить рюкзак.');
      return;
    }
    inventory[key]--;
    if (equipment[slot] !== 'noCoat') inventory[equipment[slot]]++;
    equipment[slot] = key;
    report(game, `Экипировано. ${label}.`, 'good');
    return;
  }
  const candidates = player.wounds.filter((entry) => canTreat(game, entry, key));
  const wound = candidates.sort((a, b) => b.bleedingUntil - a.bleedingUntil)[0];
  if (wound) {
    applyTreatment(game, wound, key);
    return;
  }
  if (key === 'sterileBandage') {
    report(game, 'Нет открытой раны для перевязки.');
    return;
  }
  if (gear) {
    equipment[key] = !equipment[key];
    const message =
      key === 'flashlight'
        ? equipment[key]
          ? 'Фонарь включён.'
          : 'Фонарь выключен.'
        : equipment[key]
          ? 'Перчатки надеты.'
          : 'Перчатки сняты.';
    report(game, message, 'good');
    return;
  }
  if (key === 'alarm') {
    if (game.vehicle) {
      report(game, 'Выйдите из машины, чтобы поставить будильник.');
      return;
    }
    inventory[key]--;
    game.alarms.push({
      x: player.x,
      y: player.y,
      ringsAt: game.elapsed + 5,
      endsAt: game.elapsed + 11,
      rings: 0,
    });
    report(game, 'Будильник на земле. До звонка пять секунд.');
    return;
  }
  if (!effects) return;
  const restore = Object.entries(effects);
  if (restore.every(([stat]) => player[stat] >= 100) && !(medical && player.bleeding)) {
    report(game, 'Сейчас это не требуется.');
    return;
  }
  const expires = takePortion(game, key);
  const condition = expires === undefined ? 100 : freshness(key, expires, gameMinute(game));
  const poisonChance = items[key].poisonChance ?? Math.max(0, (35 - condition) / 45);
  inventory[key]--;
  for (const [stat, amount] of restore) player[stat] = limit(player[stat] + amount);
  const drankWater = key === 'water' || key === 'untreatedWater';
  if (drankWater) inventory.bottle++;
  if (poisonChance > 0 && game.random() < poisonChance) {
    player.foodPoisoned = true;
    report(game, 'Пищевое отравление. Нужны таблетки от отравления.', 'danger');
    return;
  }
  if (drankWater) return report(game, 'Вода выпита. Пустая бутылка осталась в рюкзаке.', 'good');
  if (medical && player.bleeding) {
    player.bleeding = 0;
    report(game, 'Кровотечение остановлено.', 'good');
  } else report(game, `${label}. Запас восстановлен.`, 'good');
}

export function craftItem(game, key) {
  if (game.sendCommand) return game.sendCommand({ name: 'craft', key });
  if (game.phase !== 'playing' || game.player.climb || game.sleep) return;
  const reason = craftBlock(game, key);
  if (reason) {
    report(game, `${reason}.`);
    return;
  }
  const { extra, result, count, required = 1, tool } = recipes[key];
  if (items[key].slot === 'coat') takeWetCoat(game.player.wetCoats, key);
  game.inventory[key] -= required;
  if (extra) game.inventory[extra]--;
  game.inventory[result] += count;
  if (game.equipment.weapon === key) game.equipment.weapon = result;
  if (tool) soundAt(game, game.player, 6, 2, 'wood');
  report(game, `Готово · ${items[result].label} ×${count}.`, 'good');
}

export function applyTreatment(game, wound, key) {
  if (game.sendCommand)
    return game.sendCommand({
      name: 'treat',
      key,
      wound: game.player.wounds.indexOf(wound),
      type: wound.type,
      part: wound.part,
    });
  if (game.phase !== 'playing' || game.player.climb || game.sleep || !canTreat(game, wound, key))
    return;
  treatWound(game, wound, key);
  if (key === 'antiseptic') report(game, 'Рана обработана.', 'good');
  else if (key === 'unbandage') report(game, 'Повязка снята.');
  else {
    game.player.health = limit(game.player.health + items[key].effects.health);
    report(game, 'Рана перевязана.', 'good');
  }
}

function leavePickup(game, key, position = game.player, expires) {
  const x = position.x + 0.34;
  const y = position.y - 0.12;
  const blocked = game.blocked(x, y);
  const dropped = pickup(key, blocked ? position.x : x, blocked ? position.y : y);
  if (shelfLife(key)) dropped.expires = expires ?? gameMinute(game) + shelfLife(key);
  game.pickups.add(dropped);
  return dropped;
}

export function dropItem(game, key) {
  if (game.sendCommand) return game.sendCommand({ name: 'drop', key });
  if (
    game.phase !== 'playing' ||
    !game.inventory[key] ||
    game.vehicle ||
    game.player.climb ||
    game.sleep
  )
    return;
  const { inventory, equipment } = game;
  const expires = takePortion(game, key);
  inventory[key]--;
  if (!inventory[key] && items[key].gear) equipment[key] = false;
  if (!inventory[key] && equipment.weapon === key) equipment.weapon = null;
  const dropped = leavePickup(game, key, game.player, expires);
  const wetness = takeWetCoat(game.player.wetCoats, key);
  if (wetness) dropped.wetness = wetness;
  report(game, `Предмет на земле. ${dropped.name}.`);
}

function lookDirection(heading) {
  const angle = ((heading - 1) * Math.PI) / 4;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function inFront(player, target, minCosine) {
  const forward = lookDirection(player.heading);
  const dx = target.x - player.x,
    dy = target.y - player.y;
  return dx * forward.x + dy * forward.y >= minCosine * Math.hypot(dx, dy);
}

function turnActor(actor, dx, dy) {
  if (Math.abs(dx) + Math.abs(dy) < 0.004) return;
  const direction = Math.round((Math.atan2(dx + dy, dx - dy) * 4) / Math.PI);
  actor.heading = (direction + 8) % 8;
}

function move(actor, dx, dy, blocked, faceMovement = true) {
  const { x, y } = actor;
  if (!blocked(actor.x + dx, actor.y)) actor.x += dx;
  if (!blocked(actor.x, actor.y + dy)) actor.y += dy;
  if (faceMovement) turnActor(actor, dx, dy);
  actor.moving = Math.hypot(actor.x - x, actor.y - y) > 0.0001;
}

export function swing(game, look = game.player.heading) {
  const { player } = game;
  if (!Number.isInteger(look) || look < 0 || look > 7) return;
  game.order = null;
  if (game.sendCommand) return game.sendCommand({ name: 'hit', look });
  if (game.phase !== 'playing' || game.vehicle || player.climb || game.sleep) return;
  player.heading = look;
  if (items[game.equipment.weapon]?.ranged) {
    shoot(game);
    return;
  }
  const {
    cost = 7,
    power = 1,
    range = 1.35,
    noise: loudness = 8,
  } = items[game.equipment.weapon]?.melee ?? {};
  if (player.swing > 0 || player.stamina < cost) return;
  player.stamina -= cost;
  player.swing = 0.42;
  soundAt(game, player, loudness, 1.25, 'swing');
  const hitPower = woundEffects(player).hitPower * power;
  for (const zombie of game.zombies) {
    const reach = distance(player, zombie);
    if (
      !zombie.health ||
      reach > range ||
      !inFront(player, zombie, 0.5) ||
      !visible(player, zombie, 0, game.blocked)
    )
      continue;
    zombie.health = Math.max(0, zombie.health - hitPower);
    zombie.recoil = 0.28 * hitPower;
    zombie.alerted = true;
    if (reach > 0.01)
      move(
        zombie,
        ((zombie.x - player.x) / reach) * 0.5 * hitPower,
        ((zombie.y - player.y) / reach) * 0.5 * hitPower,
        game.blocked,
      );
    if (!zombie.health) {
      prepareCorpse(zombie);
      report(game, 'Заражённый повержен.', 'good');
    }
  }
}

function buildFlow({ player, blocked }) {
  const distances = new Int16Array(size.width * size.height).fill(-1);
  const start = Math.floor(player.y) * size.width + Math.floor(player.x);
  const queue = [start];
  distances[start] = 0;
  for (let i = 0; i < queue.length; i++) {
    const index = queue[i];
    if (distances[index] >= 28) continue;
    const x = index % size.width;
    const y = Math.floor(index / size.width);
    for (const [dx, dy] of directions) {
      const nextX = x + dx;
      const nextY = y + dy;
      const next = nextY * size.width + nextX;
      if (distances[next] !== -1 || blocked(nextX + 0.5, nextY + 0.5)) continue;
      if (blocked(x + 0.5 + dx / 2, y + 0.5 + dy / 2)) continue;
      distances[next] = distances[index] + 1;
      queue.push(next);
    }
  }
  return { x: Math.floor(player.x), y: Math.floor(player.y), distances };
}

function nextStep(zombie, { flow, blocked }) {
  const x = Math.floor(zombie.x);
  const y = Math.floor(zombie.y);
  let best = flow.distances[y * size.width + x];
  let target = zombie;
  for (const [dx, dy] of directions) {
    const step = { x: x + dx + 0.5, y: y + dy + 0.5 };
    if (blocked(step.x, step.y) || blocked(x + 0.5 + dx / 2, y + 0.5 + dy / 2)) continue;
    const score = flow.distances[(y + dy) * size.width + x + dx];
    if (score >= 0 && (best < 0 || score < best)) {
      best = score;
      target = step;
    }
  }
  return target;
}

function moveToward(actor, target, speed, blocked) {
  const length = distance(actor, target);
  if (length < 0.01) return;
  const step = Math.min(length, speed) / length;
  move(actor, (target.x - actor.x) * step, (target.y - actor.y) * step, blocked);
}

function chooseBreach(game, zombie, goal) {
  let best = null;
  for (const opening of openingsNear(zombie, 3)) {
    const side = openingSide(zombie, opening);
    const stand = opening.sides[side];
    const far = opening.sides[1 - side];
    const reach = distance(zombie, stand);
    if (reach > 2.5 || distance(goal, far) > 6 || openingSide(goal, opening) === side) continue;
    if (opening === game.player.climb?.window || !visible(zombie, stand, 0, game.blocked)) continue;
    const brace = game.doorBraces.get(opening);
    const obstacle = brace
      ? (x, y, radius) => game.blocked(x, y, radius, undefined, brace.prop)
      : game.blocked;
    if (!visible(far, goal, 0, obstacle)) continue;
    const state = opening.kind === 'door' ? doorState(game, opening) : windowState(game, opening);
    const score =
      reach +
      distance(far, goal) * 0.45 +
      barricadeHits(game, opening) * 0.25 +
      (brace?.hits ?? 0) * 0.25 +
      (state.mode === 'closed' ? 0.8 : 0);
    if (!best || score < best.score) best = { opening, stand, far, score, state };
  }
  return best;
}

function breachOpening(game, opening, state) {
  soundAt(game, opening, 8.5, 1.4, 'wood', true);
  const local = distance(game.player, opening) < 12;
  const brace = game.doorBraces.get(opening);
  if (brace) {
    brace.hits--;
    if (!brace.hits) {
      game.doorBraces.delete(opening);
      game.movedFurniture.delete(brace.prop);
      game.brokenFurniture.add(brace.prop);
      game.flow = null;
      if (game.movingFurniture === brace.prop) game.movingFurniture = null;
    }
    if (local)
      report(
        game,
        brace.hits ? 'Заражённые давят на подпёртую дверь.' : 'Мебель за дверью сломалась.',
        'danger',
      );
    return;
  }
  const hits = barricadeHits(game, opening);
  if (hits) {
    const remaining = weakenBarricade(game, opening, 1);
    if (local)
      report(game, remaining ? 'Заражённые бьют по баррикаде.' : 'Баррикада проломлена.', 'danger');
    return;
  }
  if (opening.kind === 'window') {
    const hits = (state.hits || 0) + 1;
    if (hits < 3) {
      game.windows.set(opening, { ...state, hits });
      if (local) report(game, 'Заражённые бьют по окну.', 'danger');
    } else {
      game.windows.set(opening, { mode: 'broken', rattleAt: 0 });
      shatter(game, opening);
      if (local) report(game, 'Заражённые разбили окно.', 'danger');
    }
  } else {
    const broken = damageDoor(game, opening, state, 1);
    if (local)
      report(game, broken ? 'Заражённые выбили дверь.' : 'Заражённые ломают дверь.', 'danger');
  }
}

function tryBreach(game, zombie, goal, speed) {
  const entry = chooseBreach(game, zombie, goal);
  if (!entry) return false;
  const { opening, stand, far, state } = entry;
  const blocked = state.mode === 'closed' || barricadeHits(game, opening);
  if (opening.kind === 'door' && !blocked) {
    moveToward(zombie, far, speed, game.blocked);
  } else if (!canUseOpening(zombie, opening, game.blocked)) {
    moveToward(zombie, stand, speed, game.blocked);
  } else if (blocked) {
    turnActor(zombie, opening.x - zombie.x, opening.y - zombie.y);
    if (distance(zombie, stand) > 0.25) moveToward(zombie, stand, speed, game.blocked);
    else if (zombie.cooldown <= 0) {
      zombie.cooldown = 1.5;
      breachOpening(game, opening, state);
    }
  } else if (!game.zombies.some((other) => other.health && other.climb?.window === opening)) {
    beginClimb(zombie, opening, 1.4);
  }
  return true;
}

function hitCar(game, car) {
  car.durability = Math.max(0, car.durability - 20);
  car.bump = 0.24;
  soundAt(game, car, 7, 1.2, 'impact');
  if (!car.glassBroken && !car.glassOpen && !car.doorOpen && ++car.glassHits >= 3) {
    car.glassBroken = true;
    shatter(game, car);
    report(game, 'Заражённые разбили стекло машины.', 'danger');
  }
  if (car.durability) {
    report(game, `Заражённые бьют по машине. Прочность ${car.durability}%.`, 'danger');
  } else {
    car.running = false;
    car.moving = false;
    car.speed = 0;
    game.player.attackedAt = game.elapsed;
    report(game, 'Машина сломана. Заражённые могут достать вас.', 'danger');
  }
}

function updateZombie(game, zombie, delta, footsteps) {
  if (!zombie.health) return;
  if (zombie.climb) {
    advanceClimb(zombie, delta);
    return;
  }

  const { player } = game;
  const reach = distance(player, zombie);
  if (
    reach > 24 &&
    !game.sounds.some((s) => s.kind === 'siren' && distance(zombie, s) < s.radius)
  ) {
    zombie.alerted = false;
    zombie.lastSeen = null;
    zombie.moving = false;
    if (zombie.horde) followHorde(game, zombie, delta * 0.95, moveToward);
    return;
  }
  zombie.cooldown -= delta;
  zombie.recoil = Math.max(0, zombie.recoil - delta);
  zombie.moving = false;
  if (zombie.recoil) return;
  const car = game.vehicle;
  const inReach = car ? carDistance(car, zombie) < 0.54 : reach < 0.67;
  const sightRange = Math.min(
    game.crouching ? 3.2 : 5,
    weatherVisibility(zombie, player, game.weatherSight ?? 24),
  );
  const seesPlayer =
    (inReach || reach <= sightRange) &&
    visible(zombie, player, 0, (x, y, radius) => game.sightBlocked(x, y, radius, car));
  if (seesPlayer) zombie.lastSeen = { x: player.x, y: player.y, until: game.elapsed + 8 };
  else if (zombie.lastSeen?.until <= game.elapsed) zombie.lastSeen = null;
  zombie.alerted = Boolean(zombie.lastSeen);

  const obstacle = car ? (x, y, radius) => game.blocked(x, y, radius, car) : game.blocked;
  if (inReach && seesPlayer && visible(zombie, player, 0, obstacle)) {
    turnActor(zombie, player.x - zombie.x, player.y - zombie.y);
    if (zombie.cooldown <= 0) {
      zombie.cooldown = 1.65;
      if (car?.durability) {
        hitCar(game, car);
      } else if (game.elapsed - player.attackedAt >= 0.48) {
        player.attackedAt = game.elapsed;
        const bite = game.random() < 0.34;
        const wound = addWound(game, bite ? 'bite' : 'scratch');
        const bitten = wound.type === 'bite';
        damagePlayer(game, bitten ? 12 : 8, bitten ? 'bite' : 'attack');
        report(
          game,
          wound.type === 'bite' ? 'Заражённый укусил вас.' : 'Заражённый ранил вас.',
          'danger',
        );
      }
    }
    return;
  }
  const speed = (0.99 + noise(zombie.index, 12) * 0.28) * delta;
  const heard =
    game.sounds.findLast((sound) => !sound.breach && distance(zombie, sound) < sound.radius) ||
    game.sounds.findLast((sound) => sound.breach && distance(zombie, sound) < sound.radius);
  const goal = zombie.lastSeen || (reach < footsteps ? player : null) || heard;
  if (goal) {
    const pathOpen = visible(zombie, goal, 0, game.blocked);
    if (!pathOpen && !goal.breach && tryBreach(game, zombie, goal, speed)) return;
    const { flow } = game;
    const sameCell = Math.floor(goal.x) === flow.x && Math.floor(goal.y) === flow.y;
    const step = !pathOpen && sameCell ? nextStep(zombie, game) : goal;
    moveToward(zombie, step === zombie ? goal : step, speed, game.blocked);
    return;
  }
  if (zombie.horde) {
    followHorde(game, zombie, delta * 0.95, moveToward);
    return;
  }
  const cycle = (game.elapsed + zombie.index * 0.92) % 6;
  if (cycle < delta || cycle >= 3.5) return;
  if (cycle < 3) {
    const [x, y] = directions[zombie.patrol];
    move(zombie, x * delta * 0.28, y * delta * 0.28, game.blocked);
    if (!zombie.moving) zombie.patrol = (zombie.patrol + 1) % directions.length;
  } else {
    const [x, y] = directions[(zombie.patrol + 1) % directions.length];
    move(zombie, x * delta * 0.28, y * delta * 0.28, game.blocked);
  }
}

function advanceOrder(game, allowance) {
  const { order, player } = game;
  while (order.index < order.route.length) {
    const next = order.route[order.index];
    const remaining = distance(player, next);
    if (remaining > 0.01) {
      if (allowance <= 0) return;
      const fraction = Math.min(1, allowance / remaining);
      const dx = (next.x - player.x) * fraction;
      const dy = (next.y - player.y) * fraction;
      if (game.blocked(player.x + dx, player.y + dy)) {
        game.order = null;
        return;
      }
      player.x += dx;
      player.y += dy;
      player.moving = true;
      turnActor(player, dx, dy);
      if (fraction < 1) return;
      allowance -= remaining;
    }
    order.index++;
  }
  game.order = null;
  if (order.target) interact(game, order.target, order.action);
}

export function tick(game, delta, input, actorOnly = false) {
  if (game.phase !== 'playing') return;
  const { player } = game;
  const previousX = player.x;
  const previousY = player.y;
  const previousHealth = player.health;
  const onFoot = !player.climb && !game.vehicle && !game.sleep;
  const crouching = onFoot && Boolean(input.crouch);
  const validLook = Number.isInteger(input.look) && input.look >= 0 && input.look < 8;
  const strength = onFoot ? Math.hypot(input.x, input.y) : 0;
  if (strength) game.order = null;
  const inMotion = onFoot && (strength || game.order);
  const running =
    !crouching && inMotion && (input.sprint || game.order?.sprint) && player.stamina > 9;
  const { runPace, walkPace } = woundEffects(player);
  const pace = running ? 4.25 * runPace : (crouching ? 1.5 : 2.65) * walkPace;
  if (!actorOnly) {
    game.elapsed += delta;
    game.weatherSight = weatherAt(gameMinute(game), game.weatherSeed).sight;
    for (const fire of allFires(game)) {
      if (fire.garment) {
        const burning = Math.max(0, Math.min(delta, fire.until - game.elapsed + delta));
        fire.garment.wetness = Math.max(0, fire.garment.wetness - burning * 4);
      }
      if (!fire.job) continue;
      if (fire.job.readyAt <= Math.min(game.elapsed, fire.until)) finishFireJob(game, fire, true);
      else if (!fireLit(fire, game.elapsed)) finishFireJob(game, fire, false);
    }
  }
  player.moving = false;
  player.hit = Math.max(0, player.hit - delta);
  player.swing = Math.max(0, player.swing - delta);
  if (game.vehicle) {
    const car = game.vehicle;
    const struck = drive(game, input, delta);
    player.x = car.x;
    player.y = car.y;
    if (struck) {
      for (const zombie of struck) {
        zombie.health = 0;
        prepareCorpse(zombie);
      }
      soundAt(game, car, 8.5, 1.8, 'impact');
      report(game, 'Машина сбила заражённых.', 'good');
    }
  } else if (player.climb) {
    const crossed = advanceClimb(player, delta);
    if (crossed?.dirty && game.random() < 0.6) {
      damagePlayer(game, 10, 'glass');
      addWound(game, 'cut');
      report(game, 'Осколки порезали вас. Используйте бинт.', 'danger');
    } else if (crossed) report(game, 'Вы перелезли через окно.');
  } else if (strength) {
    const speed = (pace * delta) / (Math.max(1, strength) * Math.SQRT2);
    move(player, (input.x + input.y) * speed, (input.y - input.x) * speed, game.blocked, false);
  } else if (game.order) {
    advanceOrder(game, pace * delta);
  }
  if (previousX !== player.x || previousY !== player.y) {
    const alarm = shopAlarmAt(player.x, player.y);
    if (alarm && !game.shopAlarms.has(alarm) && shopAlarmAt(previousX, previousY) !== alarm) {
      game.shopAlarms.set(alarm, game.elapsed + 12);
      soundAt(game, alarm, 20, 1.5, 'siren');
      report(game, 'Сработала сигнализация магазина. Заражённые идут к входу.', 'danger');
    }
  }
  if (onFoot && !player.climb && !game.sleep && validLook) player.heading = input.look;
  game.crouching = crouching && !player.climb && !game.vehicle && !game.sleep;
  if (!actorOnly) advanceWildlife(game, delta);
  if (!game.sleep)
    player.fatigue = limit(
      player.fatigue + (delta * worldMinutesPerSecond) / (running ? 7.2 : 10.8),
    );
  if (!player.climb && !game.sleep) {
    const tired = player.fatigue / 100;
    const change = running ? -11.5 * (1 + tired) : (inMotion ? 8 : 14) * (1 - 0.55 * tired);
    player.stamina = limit(player.stamina + delta * change);
  }
  const warmth = player.warmth;
  advanceExposure(game, delta, gameMinute(game));
  if (warmth >= 25 && player.warmth < 25)
    report(game, 'Вы замерзаете. Найдите укрытие или горящий костёр.', 'danger');
  if (!player.warmth) damagePlayer(game, delta * 1.2, 'cold', 0.23);
  const { food, water } = player;
  if (!game.sleep) {
    player.food = limit(food - delta * 0.46);
    player.water = limit(water - delta * (running ? 0.62 : 0.325));
  }
  if (player.foodPoisoned) {
    if (!game.sleep) player.water = limit(player.water - delta * 0.3);
    player.stamina = Math.min(player.stamina, 65);
  }
  if (!game.sleep && (!player.food || !player.water)) {
    const cause = player.food ? 'thirst' : player.water ? 'hunger' : 'deprivation';
    damagePlayer(game, delta * 2.3, cause, 0.23);
    if (food && !player.food) report(game, 'Голод отнимает здоровье.', 'danger');
    if (water && !player.water) report(game, 'Жажда отнимает здоровье.', 'danger');
  }
  const alreadyInfected = player.infection;
  const { bleeding, inflammation, infection } = advanceWounds(game, delta);
  if (!alreadyInfected && player.infection) report(game, 'Появились признаки заражения.', 'danger');
  damagePlayer(game, bleeding, 'bleeding', 0.25);
  damagePlayer(game, inflammation, 'inflammation', 0.25);
  damagePlayer(game, infection, 'infection', 0.25);
  if (!actorOnly) {
    game.sounds = game.sounds.filter((sound) => sound.until > game.elapsed);
    for (const [door, until] of game.shopAlarms) {
      if (
        until > game.elapsed &&
        !game.sounds.some((s) => s.kind === 'siren' && s.x === door.x && s.y === door.y)
      )
        soundAt(game, door, 20, Math.min(1.5, until - game.elapsed), 'siren');
    }
    game.alarms = game.alarms.filter((alarm) => {
      if (alarm.endsAt > game.elapsed) return true;
      game.pickups.add(pickup('alarm', alarm.x, alarm.y));
      return false;
    });
    for (const alarm of game.alarms) {
      if (alarm.ringsAt > game.elapsed) continue;
      if (!alarm.rings) report(game, 'Будильник зазвонил. Заражённые идут на звук.', 'danger');
      soundAt(game, alarm, 14, 1.5, 'alarm');
      alarm.rings++;
      alarm.ringsAt = game.elapsed + 1.2;
    }
    for (const car of game.vehicles) {
      if (!car.running || car.nextNoise > game.elapsed || distance(player, car) > 24) continue;
      car.nextNoise = game.elapsed + 0.95;
      soundAt(game, car, car.moving ? 12 : 9.5, 1.25, 'engine');
    }
    for (const [window, pane] of game.windows) {
      if (!pane.rattleAt || pane.rattleAt > game.elapsed) continue;
      pane.rattleAt = game.elapsed + 7;
      if (distance(player, window) > 20) continue;
      soundAt(game, window, 9.5, 3);
      if (distance(player, window) < 6) report(game, 'Ветер ударил открытой створкой.', 'danger');
    }

    if (game.flow?.x !== Math.floor(player.x) || game.flow.y !== Math.floor(player.y)) {
      game.flow = buildFlow(game);
    }
    const surface = terrain(Math.floor(player.x), Math.floor(player.y));
    const gravel = surface === 'gravel' || surface === 'bridge';
    const quiet = surface === 'grass' || surface === 'field';
    let footsteps = 0;
    if (running) footsteps = gravel ? 8.1 : quiet ? 5.6 : 6.6;
    else if (player.moving && gravel) footsteps = game.crouching ? 1.65 : 4.4;
    replenish(game);
    advanceHordes(game, delta);
    for (const zombie of game.zombies) {
      const companion = game.closestCompanion?.(zombie);
      if (companion) {
        game.withCompanion(companion, () => {
          if (
            game.flow?.x !== Math.floor(game.player.x) ||
            game.flow?.y !== Math.floor(game.player.y)
          )
            game.flow = buildFlow(game);
          updateZombie(game, zombie, delta, 0);
        });
      } else {
        if (!game.flow) game.flow = buildFlow(game);
        updateZombie(game, zombie, delta, footsteps);
      }
    }
  }
  if (game.sleep) advanceSleep(game, delta, previousHealth, actorOnly);
  if (player.infection?.turnAt <= game.elapsed || (!player.health && player.infection)) {
    game.deathCause ??= 'infection';
    player.turned = true;
    player.health = 0;
    if (game.vehicle) {
      const exit = carStances(game.vehicle).find(({ x, y }) => !game.blocked(x, y));
      if (exit) Object.assign(player, exit);
      game.vehicle.moving = false;
      game.vehicle.speed = 0;
      game.vehicle = null;
    }
    game.phase = 'lost';
    report(game, 'Персонаж превратился в заражённого.', 'danger');
  } else if (!player.health) {
    game.phase = 'lost';
  }
}
