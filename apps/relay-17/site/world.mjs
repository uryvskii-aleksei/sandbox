import { pickup } from './items.mjs';
import {
  noise,
  regionalBuildings,
  winterPlaces,
  regionalProps,
  regionalSupplies,
  regionalSurface,
  regionalZombies,
  riverbank,
  roadFlags,
  size,
  starterSector,
} from './region.mjs';

export { districts, noise, roadFlags, size } from './region.mjs';
export const spawn = { x: 14.3, y: 14.5 };

export const buildings = [
  { x: 16, y: 5, w: 8, h: 6, kind: 'shop', door: 18 },
  { x: 5, y: 14, w: 7, h: 6, kind: 'clinic', door: 9 },
  { x: 5, y: 4, w: 6, h: 5, kind: 'house', door: 8 },
  { x: 17, y: 19, w: 5, h: 5, kind: 'house', door: 19 },
  { x: 32, y: 5, w: 7, h: 5, kind: 'shop', door: 35 },
  { x: 42, y: 15, w: 7, h: 6, kind: 'store', door: 45, alarmed: true },
  { x: 23, y: 26, w: 6, h: 5, kind: 'shop', door: 26 },
  { x: 30, y: 25, w: 7, h: 6, kind: 'house', door: 33 },
  ...regionalBuildings,
];

export const supplies = [
  { x: 15.6, y: 15.2, kind: 'crate', name: 'Полевой ящик', items: { food: 1, boards: 2 } },
  { x: 20.35, y: 7.65, kind: 'bench', name: 'Верстак', items: { boards: 2 } },
  { x: 19.6, y: 8.7, kind: 'crate', name: 'Ящик в мастерской', items: { water: 1, gloves: 1 } },
  {
    x: 8.7,
    y: 17.05,
    kind: 'cabinet',
    name: 'Медицинский шкаф',
    items: { med: 2, medkit: 1, antiseptic: 2, charcoal: 2 },
  },
  {
    x: 7.1,
    y: 6.6,
    kind: 'crate',
    name: 'Кухонный шкаф',
    items: { water: 1, food: 2, alarm: 1, daypack: 1 },
  },
  {
    x: 19.8,
    y: 21.4,
    kind: 'crate',
    name: 'Шкаф охраны',
    items: { water: 1, med: 1, workcoat: 1, boards: 2 },
  },
  {
    x: 36.4,
    y: 7.65,
    kind: 'cabinet',
    name: 'Шкаф на АЗС',
    items: { water: 2, med: 1, raincoat: 1 },
  },
  {
    x: 45.7,
    y: 17.3,
    kind: 'crate',
    name: 'Запасы магазина',
    items: { food: 3, water: 2, bar: 2 },
  },
  {
    x: 25.8,
    y: 28.3,
    kind: 'crate',
    name: 'Ящик на складе',
    items: { food: 1, med: 2, hikingpack: 1, antiseptic: 2 },
  },
  {
    x: 34.1,
    y: 27.4,
    kind: 'crate',
    name: 'Запасы на лесопилке',
    items: { water: 2, food: 1, boards: 4 },
  },
  {
    x: 21,
    y: 7.05,
    kind: 'toolbox',
    name: 'Инструменты мастерской',
    items: { hammer: 1, nails: 3 },
  },
  {
    x: 33.6,
    y: 28.85,
    kind: 'toolbox',
    name: 'Инструменты лесопилки',
    items: { axe: 1, saw: 1, nails: 3 },
  },
  { x: 20.65, y: 22.3, kind: 'crate', name: 'Ящик в комнате охраны', items: { bat: 1 } },
  { x: 34.2, y: 7.05, kind: 'toolbox', name: 'Инструменты АЗС', items: { crowbar: 1, nails: 2 } },
  {
    x: 47.3,
    y: 19.2,
    kind: 'cabinet',
    fridge: true,
    name: 'Холодильник магазина',
    items: { apple: 2, rawMeat: 1 },
  },
  ...regionalSupplies,
  {
    x: 13.7,
    y: 13.2,
    kind: 'toolbox',
    name: 'Походный набор',
    items: { lighter: 1, bottle: 1, boards: 1, bedroll: 1 },
  },
  {
    x: 24.9,
    y: 13.35,
    kind: 'crate',
    name: 'Ящик егеря',
    items: { huntingBow: 1, arrows: 5 },
  },
  {
    x: 35.25,
    y: 28.35,
    kind: 'toolbox',
    name: 'Снаряжение лесника',
    items: { machete: 1, arrows: 3 },
  },
];

