import {
  createGame,
  deathCauses,
  gameMinute,
  maxSleepMinutes,
  prepareCorpse,
  startMinute,
} from './simulation.mjs';
import { indoorSpawn } from './spawn.mjs';
import { shelfLife } from './food.mjs';
import { items, pickup } from './items.mjs';
import { bracePosition, furnitureAt, originalFurniture } from './furniture.mjs';
import { campFuelSeconds, cookedItems, cookSeconds, makeBedroll, maxCampfires } from './camp.mjs';
import {
  cutsToFell,
  doors,
  furniture,
  furnitureBoards,
  parkedCars,
  size,
  supplies,
  trees,
  windows,
} from './world.mjs';

const version = 2;
const keyFor = ({ kind, x, y, axis }) => `${kind}:${x}:${y}${axis ? ':' + axis : ''}`;
const locate = (entries) => new Map(entries.map((entry) => [keyFor(entry), entry]));
const loot = locate(supplies);
const panes = locate(windows);
const doorways = locate(doors);
const openings = locate([...doors, ...windows]);
const treeTargets = locate(trees);
const furnitureTargets = locate(furniture);
const vehicleKeys = parkedCars.map(keyFor);
const vehicleFields = [
  'x',
  'y',
  'angle',
  'curvature',
  'speed',
  'durability',
  'locked',
  'doorOpen',
  'glassBroken',
  'glassOpen',
  'glassHits',
  'running',
  'moving',
  'bump',
  'nextNoise',
];
const zombiesFields = [
  'x',
  'y',
  'index',
  'health',
  'heading',
  'patrol',
  'moving',
  'alerted',
  'lastSeen',
  'cooldown',
  'recoil',
  'formation',
];
const playerNumbers = ['health', 'stamina', 'food', 'water', 'heading', 'swing', 'hit', 'bleeding'];
const phases = ['ready', 'playing', 'lost'];
const missionEvents = new Set([
  'Припасы пополнены. Предохранитель ×1.',
  'Подойдите ближе к ящику, окну или пульту.',
  'Передача идёт. Продержитесь до конца.',
  'Эфир открыт. Держитесь, пока идёт передача.',
  'Для пульта нужен предохранитель из мастерской.',
  'Сигнал принят. Смена окончена.',
]);

function requireSave(condition) {
  if (!condition) throw new Error('Сохранение повреждено или несовместимо с этой версией игры.');
}

function restoreKey(index, key) {
  const value = index.get(key);
  requireSave(value);
  return value;
}

function rows(value, max) {
  requireSave(Array.isArray(value) && value.length <= max);
  return value;
}

function plain(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

const validWetness = (n) => Number.isFinite(n) && n >= 0 && n <= 100;
function checkWetCoats(data, stock) {
  requireSave(
    plain(data) &&
      Object.entries(data).every(
        ([key, amounts]) =>
          items[key]?.slot === 'coat' &&
          Array.isArray(amounts) &&
          amounts.length <= (stock?.[key] ?? 0) &&
          amounts.every(validWetness),
      ),
  );
}

function worldPoint(value) {
  return (
    plain(value) &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y) &&
    value.x >= 0 &&
    value.y >= 0 &&
    value.x < size.width &&
    value.y < size.height
  );
}

function pack(entity, fields) {
  return fields.map((field) => entity[field] ?? null);
}

function unpack(values, fields) {
  requireSave(Array.isArray(values) && values.length === fields.length);
  return Object.fromEntries(fields.map((field, index) => [field, values[index]]));
}

function packClimb(climb) {
  return climb ? { ...climb, window: keyFor(climb.window) } : null;
}

function unpackClimb(climb) {
  if (!climb) return null;
  requireSave(plain(climb) && [climb.from, climb.stand, climb.to].every(worldPoint));
  requireSave(
    Number.isFinite(climb.duration) && climb.duration > 0 && Number.isFinite(climb.progress),
  );
  return { ...climb, window: restoreKey(panes, climb.window) };
}

export function savedBed(game, key) {
  const original = furnitureTargets.get(key);
  if (original?.kind === 'bed' && !game.brokenFurniture.has(original))
    return furnitureAt(game, original);
  return game.bedrolls.find((b) => keyFor(b) === key);
}

