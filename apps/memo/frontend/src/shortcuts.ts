export function isTextInput(event: KeyboardEvent): boolean {
  return (
    event.target instanceof Element &&
    !!event.target.closest('input, textarea, select, [contenteditable="true"]')
  );
}

export const toolbarTools = [
  {
    kind: 'square',
    icon: 'rectangle',
    name: 'Прямоугольник',
    label: 'Нарисовать прямоугольник',
    key: 'Q',
  },
  { kind: 'stroke', icon: 'pencil', name: 'Карандаш', label: 'Свободное рисование', key: 'P' },
] as const;

export const markTools = [
  ...toolbarTools,
  { kind: 'circle', icon: 'circle', label: 'Нарисовать круг', key: 'C' },
] as const;

export const shortcutHelp = [
  ['Поиск', '⌘ / Ctrl + K'],
  ['Добавить запись', 'Alt + Shift + N'],
  ...markTools.map(({ label, key }) => [label, `Alt + Shift + ${key}`] as const),
  ['Полотно / список проекта', 'Alt + Shift + B / V'],
  ['Редактировать выбранную запись', 'E'],
  ['Начать связь от выбранной записи', 'L'],
  ['Выделить рамкой', 'Перетаскивание ЛКМ'],
  ['Переместить полотно', 'Перетаскивание ПКМ или СКМ'],
  ['Удалить выделенное', 'Delete / Backspace'],
  ['Изменить масштаб', '+ / −'],
  ['Сохранить изменения записи', '⌘ / Ctrl + S'],
  ['Отменить действие или снять выделение', 'Esc'],
  ['Показать сочетания клавиш', 'Alt + Shift + H'],
] as const;