export const looseItems = [
  pickup('radio', 24.1, 16.8),
  pickup('flashlight', 15.2, 13.8),
  pickup('bar', 16.7, 15.5),
  pickup('gloves', 37.25, 8.9),
  pickup('alarm', 33.8, 28.1),
  pickup('medkit', 46.4, 19.4),
  pickup('bar', 25.9, 17.25),
];

export const landmarks = [
  ...winterPlaces,
  ...regionalBuildings
    .filter((building) => building.service)
    .map(({ door, y, h, service }) => ({
      x: door + 0.5,
      y: y + h + 0.6,
      label: service,
    })),
  { x: 19.5, y: 11.3, label: 'Мастерская' },
  { x: 8.5, y: 20.55, label: 'Медпункт' },
  { x: 25.05, y: 17.35, label: 'Радиовышка' },
  { x: 35.45, y: 10.4, label: 'АЗС' },
  { x: 45.5, y: 21.35, label: 'Магазин' },
  { x: 26.25, y: 31.4, label: 'Склад' },
  { x: 33.65, y: 31.35, label: 'Лесопилка' },
  { x: 15.95, y: 40.6, label: 'Речной мост' },
];

const tower = { x: 25.8, y: 15.9, kind: 'tower', solid: [0.82, 0.82] };

export const zombieSpawns = [
  [13.7, 8.2],
  [15.7, 21.5],
  [4.8, 22.3],
  [54.7, 12.4],
  [58.4, 17.3],
  [37.5, 25.5],
  [29.6, 25.1],
  [27.3, 15.4],
  [9.3, 7.2],
  [23.4, 4.1],
  [27.3, 11.9],
  [11.6, 28.1],
  [6.8, 25.6],
  [27, 22.1],
  [34.3, 11.5],
  [36.8, 6],
  [42.5, 13.2],
  [44.5, 18.3],
  [46.2, 23.3],
  [39, 27.1],
  [35.3, 29.1],
  [33.65, 33.6],
  [27.2, 31.45],
  [20, 32.7],
  [12.55, 36.25],
  [19, 41.6],
  ...regionalZombies,
];

export const directions = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

const buildingTiles = Array(size.width * size.height);
const doorTiles = new Map();
const shopSensors = new Map();
export const doors = [];
for (const room of buildings) {
  const { x, y, w, h, door, alarmed } = room;
  const entry = {
    x: door + 0.5,
    y: y + h - 0.34,
    axis: 'x',
    kind: 'door',
    name: 'Дверь',
    sides: [
      { x: door + 0.5, y: y + h - 1.02 },
      { x: door + 0.5, y: y + h + 0.34 },
    ],
  };
  doors.push(entry);
  if (alarmed) {
    entry.alarmed = true;
    const sensor = { x, y, right: x + w, bottom: y + h, door: entry };
    for (let row = y; row < y + h; row++)
      for (let col = x; col < x + w; col++) shopSensors.set(row * size.width + col, sensor);
  }
  doorTiles.set((y + h - 1) * size.width + door, entry);
  for (let row = y; row < y + h; row++) {
    for (let column = x; column < x + w; column++) buildingTiles[row * size.width + column] = room;
  }
}

export const interiorAt = ({ x, y }) => buildingTiles[Math.floor(y) * size.width + Math.floor(x)];
export function weatherVisibility(from, to, sight) {
  const room = interiorAt(from);
  return room && room === interiorAt(to) ? Infinity : sight;
}

export function doorAt(x, y) {
  return doorTiles.get(y * size.width + x);
}

export function shopAlarmAt(x, y) {
  const room = shopSensors.get(Math.floor(y) * size.width + Math.floor(x));
  if (
    room &&
    x > room.x + 0.34 &&
    x < room.right - 0.34 &&
    y > room.y + 0.34 &&
    y < room.bottom - 0.34
  )
    return room.door;
}

export function isDoorTile(x, y) {
  return Boolean(doorAt(x, y));
}