export function captureSurvivor(game) {
  const carIndex = game.vehicle ? game.vehicles.indexOf(game.vehicle) : -1;
  return {
    phase: game.phase,
    vehicle: carIndex < 0 ? null : vehicleKeys[carIndex],
    log: game.log,
    sleep: game.sleep ? [keyFor(originalFurniture(game.sleep.bed)), game.sleep.remaining] : null,
    deathCause: game.deathCause,
    player: {
      ...game.player,
      attackedAt: Number.isFinite(game.player.attackedAt) ? game.player.attackedAt : null,
      climb: packClimb(game.player.climb),
      wounds: game.player.wounds.map((wound) => ({
        ...wound,
        inflammationAt: Number.isFinite(wound.inflammationAt) ? wound.inflammationAt : null,
      })),
    },
    inventory: game.inventory,
    equipment: game.equipment,
  };
}

export function captureGame(game) {
  return {
    ...captureSurvivor(game),
    version,
    elapsed: game.elapsed,
    nextArrival: game.nextArrival,
    weatherSeed: game.weatherSeed,
    gridSince: game.gridSince,
    pins: game.pins,
    caches: game.caches.map(({ x, y, author, minute }) => ({ x, y, author, minute })),
    retiredKills: game.retiredKills,
    sleepMinutes: game.sleepMinutes,
    pickups: [...game.pickups].map(({ x, y, key, expires, wetness }) =>
      wetness
        ? [x, y, key, null, wetness]
        : expires === undefined
          ? [x, y, key]
          : [x, y, key, expires],
    ),
    alarms: game.alarms,
    shopAlarms: [...game.shopAlarms].map(([door, until]) => [keyFor(door), until]),
    sounds: game.sounds,
    opened: [...game.opened].filter((target) => target.kind !== 'corpse').map(keyFor),
    fridgePower: [...game.fridgePower].map(([fridge, power]) => [keyFor(fridge), power]),
    containerCoats: [...game.containerCoats].map(([item, coats]) => [keyFor(item), coats]),
    containerDates: [...game.containerDates].map(([item, dates]) => [keyFor(item), dates]),
    containerItems: [...game.containerItems]
      .filter(([item]) => item.kind !== 'corpse')
      .map(([item, left]) => [keyFor(item), left]),
    windows: [...game.windows].map(([item, pane]) => [keyFor(item), pane]),
    curtains: [...game.curtains].map(keyFor),
    doors: [...game.doors].map(([item, door]) => [keyFor(item), door]),
    barricades: [...game.barricades].map(([item, hits]) => [keyFor(item), hits]),
    gatheredBranches: [...game.gatheredBranches].map(([tree, day]) => [keyFor(tree), day]),
    treeCuts: [...game.treeCuts].map(([tree, cuts]) => [keyFor(tree), cuts]),
    brokenFurniture: [...game.brokenFurniture].map(keyFor),
    movedFurniture: [...game.movedFurniture].map(([prop, { x, y }]) => [keyFor(prop), x, y]),
    doorBraces: [...game.doorBraces].map(([door, { prop, hits }]) => [
      keyFor(door),
      keyFor(prop),
      hits,
    ]),
    bedrolls: game.bedrolls.map(({ x, y }) => [x, y]),
    campfires: [...game.campfires, game.stove].map(({ x, y, until, job, garment }) => [
      x,
      y,
      until,
      job,
      garment ?? null,
    ]),
    wildlife: game.wildlife.map(({ x, y, returnAt }) => [x, y, returnAt]),
    vehicles: game.vehicles.map((car, index) => [vehicleKeys[index], pack(car, vehicleFields)]),
    hordes: game.hordes,
    zombies: game.zombies.map((zombie) => [
      pack(zombie, zombiesFields),
      zombie.horde?.index ?? null,
      packClimb(zombie.climb),
      ...(zombie.kind === 'corpse'
        ? [game.opened.has(zombie) ? {} : (game.containerItems.get(zombie) ?? null)]
        : []),
    ]),
  };
}

