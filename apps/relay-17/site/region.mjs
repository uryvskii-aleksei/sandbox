export const size = { width: 384, height: 288 };
export const starterSector = { width: 52, height: 44 };

export function noise(x, y, seed = 0) {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 73.7) * 43758.5453;
  return value - Math.floor(value);
}

export const districts = [
  { x: 68, y: 12, label: 'Берёзовка', type: 'village' },
  { x: 185, y: 12, label: 'Стрелка', type: 'factory' },
  { x: 311, y: 12, label: 'Дальний кордон', type: 'village' },
  { x: 68, y: 58, label: 'Залесье', type: 'farm' },
  { x: 127, y: 58, label: 'Лесные Ключи', type: 'village' },
  { x: 248, y: 58, label: 'Ржавый карьер', type: 'factory' },
  { x: 363, y: 58, label: 'Межевое', type: 'farm' },
  { x: 14, y: 109, label: 'Тихая пристань', type: 'village' },
  { x: 127, y: 109, label: 'Каменка', type: 'village' },
  { x: 185, y: 109, label: 'Глухая Балка', type: 'farm' },
  { x: 311, y: 109, label: 'Депо', type: 'factory' },
  { x: 68, y: 161, label: 'Сухой Лог', type: 'farm' },
  { x: 185, y: 161, label: 'Новый Мост', type: 'village' },
  { x: 248, y: 161, label: 'Гранитное', type: 'factory' },
  { x: 363, y: 161, label: 'Речицы', type: 'village' },
  { x: 14, y: 218, label: 'Полевое', type: 'farm' },
  { x: 127, y: 218, label: 'Круча', type: 'village' },
  { x: 248, y: 218, label: 'Южная станция', type: 'factory' },
  { x: 311, y: 218, label: 'Рябиновка', type: 'village' },
  { x: 68, y: 264, label: 'Садовое', type: 'farm' },
  { x: 185, y: 264, label: 'Ольховка', type: 'village' },
  { x: 311, y: 264, label: 'Горелый хутор', type: 'farm' },
];

export const roadColumns = [14, 68, 127, 185, 248, 311, 363];
export const roadRows = [12, 58, 109, 161, 218, 264];
const roadGrid = new Uint8Array(size.width * size.height);

function road(axis, center, from, to) {
  for (let coordinate = from; coordinate < to; coordinate++) {
    for (let offset = -1; offset <= 1; offset++) {
      const x = axis === 'north' ? center + offset : coordinate;
      const y = axis === 'north' ? coordinate : center + offset;
      const flag = axis === 'north' ? 1 : 2;
      roadGrid[y * size.width + x] |= flag | (offset === 0 ? flag << 2 : 0);
    }
  }
}

road('north', 14, 0, size.height);
road('north', 38, 11, 34);
road('east', 12, 0, size.width);
road('east', 32, 13, 50);
for (const x of roadColumns.slice(1)) road('north', x, 11, 271);
for (const y of roadRows.slice(1)) road('east', y, 12, 373);
road('east', 86, 68, 128);
road('east', 136, 185, 312);
road('east', 190, 247, 364);
road('east', 243, 67, 186);
road('north', 95, 161, 219);
road('north', 218, 57, 110);
road('north', 337, 109, 162);

export function roadFlags(x, y) {
  return roadGrid[y * size.width + x];
}

export function riverbank(x) {
  if (x < 52) return 37 + Math.round(Math.sin(x * 0.18) * 1.7);
  const offset = x - 52;
  return 37 + Math.round(Math.sin(offset * 0.045) * 7 + Math.sin(offset * 0.016) * 3);
}

const surfaces = new Uint8Array(size.width * size.height);
const surfaceTypes = [undefined, 'field', 'gravel', 'yard'];

function cover(x, y, width, height, surface) {
  for (let row = Math.max(1, y); row < Math.min(size.height - 1, y + height); row++) {
    for (let col = Math.max(1, x); col < Math.min(size.width - 1, x + width); col++) {
      if (row >= starterSector.height || col >= starterSector.width) {
        surfaces[row * size.width + col] = surface;
      }
    }
  }
}