function groundType(x, y) {
  const inside = buildingTiles[y * size.width + x];
  if (inside) return inside.kind;
  const road = roadFlags(x, y);
  const bank = riverbank(x);
  if (y >= bank && y < bank + 4) return road & 1 ? 'bridge' : 'water';
  if (road) return 'road';
  if (y === bank - 1 || y === bank + 4) return 'bank';
  if (x >= starterSector.width || y >= starterSector.height)
    return regionalSurface(x, y) || 'grass';
  if (
    (x >= 42 && x < 49 && y >= 21 && y < 24) ||
    (x >= 32 && x < 39 && y === 10) ||
    (x >= 30 && x < 37 && y >= 34 && y < 36)
  )
    return 'yard';
  if ((x === 36 || x === 40) && y >= 13 && y < 34) return 'gravel';
  if (x >= 23 && x < 28 && y >= 14 && y < 18) return 'yard';
  if (x === 12 || x === 16 || y === 10 || y === 14) return 'gravel';
  if (
    (x >= 6 && x < 11 && y >= 20 && y < 22) ||
    (x >= 17 && x < 21 && y === 18) ||
    (x >= 16 && x <= 20 && y === 24)
  ) {
    return 'gravel';
  }
  return 'grass';
}

const ground = Array.from({ length: size.width * size.height }, (_, index) =>
  groundType(index % size.width, Math.floor(index / size.width)),
);

export function terrain(x, y) {
  return ground[y * size.width + x];
}

const walls = [];
for (const { x, y, w, h, kind, door } of buildings) {
  for (let column = x; column < x + w; column++) {
    walls.push({ x: column + 0.5, y: y + 0.34, axis: 'x', kind, back: true });
    if (column !== door) {
      walls.push({ x: column + 0.5, y: y + h - 0.34, axis: 'x', kind, back: false });
    }
  }
  for (let row = y; row < y + h; row++) {
    walls.push({ x: x + 0.34, y: row + 0.5, axis: 'y', kind, back: true });
    walls.push({ x: x + w - 0.34, y: row + 0.5, axis: 'y', kind, back: false });
  }
}

export { walls };

const scenery = [
  { x: 12.5, y: 15.8, kind: 'car', color: '#8e5034', solid: [0.94, 1.84] },
  { x: 14, y: 19.9, kind: 'car', color: '#6f7365', solid: [0.94, 1.84] },
  { x: 27.75, y: 24.5, kind: 'car', color: '#777e56', solid: [0.94, 1.84] },
  { x: 48.5, y: 32.6, kind: 'car', color: '#8c775a', solid: [0.94, 1.84] },
  { x: 16.9, y: 6, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 22.9, y: 6.5, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 22.9, y: 8, kind: 'barrels' },
  { x: 16.9, y: 8.6, kind: 'barrels' },
  { x: 6.3, y: 15.5, kind: 'bed', solid: [0.65, 1.2] },
  { x: 7.55, y: 15.5, kind: 'bed', solid: [0.65, 1.2] },
  { x: 10.9, y: 16, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 6.25, y: 5.5, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 9.4, y: 6, kind: 'table', solid: [0.75, 0.75] },
  { x: 18.25, y: 20.55, kind: 'table', solid: [0.75, 0.75] },
  { x: 9.4, y: 7.05, kind: 'chair', solid: [0.43, 0.43] },
  { x: 18.25, y: 21.55, kind: 'chair', solid: [0.43, 0.43] },
  { x: 11.75, y: 10.55, kind: 'lamp' },
  { x: 16.35, y: 15.55, kind: 'lamp' },
  { x: 21.45, y: 11.15, kind: 'lamp' },
  { x: 23.45, y: 17.55, kind: 'lamp' },
  { x: 16.9, y: 16.15, kind: 'barrels' },
  { x: 24.8, y: 17.75, kind: 'barrels' },
  { x: 13.05, y: 10.4, kind: 'bollard' },
  { x: 15.94, y: 13.62, kind: 'bollard' },
  { x: 15.94, y: 14, kind: 'bollard' },
  { x: 14.1, y: 9.45, kind: 'roadSign' },
  { x: 12.15, y: 17.9, kind: 'rubble' },
  { x: 16.35, y: 14.95, kind: 'rubble' },
  { x: 7.1, y: 16.2, kind: 'rubble' },
  { x: 33.35, y: 10.55, kind: 'pump', solid: [0.42, 0.44] },
  { x: 34.38, y: 10.55, kind: 'pump', solid: [0.42, 0.44] },
  { x: 37.05, y: 10.55, kind: 'pump', solid: [0.42, 0.44] },
  { x: 36.75, y: 13.6, kind: 'car', color: '#92664c', solid: [0.94, 1.84] },
  { x: 32.9, y: 6.15, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 38.15, y: 6.7, kind: 'barrels' },
  { x: 36.7, y: 9.9, kind: 'lamp' },
  { x: 43.15, y: 16.3, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 46.3, y: 16.35, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 47.65, y: 17, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 47.35, y: 22.2, kind: 'car', color: '#687c77', solid: [0.94, 1.84] },
  { x: 43.25, y: 21.6, kind: 'lamp' },
  { x: 24.3, y: 27.55, kind: 'shelf', solid: [0.6, 0.72] },
  { x: 27.8, y: 27.7, kind: 'barrels' },
  { x: 31.6, y: 27, kind: 'logs', solid: [1.1, 0.64] },
  { x: 35.5, y: 26.4, kind: 'logs', solid: [1.1, 0.64] },
  { x: 35.65, y: 34.85, kind: 'logs', solid: [1.1, 0.64] },
  { x: 34.15, y: 34.85, kind: 'logs', solid: [1.1, 0.64] },
  { x: 32.3, y: 34.75, kind: 'lamp' },
  { x: 15.8, y: 34.4, kind: 'roadSign' },
  ...[13.06, 15.94].flatMap((x) =>
    Array.from({ length: 5 }, (_, index) => ({ x, y: 36.7 + index, kind: 'railing' })),
  ),
  tower,
  { x: 24.5, y: 16.4, kind: 'radio', solid: [0.58, 0.58] },
  ...regionalProps,
];