export function restoreGame(save) {
  requireSave(plain(save) && (save.version === 1 || save.version === version));
  const legacy = save.version === 1;
  const phase = legacy && save.phase === 'won' ? 'playing' : save.phase;
  requireSave(phases.includes(phase) && Number.isFinite(save.elapsed) && save.elapsed >= 0);
  requireSave(
    worldPoint(save.player) && playerNumbers.every((key) => Number.isFinite(save.player[key])),
  );
  requireSave(plain(save.inventory) && plain(save.equipment));
  requireSave(
    items[save.equipment.pack]?.slot === 'pack' && items[save.equipment.coat]?.slot === 'coat',
  );

  for (const value of [save.player.wetness, save.player.warmth, save.player.fatigue])
    requireSave(value === undefined || (Number.isFinite(value) && value >= 0 && value <= 100));
  const game = createGame();
  game.phase = phase;
  game.elapsed = save.elapsed;
  game.nextArrival = save.nextArrival ?? game.elapsed + 150;
  game.retiredKills = save.retiredKills ?? 0;
  requireSave(
    Number.isFinite(game.nextArrival) &&
      game.nextArrival >= 0 &&
      Number.isSafeInteger(game.retiredKills) &&
      game.retiredKills >= 0,
  );
  game.sleepMinutes = save.sleepMinutes ?? 0;
  requireSave(Number.isFinite(game.sleepMinutes) && game.sleepMinutes >= 0);
  game.weatherSeed = save.weatherSeed ?? 0;
  game.gridSince = save.gridSince ?? gameMinute(game);
  requireSave(
    Number.isInteger(game.weatherSeed) &&
      game.weatherSeed >= 0 &&
      game.weatherSeed <= 65535 &&
      Number.isSafeInteger(game.gridSince) &&
      game.gridSince >= startMinute &&
      game.gridSince <= gameMinute(game),
  );
  const validAnnotation = (p) =>
    worldPoint(p) &&
    typeof p.author === 'string' &&
    p.author.length <= 80 &&
    Number.isSafeInteger(p.minute) &&
    p.minute >= startMinute &&
    p.minute <= gameMinute(game);
  game.pins = rows(save.pins ?? [], 96);
  requireSave(
    game.pins.every(
      (p) =>
        validAnnotation(p) &&
        typeof p.label === 'string' &&
        p.label.length > 0 &&
        p.label.length <= 48,
    ),
  );
  game.caches = rows(save.caches ?? [], 48).map((p) => {
    requireSave(validAnnotation(p));
    return {
      kind: 'cache',
      name: 'Тайник',
      x: p.x,
      y: p.y,
      author: p.author,
      minute: p.minute,
      items: {},
    };
  });
  const containers = new Map([...loot, ...locate(game.caches)]);
  requireSave(containers.size === loot.size + game.caches.length);
  if (save.deathCause != null) {
    requireSave(
      phase === 'lost' &&
        typeof save.deathCause === 'string' &&
        Object.hasOwn(deathCauses, save.deathCause),
    );
    game.deathCause = save.deathCause;
  } else if (phase === 'lost' && save.player.turned) {
    game.deathCause = 'infection';
  }
  const wounds = rows(save.player.wounds, 512).map((wound) => {
    requireSave(
      plain(wound) &&
        ['scratch', 'cut', 'bite'].includes(wound.type) &&
        typeof wound.part === 'string',
    );
    return { ...wound, inflammationAt: wound.inflammationAt ?? Infinity };
  });
  game.player = {
    ...game.player,
    ...save.player,
    attackedAt: save.player.attackedAt ?? -Infinity,
    climb: unpackClimb(save.player.climb),
    wounds,
  };
  const hotbar = game.player.hotbar;
  requireSave(
    Array.isArray(hotbar) &&
      hotbar.length === 9 &&
      hotbar.every((k) => k === null || (typeof k === 'string' && Object.hasOwn(items, k))) &&
      new Set(hotbar.filter(Boolean)).size === hotbar.filter(Boolean).length,
  );
  game.player.hotbar = [...hotbar];
  for (const key of Object.keys(items)) {
    const amount = save.inventory[key];
    requireSave(amount === undefined || (Number.isSafeInteger(amount) && amount >= 0));
    game.inventory[key] = amount ?? 0;
  }
  if (save.player.freshSince === undefined) game.player.freshSince = gameMinute(game);
  requireSave(
    Number.isFinite(game.player.freshSince) &&
      typeof game.player.foodPoisoned === 'boolean' &&
      plain(game.player.foodDates) &&
      !Array.isArray(game.player.foodDates),
  );
  for (const [key, dates] of Object.entries(game.player.foodDates)) {
    requireSave(
      shelfLife(key) > 0 &&
        Array.isArray(dates) &&
        dates.length <= game.inventory[key] &&
        dates.every((d, i) => Number.isFinite(d) && (!i || d >= dates[i - 1])),
    );
  }
  game.equipment = {
    pack: save.equipment.pack,
    under: save.equipment.under ?? 'shirt',
    coat: save.equipment.coat,
    flashlight: Boolean(save.equipment.flashlight),
    gloves: Boolean(save.equipment.gloves),
    weapon: save.equipment.weapon ?? null,
  };
  requireSave(items[game.equipment.under]?.slot === 'under');
  const { weapon } = game.equipment;
  requireSave(
    weapon === null ||
      (typeof weapon === 'string' &&
        Object.hasOwn(items, weapon) &&
        (items[weapon].melee || items[weapon].ranged) &&
        game.inventory[weapon]),
  );

  game.pickups = new Set(
    rows(save.pickups, 2500).map(([x, y, key, expires, wetness]) => {
      requireSave(
        worldPoint({ x, y }) &&
          Object.hasOwn(items, key) &&
          (expires == null || (shelfLife(key) > 0 && Number.isFinite(expires))) &&
          (wetness === undefined || (items[key]?.slot === 'coat' && validWetness(wetness))),
      );
      const p = pickup(key, x, y);
      if (expires != null) p.expires = expires;
      if (wetness) p.wetness = wetness;
      return p;
    }),
  );
  game.alarms = rows(save.alarms, 500);
  game.sounds = rows(save.sounds, 12);
  game.opened = new Set(
    rows(save.opened, containers.size).map((key) => restoreKey(containers, key)),
  );
  const restoreMap = (entries, index) =>
    new Map(rows(entries, index.size).map(([key, value]) => [restoreKey(index, key), value]));
  game.shopAlarms = restoreMap(save.shopAlarms ?? [], doorways);
  for (const [door, until] of game.shopAlarms)
    requireSave(door.alarmed && Number.isFinite(until) && until >= 0 && until <= game.elapsed + 12);
  game.fridgePower = restoreMap(save.fridgePower ?? [], loot);
  for (const [fridge, power] of game.fridgePower) {
    requireSave(
      fridge.fridge &&
        plain(power) &&
        typeof power.powered === 'boolean' &&
        (power.warmMinutes === undefined ||
          (Number.isFinite(power.warmMinutes) &&
            power.warmMinutes >= 0 &&
            power.warmMinutes <= 60)) &&
        Number.isFinite(power.since) &&
        power.since >= startMinute &&
        power.since <= gameMinute(game) &&
        Number.isFinite(power.offset) &&
        power.offset >= 0 &&
        power.offset <= power.since - startMinute,
    );
  }
  game.containerItems = restoreMap(save.containerItems, containers);
  for (const stock of game.containerItems.values())
    requireSave(
      plain(stock) &&
        !Array.isArray(stock) &&
        Object.entries(stock).every(
          ([k, n]) => Object.hasOwn(items, k) && Number.isSafeInteger(n) && n >= 0 && n <= 65536,
        ),
    );
  checkWetCoats(game.player.wetCoats, game.inventory);
  game.containerCoats = restoreMap(save.containerCoats ?? [], containers);
  for (const [container, coats] of game.containerCoats)
    checkWetCoats(coats, game.containerItems.get(container));
  game.containerDates = restoreMap(save.containerDates ?? [], containers);
  for (const [container, dates] of game.containerDates) {
    requireSave(plain(dates) && !Array.isArray(dates));
    for (const [key, portions] of Object.entries(dates))
      requireSave(
        shelfLife(key) > 0 &&
          Array.isArray(portions) &&
          portions.length === game.containerItems.get(container)?.[key] &&
          portions.every((d, i) => Number.isFinite(d) && (!i || d >= portions[i - 1])),
      );
  }
  game.windows = restoreMap(save.windows, panes);
  game.doors = restoreMap(save.doors, doorways);
  game.barricades = restoreMap(save.barricades, openings);
  // Старые деревья под новой станцией и просекой больше не существуют.
  const restoreTrees = (entries) => {
    const retained = rows(entries ?? [], treeTargets.size + 96).filter(([key]) => {
      if (treeTargets.has(key) || save.weatherSeed !== undefined || typeof key !== 'string')
        return true;
      const [kind, x, y] = key.split(':');
      return !(kind === 'tree' && +x >= 68 && +x < 116 && +y >= 44 && +y < 57);
    });
    return restoreMap(retained, treeTargets);
  };
  game.gatheredBranches = restoreTrees(save.gatheredBranches);
  for (const day of game.gatheredBranches.values())
    requireSave(Number.isSafeInteger(day) && day >= 0);
  game.treeCuts = restoreTrees(save.treeCuts);
  for (const cuts of game.treeCuts.values()) {
    requireSave(Number.isInteger(cuts) && cuts > 0 && cuts <= cutsToFell);
  }
  game.brokenFurniture = new Set(
    rows(save.brokenFurniture ?? [], furnitureTargets.size).map((key) =>
      restoreKey(furnitureTargets, key),
    ),
  );
  for (const row of rows(save.movedFurniture ?? [], furnitureTargets.size)) {
    requireSave(Array.isArray(row) && row.length === 3);
    const [key, x, y] = row;
    const prop = restoreKey(furnitureTargets, key);
    requireSave(
      worldPoint({ x, y }) && !game.brokenFurniture.has(prop) && !game.movedFurniture.has(prop),
    );
    game.movedFurniture.set(prop, { ...prop, x, y, origin: prop });
  }
  const bracing = new Set();
  for (const row of rows(save.doorBraces ?? [], doorways.size)) {
    requireSave(Array.isArray(row) && row.length === 3);
    const [key, furnitureKey, hits] = row;
    const door = restoreKey(doorways, key);
    const prop = restoreKey(furnitureTargets, furnitureKey);
    const position = game.movedFurniture.get(prop);
    const expected = bracePosition(door, prop);
    requireSave(
      !game.doorBraces.has(door) &&
        !bracing.has(prop) &&
        position &&
        position.x === expected.x &&
        position.y === expected.y &&
        game.doors.get(door)?.mode === 'closed' &&
        Number.isInteger(hits) &&
        hits > 0 &&
        hits <= furnitureBoards[prop.kind] * 3,
    );
    game.doorBraces.set(door, { prop, hits });
    bracing.add(prop);
  }
  game.campfires = rows(save.campfires ?? [], maxCampfires + 1).map((row) => {
    requireSave(Array.isArray(row) && (row.length === 4 || row.length === 5));
    const [x, y, until, job, garment] = row;
    requireSave(
      garment == null ||
        (items[garment.key]?.slot === 'coat' &&
          garment.key !== 'noCoat' &&
          Number.isFinite(garment.wetness) &&
          garment.wetness >= 0 &&
          garment.wetness <= 100),
    );
    requireSave(
      worldPoint({ x, y }) &&
        Number.isFinite(until) &&
        until >= 0 &&
        until <= game.elapsed + campFuelSeconds * 2,
    );
    requireSave(
      job === null ||
        (plain(job) &&
          Object.hasOwn(cookedItems, job.key) &&
          (job.expires === undefined || Number.isFinite(job.expires)) &&
          Number.isFinite(job.readyAt) &&
          job.readyAt > game.elapsed &&
          job.readyAt <= game.elapsed + cookSeconds),
    );
    return { kind: 'campfire', name: 'Костёр', x, y, until, job, ...(garment && { garment }) };
  });
  const stoveIndex = game.campfires.findIndex((f) => f.x === game.stove.x && f.y === game.stove.y);
  if (stoveIndex >= 0) {
    const [restored] = game.campfires.splice(stoveIndex, 1);
    Object.assign(game.stove, restored, { name: 'Печь лесничего' });
  }
  requireSave(game.campfires.length <= maxCampfires);
  if (save.wildlife !== undefined) {
    const wildlife = rows(save.wildlife, game.wildlife.length);
    requireSave(wildlife.length === game.wildlife.length);
    for (const [index, row] of wildlife.entries()) {
      requireSave(Array.isArray(row) && row.length === 3);
      const [x, y, returnAt] = row;
      requireSave(
        worldPoint({ x, y }) &&
          Number.isFinite(returnAt) &&
          returnAt >= 0 &&
          returnAt <= game.elapsed + 105,
      );
      Object.assign(game.wildlife[index], { x, y, returnAt });
    }
  }
  game.curtains = new Set(rows(save.curtains, panes.size).map((key) => restoreKey(panes, key)));

  const cars = new Map(game.vehicles.map((car, index) => [vehicleKeys[index], car]));
  for (const [key, values] of rows(save.vehicles, cars.size)) {
    const car = unpack(values, vehicleFields);
    requireSave(worldPoint(car) && Number.isFinite(car.angle) && Number.isFinite(car.speed));
    Object.assign(restoreKey(cars, key), car);
  }
  game.vehicle = save.vehicle === null ? null : restoreKey(cars, save.vehicle);
  game.bedrolls = rows(save.bedrolls ?? [], 2500).map((row) => {
    requireSave(Array.isArray(row) && row.length === 2);
    const bed = makeBedroll(...row);
    requireSave(worldPoint(bed));
    return bed;
  });
  if (save.sleep != null) {
    requireSave(Array.isArray(save.sleep) && save.sleep.length === 2);
    const [key, remaining] = save.sleep;
    const bed = savedBed(game, key);
    requireSave(
      phase === 'playing' &&
        bed &&
        !game.vehicle &&
        !game.player.climb &&
        Number.isFinite(remaining) &&
        remaining > 0 &&
        remaining <= maxSleepMinutes,
    );
    game.sleep = { bed, remaining };
  }

  game.hordes = rows(save.hordes, 64);
  const hordes = new Map();
  for (const group of game.hordes) {
    requireSave(
      worldPoint(group.anchor) && worldPoint(group.point) && Number.isSafeInteger(group.index),
    );
    hordes.set(group.index, group);
  }
  game.zombies = rows(save.zombies, 2500).map(([values, group, climb, stock]) => {
    const zombie = unpack(values, zombiesFields);
    requireSave(
      worldPoint(zombie) && Number.isFinite(zombie.health) && Number.isSafeInteger(zombie.index),
    );
    if (group !== null) zombie.horde = restoreKey(hordes, group);
    if (!zombie.health) {
      prepareCorpse(zombie);
      if (stock != null) {
        requireSave(
          plain(stock) &&
            Object.entries(stock).every(
              ([key, count]) => Object.hasOwn(zombie.items, key) && count === zombie.items[key],
            ),
        );
        if (Object.keys(stock).length) game.containerItems.set(zombie, stock);
        else game.opened.add(zombie);
      }
    } else if (climb) zombie.climb = unpackClimb(climb);
    return zombie;
  });
  const log = rows(save.log, 5);
  requireSave(log.length && log.every((entry) => plain(entry) && typeof entry.text === 'string'));
  const currentLog = legacy ? log.filter((entry) => !missionEvents.has(entry.text)) : log;
  if (currentLog.length) game.log = currentLog;
  if (
    save.weatherSeed === undefined &&
    !game.vehicle &&
    !game.sleep &&
    !game.player.climb &&
    game.player.x >= 68 &&
    game.player.x < 116 &&
    game.player.y >= 44 &&
    game.player.y < 57 &&
    game.blocked(game.player.x, game.player.y)
  ) {
    const nearby = indoorSpawn(game, game.player);
    if (nearby) Object.assign(game.player, nearby);
  }
  return game;
}
