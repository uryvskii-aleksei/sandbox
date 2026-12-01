export const items = {
  water: {
    label: 'Вода',
    action: 'Выпить воду',
    effects: { water: 38 },
    description: 'Восстанавливает 38 единиц воды.',
  },
  food: {
    label: 'Консервы',
    action: 'Съесть консервы',
    effects: { food: 36 },
    description: 'Восстанавливают 36 единиц сытости.',
  },
  med: {
    label: 'Бинт',
    action: 'Использовать бинт',
    effects: { health: 39 },
    medical: true,
    description: 'Останавливает кровотечение и восстанавливает до 39 единиц здоровья.',
  },
  bar: {
    label: 'Энергобатончик',
    action: 'Съесть батончик',
    effects: { food: 16, stamina: 34 },
    description: 'Восстанавливает 16 единиц сытости и 34 единицы выносливости.',
  },
  medkit: {
    label: 'Аптечка',
    action: 'Оказать первую помощь',
    effects: { health: 65 },
    medical: true,
    description: 'Останавливает кровотечение и восстанавливает до 65 единиц здоровья.',
  },
  flashlight: { label: 'Фонарь', gear: true, description: 'Освещает путь в направлении взгляда.' },
  gloves: {
    label: 'Перчатки',
    gear: true,
    description: 'Защищают от порезов при перелезании через разбитые окна.',
  },
  boards: { label: 'Доски', description: 'Одна доска укрепляет дверь или окно через меню проёма.' },
  antiseptic: {
    label: 'Антисептик',
    description: 'Обработайте открытую рану в карточке персонажа перед перевязкой.',
  },
  satchel: { label: 'Полевой рюкзак', slot: 'pack', capacity: 14, color: '#3d5147' },
  daypack: { label: 'Городской рюкзак', slot: 'pack', capacity: 9, color: '#644847' },
  hikingpack: { label: 'Походный рюкзак', slot: 'pack', capacity: 23, color: '#566641' },
  scoutcoat: { label: 'Полевая куртка', slot: 'coat', protection: 0.1, color: '#9f7852' },
  workcoat: { label: 'Рабочая куртка', slot: 'coat', protection: 0.25, color: '#53686b' },
  raincoat: { label: 'Дождевик', slot: 'coat', protection: 0.05, color: '#a38b4c' },
  alarm: {
    label: 'Будильник',
    action: 'Поставить будильник',
    description: 'Поставьте на землю. Через пять секунд звон привлечёт заражённых.',
  },
};

export function bagUsed(game) {
  return Object.values(game.inventory).reduce((total, count) => total + count, 0);
}

export function bagCapacity(game) {
  return items[game.equipment.pack].capacity;
}

export function itemDescription(key) {
  const item = items[key];
  if (item.capacity) return `Вместимость ${item.capacity} предметов.`;
  if (item.slot === 'coat')
    return `Защита от укусов туловища и рук ${Math.round(item.protection * 100)}%.`;
  return item.description;
}

export function itemAction(game, key) {
  if (items[key]?.slot) return items[key].slot === 'pack' ? 'Сменить рюкзак' : 'Надеть';

  if (key === 'flashlight')
    return game.equipment.flashlight ? 'Выключить фонарь' : 'Включить фонарь';
  if (key === 'gloves') return game.equipment.gloves ? 'Снять перчатки' : 'Надеть перчатки';
  return items[key]?.action;
}

export function itemCommands(game, key) {
  if (!game.inventory[key]) return [];
  const commands = [];
  const action = itemAction(game, key);
  if (action) commands.push({ id: 'item-use', label: action });
  commands.push({ id: 'item-inspect', label: 'Осмотреть' });
  if (!game.vehicle) commands.push({ id: 'item-drop', label: 'Положить на землю' });
  return commands;
}

export function pickup(key, x, y) {
  return { kind: 'pickup', key, x, y, name: items[key].label };
}
