export function isTextInput(event: KeyboardEvent): boolean {
  return (
    event.target instanceof Element &&
    !!event.target.closest('input, textarea, select, [contenteditable="true"]')
  );
}

const drawingTools = [
  {
    kind: 'square',
    icon: 'rectangle',
    name: 'Фигура',
    label: 'Нарисовать прямоугольник',
    key: 'Q',
  },
  { kind: 'stroke', icon: 'marker', name: 'Маркер', label: 'Рисовать маркером', key: 'P' },
] as const;

export const toolbarTools = [
  { kind: 'record', icon: 'record', name: 'Запись', label: 'Режим добавления записи', key: 'N' },
  ...drawingTools,
] as const;

const circleTool = { kind: 'circle', icon: 'circle', label: 'Нарисовать круг', key: 'C' } as const;
export const markTools = [...drawingTools, circleTool] as const;

export const canvasTools = [...toolbarTools, circleTool] as const;
export type MarkTool = (typeof markTools)[number]['kind'];
export type CanvasTool = (typeof canvasTools)[number]['kind'];

export const shortcutHelp = [
  ['Поиск', '⌘ / Ctrl + K'],
  ...canvasTools.map(({ label, key }) => [label, `Alt + Shift + ${key}`] as const),
  ['Редактировать выбранную запись', 'E'],
  ['Начать связь от выбранной записи', 'L'],
  ['Выделить рамкой', 'Перетаскивание ЛКМ'],
  ['Переместить полотно', 'Перетаскивание ПКМ или СКМ'],
  ['Удалить выделенное', 'Delete / Backspace'],
  ['Изменить масштаб', '+ / −'],
  ['Сохранить изменения записи', '⌘ / Ctrl + S'],
  ['Выключить инструмент, отменить действие или снять выделение', 'Esc'],
  ['Показать сочетания клавиш', 'Alt + Shift + H'],
] as const;