export const trees = [];
export const cutsToFell = 3;
const treesByCell = new Map();
for (let y = 1; y < size.height - 1; y++) {
  for (let x = 1; x < size.width - 1; x++) {
    if (terrain(x, y) !== 'grass') continue;
    const originalArea = x < 34 && y < 30;
    const edge = originalArea
      ? x < 5 || x > 27 || y < 4 || y > 23
      : y < 4 || x > 49 || y > 33 || (x < 22 && y > 25);
    const reserved =
      (x >= 10 && x <= 17 && y >= 13 && y <= 19) ||
      (x >= 21 && x <= 26 && y >= 13 && y <= 18) ||
      (x >= 5 && x <= 10 && y >= 8 && y <= 10) ||
      (x >= 24 && x <= 36 && y >= 24 && y <= 33) ||
      (x >= 38 && x <= 49 && y >= 13 && y <= 23);
    const outer = x >= starterSector.width || y >= starterSector.height;
    const density = outer
      ? 0.15 + Math.max(0, Math.sin(x * 0.105) * Math.cos(y * 0.112)) * 0.31
      : edge
        ? 0.46
        : 0.1;
    if (reserved || noise(x, y) > density) continue;
    const tree = {
      x: x + 0.25 + noise(x, y, 6) * 0.5,
      y: y + 0.25 + noise(x, y, 7) * 0.5,
      kind: 'tree',
      name: 'Дерево',
      broadleaf: !originalArea && noise(x, y, 9) > 0.53,
      scale: 0.67 + noise(x, y, 3) * 0.58,
      shade: noise(x, y, 5),
      solid: [0.29, 0.29],
    };
    trees.push(tree);
    treesByCell.set(y * size.width + x, [tree]);
  }
}

export const parkedCars = scenery.filter((prop) => prop.kind === 'car');
export const props = [...scenery, ...trees].filter((prop) => prop.kind !== 'car');

export const furnitureBoards = { bed: 3, table: 2, chair: 1 };
export const isFurniture = (prop) => Object.hasOwn(furnitureBoards, prop?.kind);
export const furniture = props.filter(isFurniture);
const furnitureByCell = new Map();
const furnitureNames = { bed: 'Кровать', table: 'Стол', chair: 'Стул' };
for (const prop of furniture) {
  prop.name = furnitureNames[prop.kind];
  indexObject(furnitureByCell, prop);
}