export function regionalSurface(x, y) {
  return surfaceTypes[surfaces[y * size.width + x]];
}

export const winterPlaces = [
  { x: 105, y: 54, label: 'Грузовая станция' },
  { x: 83, y: 56, label: 'Лесная сторожка' },
  { x: 88, y: riverbank(88) + 5, label: 'Речная пойма' },
  { x: 96, y: 55, label: 'Аптечный пункт' },
];
export const stoveSpot = { x: 81.5, y: 51.5 };
export const railTile = (x, y) => y === 56 && x >= 68 && x <= 113;
export const regionalBuildings = [];
export const regionalSupplies = [];
export const regionalProps = [];
export const regionalZombies = [];

const specialties = {
  supermarket: {
    label: 'Супермаркет',
    stock: 'Продуктовый стеллаж',
    color: '#689568',
    items: { apple: 3, oatBar: 2, berryBar: 2, food: 4, water: 3, bar: 2, bottle: 2 },
  },
  hardware: {
    label: 'Строительный магазин',
    stock: 'Прилавок инструментов',
    color: '#c59459',
    items: { hammer: 1, nails: 6, boards: 3, saw: 1, crowbar: 1 },
  },
  police: {
    label: 'Полицейский участок',
    stock: 'Дежурная часть',
    color: '#668ca2',
    items: {
      pistol: 1,
      pistolAmmo: 6,
      rifle: 1,
      rifleAmmo: 5,
      flashlight: 2,
      workcoat: 1,
      hikingpack: 1,
      medkit: 1,
      baton: 1,
    },
  },
  gunshop: {
    label: 'Оружейный магазин',
    stock: 'Оружейный прилавок',
    color: '#958259',
    items: { shotgun: 1, shells: 5, pistol: 1, pistolAmmo: 5, rifle: 1, rifleAmmo: 6 },
  },
  fire: {
    label: 'Пожарная станция',
    stock: 'Шкаф караула',
    color: '#b86651',
    items: { axe: 2, gloves: 2, firecoat: 1, medkit: 1, crowbar: 1 },
  },
};
const services = {
  Берёзовка: { 6: 'supermarket', 7: 'police' },
  Стрелка: { 4: 'hardware', 5: 'fire' },
  Каменка: { 6: 'gunshop', 1: 'hardware', 4: 'fire' },
  Речицы: { 6: 'gunshop', 1: 'supermarket', 5: 'police' },
};

const villageLots = [
  [-20, -10],
  [-11, -9],
  [4, -10],
  [13, -9],
  [-21, 4],
  [-12, 5],
  [5, 5],
  [14, 4],
];
const farmLots = [
  [-15, -9],
  [6, -10],
  [-12, 5],
  [11, 5],
];
const factoryLots = [
  [-22, -10],
  [-11, -10],
  [5, -10],
  [16, -10],
  [-16, 5],
  [8, 4],
];

