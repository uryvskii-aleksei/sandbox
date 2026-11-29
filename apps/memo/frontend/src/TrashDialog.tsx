import type { ReactNode } from 'react';
import type { BoardSelection, Card, CardLink } from './types';
import { ConfirmDialog } from './ui';

type TrashTarget = { card: Card } | { selection: BoardSelection } | { link: CardLink };
type Props = {
  target: TrashTarget;
  busy: boolean;
  error?: string;
  cancel: () => void;
  confirm: () => void;
};

export function TrashDialog({ target, busy, error, cancel, confirm }: Props) {
  let title = 'Удалить выбранные элементы?';
  let action = 'Удалить';
  let description: ReactNode;
  if ('card' in target) {
    title = 'Переместить запись в корзину?';
    description = `«${target.card.name}» можно будет восстановить из корзины.`;
  } else if ('link' in target) {
    title = 'Удалить связь?';
    description = `Связь между «${target.link.sourceName}» и «${target.link.targetName}» будет удалена.`;
  } else {
    const { cards, marks } = target.selection;
    if (!marks.length) action = 'В корзину';
    description = (
      <>
        {cards.length > 0 && 'Карточки можно восстановить из корзины. '}
        {marks.length > 0 && 'Выбранная разметка будет удалена.'}
      </>
    );
  }
  return (
    <ConfirmDialog
      title={title}
      description={description}
      action={action}
      icon="trash"
      busy={busy}
      error={error}
      confirmOnEnter
      dismiss={cancel}
      confirm={confirm}
    />
  );
}