const solids = [
  ...walls.map((wall) => ({
    x: wall.x,
    y: wall.y,
    wall,
    solid: wall.axis === 'x' ? [1, 0.2] : [0.2, 1],
  })),
  ...props.filter((prop) => prop.solid),
  ...supplies.map((prop) => ({ ...prop, solid: [0.56, 0.56] })),
];

const solidsByCell = Array(size.width * size.height);
for (const prop of solids) {
  const [halfWidth, halfHeight] = prop.solid.map((dimension) => dimension / 2 + 0.24);
  for (let y = Math.floor(prop.y - halfHeight); y <= Math.floor(prop.y + halfHeight); y++) {
    for (let x = Math.floor(prop.x - halfWidth); x <= Math.floor(prop.x + halfWidth); x++) {
      (solidsByCell[y * size.width + x] ??= []).push(prop);
    }
  }
}

export function blocked(x, y, radius = 0.2, transparentWindow, ignoreProp) {
  if (x < 0.45 || y < 0.45 || x >= size.width - 0.45 || y >= size.height - 0.45) return true;
  const cell = Math.floor(y) * size.width + Math.floor(x);
  if (ground[cell] === 'water') return true;
  return (
    solidsByCell[cell]?.some(
      (prop) =>
        Math.abs(x - prop.x) < prop.solid[0] / 2 + radius &&
        Math.abs(y - prop.y) < prop.solid[1] / 2 + radius &&
        !ignoreProp?.(prop) &&
        !(transparentWindow && prop.wall?.window && transparentWindow(prop.wall.window, x, y)),
    ) ?? false
  );
}

export function navigationTerrainBlocked(x, y, radius) {
  return blocked(x, y, radius, undefined, isFurniture);
}

export function visible(from, to, margin = 0, obstacle = blocked) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  for (let step = 0.14; step < distance - margin; step += 0.14) {
    const t = step / distance;
    if (obstacle(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, 0)) return false;
  }
  return true;
}

export const windows = [];
const openingsByCell = new Map();

function indexObject(objects, prop) {
  const index = Math.floor(prop.y) * size.width + Math.floor(prop.x);
  if (!objects.has(index)) objects.set(index, []);
  objects.get(index).push(prop);
}

for (const door of doors) indexObject(openingsByCell, door);
for (const wall of walls) {
  const { x, y, axis, back } = wall;
  const along = Math.floor(axis === 'x' ? x : y);
  const workshopFront = axis === 'x' && Math.abs(y - 10.66) < 0.01 && (x === 20.5 || x === 22.5);
  if (!workshopFront && along % 3 !== (back ? 1 : 2)) continue;

  const dx = axis === 'y' ? 0.68 : 0;
  const dy = axis === 'x' ? 0.68 : 0;
  const sides = [
    { x: x - dx, y: y - dy },
    { x: x + dx, y: y + dy },
  ];
  if (sides.some((side) => blocked(side.x, side.y))) continue;

  const window = {
    x,
    y,
    axis,
    sides,
    back,
    kind: 'window',
    name: 'Окно',
    stuck: workshopFront ? x === 22.5 : noise(x, y, 81) < 0.16,
    windy: workshopFront ? x === 20.5 : noise(x, y, 83) < 0.27,
  };
  wall.window = window;
  windows.push(window);
  indexObject(openingsByCell, window);
}

function objectsNear(index, { x, y }, reach) {
  const nearby = [];
  for (
    let row = Math.max(0, Math.floor(y) - reach);
    row <= Math.min(size.height - 1, Math.floor(y) + reach);
    row++
  ) {
    for (
      let col = Math.max(0, Math.floor(x) - reach);
      col <= Math.min(size.width - 1, Math.floor(x) + reach);
      col++
    ) {
      const cell = index.get(row * size.width + col);
      if (cell) nearby.push(...cell);
    }
  }
  return nearby;
}

export function openingsNear(position, reach = 2) {
  return objectsNear(openingsByCell, position, reach);
}

export function treesNear(position, reach = 2) {
  return objectsNear(treesByCell, position, reach);
}

export function furnitureNear(position, reach = 2) {
  return objectsNear(furnitureByCell, position, reach);
}