for (const district of districts) {
  const { x: cx, y: cy, type, label } = district;
  const lots = type === 'farm' ? farmLots : type === 'factory' ? factoryLots : villageLots;
  if (type === 'farm') {
    cover(cx - 28, cy - 17, 24, 14, 1);
    cover(cx + 4, cy + 3, 24, 15, 1);
  }
  for (const [lot, [dx, dy]] of lots.entries()) {
    const x = cx + dx;
    const y = cy + dy;
    const kind = type === 'factory' ? 'shop' : lot === 1 ? 'store' : 'house';
    const w = type === 'factory' ? 8 : 5 + Math.floor(noise(cx, cy, lot) * 2);
    const h = kind === 'shop' ? 6 : 5;
    const door = x + Math.floor(w / 2);
    if (x < 2 || x + w > size.width - 2 || y < 2 || y + h >= size.height - 2) continue;
    if (x < starterSector.width && y < starterSector.height) continue;
    if (y + h >= riverbank(x) && y <= riverbank(x + w) + 3) continue;
    const specialty = services[label]?.[lot];
    const service = specialties[specialty];
    regionalBuildings.push({
      x,
      y,
      w,
      h,
      kind,
      door,
      service: service?.label,
      alarmed: ['supermarket', 'hardware', 'gunshop'].includes(specialty),
    });
    if (service) {
      if (specialty === 'supermarket')
        regionalSupplies.push({
          x: x + w - 1.4,
          y: y + h - 1.4,
          kind: 'cabinet',
          fridge: true,
          name: 'Холодильник супермаркета',
          items: { rawMeat: 2, apple: 2 },
        });
      regionalSupplies.push({
        x: x + 2.6,
        y: y + 1.5,
        kind: 'cabinet',
        specialty,
        name: service.stock,
        items: service.items,
      });
      regionalProps.push({
        x: x + 0.95,
        y: y + h - 0.34,
        kind: 'serviceSign',
        specialty,
        color: service.color,
      });
    }
    cover(x - 1, y - 1, w + 2, h + 4, kind === 'shop' ? 3 : 2);
    if (dy < 0) cover(door, y + h, 1, cy - y - h, 2);

    const supplies =
      kind === 'store'
        ? { food: 2, water: 1 }
        : type === 'factory'
          ? { water: 1, med: 1 }
          : lot % 2
            ? { water: 2 }
            : { food: 1, med: 1 };
    if (lot === 0) supplies.radio = 1;
    if (lot === 2) supplies.pot = 1;
    if (lot === 3) supplies.sweater = 1;
    if (lot === 0) supplies[type === 'farm' ? 'bar' : 'gloves'] = 1;
    if (lot === 2) supplies[type === 'factory' ? 'flashlight' : 'alarm'] = 1;
    if (lot === 4 && type === 'village') {
      supplies.medkit = 1;
      supplies.antiseptic = 1;
      supplies.charcoal = 2;
    }
    if (lot === 1) supplies[type === 'factory' ? 'boards' : 'daypack'] = type === 'factory' ? 3 : 1;
    if (lot === 3) supplies[type === 'factory' ? 'hikingpack' : 'raincoat'] = 1;
    if (lot === 5) supplies.workcoat = 1;
    if (type === 'farm' && lot === 0) supplies.axe = 1;
    if (type === 'farm' && lot === 3) supplies.saw = 1;
    if (type === 'factory' && lot === 1) supplies.nails = 2;
    if (type === 'factory' && lot === 2) supplies.hammer = 1;
    if (type === 'village' && lot === 5) supplies.bat = 1;
    regionalSupplies.push({
      x: x + w - 1.35,
      y: y + 2.3,
      kind: kind === 'store' ? 'cabinet' : 'crate',
      name: kind === 'store' ? `Продукты · ${label}` : `Ящик · ${label}`,
      items: supplies,
    });
    regionalProps.push({
      x: x + 1.2,
      y: y + 1.25,
      kind: kind === 'shop' ? 'shelf' : 'table',
      solid: [0.62, 0.7],
    });
    if (kind === 'shop') {
      regionalProps.push({ x: x + 2.15, y: y + 3.15, kind: 'barrels' });
      regionalProps.push({ x: x + w - 1.15, y: y + h + 0.9, kind: 'logs', solid: [1.1, 0.64] });
    } else if (lot % 3 === 0) {
      regionalProps.push({ x: x + 1.2, y: y + 2.6, kind: 'bed', solid: [0.65, 1.2] });
    }
    if (lot % 2 === 0) regionalZombies.push([door + 0.5, y + h + 1.4]);
  }

  regionalProps.push({ x: cx + 1.7, y: cy + 1.7, kind: 'lamp' });
  regionalProps.push({ x: cx - 1.75, y: cy - 1.65, kind: 'roadSign' });
  if (type !== 'farm') {
    regionalProps.push({
      x: cx + 5.15,
      y: cy + 0.88,
      kind: 'car',
      color: type === 'factory' ? '#8b6d52' : '#687b73',
      solid: [0.94, 1.84],
    });
  }
  regionalZombies.push([cx + 4.3, cy - 0.55], [cx - 4.35, cy + 0.75], [cx + 0.35, cy + 4.3]);
}

