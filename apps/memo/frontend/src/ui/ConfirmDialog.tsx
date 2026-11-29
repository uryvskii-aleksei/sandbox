import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { Button } from './Button';
import type { IconName } from './Icon';
import { Modal } from './Modal';

export function ConfirmDialog({
  title,
  description,
  action,
  icon,
  busy,
  error,
  confirmOnEnter = false,
  dismiss,
  confirm,
}: {
  title: string;
  description: ReactNode;
  action: string;
  icon?: IconName;
  busy?: boolean;
  error?: string;
  confirmOnEnter?: boolean;
  dismiss: () => void;
  confirm: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const confirmButton = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      className="confirm-dialog"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      locked={busy}
      initialFocus={confirmOnEnter ? confirmButton : undefined}
      dismiss={dismiss}
      onKeyDown={(event) => {
        if (
          confirmOnEnter &&
          event.key === 'Enter' &&
          (event.repeat || event.nativeEvent.isComposing)
        )
          event.preventDefault();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      <p id={descriptionId}>{description}</p>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      <div className="confirm-dialog-actions">
        <Button autoFocus={!confirmOnEnter} disabled={busy} onClick={dismiss}>
          Отмена
        </Button>
        <Button
          ref={confirmButton}
          className="danger"
          icon={icon}
          disabled={busy}
          onClick={confirm}
        >
          {action}
        </Button>
      </div>
    </Modal>
  );
}
