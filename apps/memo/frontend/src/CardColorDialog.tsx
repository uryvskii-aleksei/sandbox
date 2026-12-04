import { useId, useState } from 'react';
import { defaultLineColor } from './types';
import type { Card } from './types';
import { Button, Modal } from './ui';

const palette = [
  ['Синий', defaultLineColor],
  ['Зелёный', '#287650'],
  ['Бирюзовый', '#167986'],
  ['Оранжевый', '#c36820'],
  ['Красный', '#b8404c'],
  ['Фиолетовый', '#8251a5'],
] as const;

export function CardColorDialog({
  card,
  save,
  dismiss,
}: {
  card: Card;
  save: (lineColor: string) => Promise<void>;
  dismiss: () => void;
}) {
  const titleId = useId();
  const initialColor = card.lineColor ?? defaultLineColor;
  const [color, setColor] = useState(initialColor);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await save(color);
      dismiss();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить изменения.');
      setSaving(false);
    }
  };
  return (
    <Modal
      className="confirm-dialog card-color-dialog"
      aria-labelledby={titleId}
      locked={saving}
      dismiss={dismiss}
    >
      <h2 id={titleId}>Цвет карточки</h2>
      <p>{card.name}</p>
      <fieldset disabled={saving}>
        <legend>Цвет рамки и текста</legend>
        <div className="card-palette">
          {palette.map(([name, value]) => (
            <button
              key={value}
              type="button"
              className="card-swatch"
              style={{ backgroundColor: value }}
              title={name}
              aria-label={name}
              aria-pressed={color === value}
              onClick={() => setColor(value)}
            >
              {color === value && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
        <label className="card-custom-color">
          <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
          Свой цвет
        </label>
      </fieldset>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <div className="confirm-dialog-actions">
        <Button disabled={saving} onClick={dismiss}>
          Отмена
        </Button>
        <Button
          variant="primary"
          disabled={saving || color === initialColor}
          onClick={() => void submit()}
        >
          Сохранить
        </Button>
      </div>
    </Modal>
  );
}