// Небольшие стоянки и посты дают повод остановиться между посёлками.
const stops = roadRows.flatMap((y, row) =>
  roadColumns.slice(1).map((next, col) => ({
    x: Math.floor((roadColumns[col] + next) / 2),
    y,
    cabin: (row + col) % 2 === 0,
  })),
);
for (const [row, south] of roadRows.slice(1).entries()) {
  for (const [col, roadX] of roadColumns.entries()) {
    if ((col + row) % 2 !== 0) continue;
    stops.push({ x: roadX + 7, y: Math.floor((roadRows[row] + south) / 2), cabin: col % 3 !== 0 });
  }
}
export const roadsideStops = [];
for (const [index, { x, y, cabin }] of stops.entries()) {
  if (x < starterSector.width && y < starterSector.height) continue;
  const lotY = y - 8;
  if (lotY < 2 || (lotY <= riverbank(x) + 4 && lotY + 5 >= riverbank(x))) continue;
  cover(x - 4, lotY - 1, 10, 8, 2);
  roadsideStops.push({ x, y: lotY + 4.5, cabin });
  if (cabin) regionalBuildings.push({ x: x - 3, y: lotY, w: 5, h: 5, kind: 'house', door: x - 1 });
  const items = [
    { water: 1, boards: 2 },
    { food: 1, antiseptic: 1 },
    { water: 1, med: 1 },
    { food: 1, bar: 1 },
  ][index % 4];
  if (index % 3 === 0) items.bedroll = 1;
  items[index % 2 ? 'berryBar' : 'oatBar'] = 1;
  regionalSupplies.push({
    x: x + (cabin ? 0.65 : 2.7),
    y: cabin ? lotY + 2.35 : y - 3.3,
    kind: 'crate',
    name: cabin ? 'Запасы дорожного поста' : 'Ящик на стоянке',
    items,
  });
  regionalProps.push({ x: x + 3.35, y: y - 2.2, kind: 'roadSign' });
  if (index % 3 === 0)
    regionalProps.push({
      x: x + 4.25,
      y: y - 3.9,
      kind: 'car',
      color: '#736e56',
      solid: [0.94, 1.84],
    });
  if (index % 3 !== 1) regionalZombies.push([x - 0.5, lotY + 6.2]);
}

// Две просеки соединяют станцию со сторожкой и речной тропой.
regionalBuildings.push(
  { x: 80, y: 50, w: 6, h: 5, door: 83, kind: 'house' },
  { x: 100, y: 49, w: 6, h: 5, door: 103, kind: 'shop' },
);
cover(68, 56, 47, 1, 2);
cover(72, 55, 20, 1, 2);
cover(72, riverbank(72) + 4, 1, 56 - riverbank(72) - 4, 2);
cover(90, 50, 1, 7, 2);
regionalProps.push(
  { x: 81.3, y: 53.4, kind: 'bed', solid: [0.65, 1.2] },
  { x: 104.7, y: 50.5, kind: 'barrels' },
  { x: 87.2, y: riverbank(87) + 5.3, kind: 'logs', solid: [1.1, 0.64] },
);
regionalSupplies.push(
  {
    x: 84.5,
    y: 51.2,
    kind: 'cabinet',
    name: 'Шкаф лесничего',
    items: { pot: 1, bedroll: 1, sticks: 4, lighter: 1, sweater: 1, radio: 1 },
  },
  {
    x: 102.5,
    y: 49.4,
    kind: 'crate',
    name: 'Груз железной дороги',
    items: { hammer: 1, boards: 6, hikingpack: 1 },
  },
  {
    x: 94.9,
    y: 51.4,
    kind: 'cabinet',
    name: 'Аптечный пункт у переправы',
    items: { med: 3, antiseptic: 2, charcoal: 1 },
  },
  {
    x: 88.6,
    y: riverbank(88) + 5.5,
    kind: 'crate',
    name: 'Припасы у переправы',
    items: { bottle: 2, pot: 1, sticks: 2 },
  },
);
