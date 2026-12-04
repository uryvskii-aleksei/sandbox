import { useId, useState } from 'react';
import { defaultLineColor } from './types';
import type { Card, CardAppearanceUpdate, CardReaction } from './types';
import { Button, Modal } from './ui';

const palette = [
  ['Синий', defaultLineColor],
  ['Зелёный', '#287650'],
  ['Бирюзовый', '#167986'],
  ['Оранжевый', '#c36820'],
  ['Красный', '#b8404c'],
  ['Фиолетовый', '#8251a5'],
] as const;

export function CardAppearanceDialog({
  card,
  save,
  dismiss,
}: {
  card: Card;
  save: (patch: CardAppearanceUpdate) => Promise<void>;
  dismiss: () => void;
}) {
  const titleId = useId();
  const initialColor = card.lineColor ?? defaultLineColor;
  const initialReaction = card.reactions?.mine ?? null;
  const [color, setColor] = useState(initialColor);
  const [reaction, setReaction] = useState<CardReaction | null>(initialReaction);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await save({
        ...(color !== initialColor && { lineColor: color }),
        ...(reaction !== initialReaction && { reaction }),
      });
      dismiss();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить изменения.');
      setSaving(false);
    }
  };
  return (
    <Modal
      className="confirm-dialog card-appearance-dialog"
      aria-labelledby={titleId}
      locked={saving}
      dismiss={dismiss}
    >
      <h2 id={titleId}>Цвет и реакции</h2>
      <p>{card.name}</p>
      <fieldset disabled={saving}>
        <legend>Цвет верхней линии</legend>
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
      <fieldset disabled={saving}>
        <legend>Моя реакция</legend>
        <div className="card-reaction-options">
          {(['like', 'dislike'] as const).map((kind) => (
            <Button
              key={kind}
              icon={kind}
              aria-pressed={reaction === kind}
              onClick={() => setReaction(reaction === kind ? null : kind)}
            >
              {kind === 'like' ? 'Лайк' : 'Дизлайк'}
            </Button>
          ))}
        </div>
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
          disabled={saving || (color === initialColor && reaction === initialReaction)}
          onClick={() => void submit()}
        >
          Сохранить
        </Button>
      </div>
    </Modal>
  );
}
