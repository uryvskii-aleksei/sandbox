import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { api } from './api';
import type { BoardCursor, User } from './types';
import { Popover } from './ui';

type LocalBoardCursor = { point: NonNullable<BoardCursor['point']>; movedAt: number } | null;
const peerColor = (user: number) =>
  ({ '--peer-color': `hsl(${(user * 137.508) % 360} 67% 28%)` }) as CSSProperties;

export function useBoardPresence(project: number | null, folder: number | null) {
  const pointer = useRef<LocalBoardCursor>(null);
  const scope = `${project}:${folder}`;
  const [snapshot, setSnapshot] = useState<{ scope: string; peers: BoardCursor[] }>();
  useEffect(() => {
    pointer.current = null;
    if (project === null) return;
    const show = (peers: BoardCursor[]) =>
      setSnapshot((previous) =>
        previous?.scope === scope && JSON.stringify(previous.peers) === JSON.stringify(peers)
          ? previous
          : { scope, peers },
      );
    const client = crypto.randomUUID();
    const controller = new AbortController();
    let timer: number | undefined;
    let updating = false;
    let expires = 0;
    const update = async () => {
      if (updating || controller.signal.aborted || document.visibilityState !== 'visible') return;
      updating = true;
      window.clearTimeout(timer);
      let interval = 950;
      try {
        const cursors = await api.cursors(
          project,
          folder,
          client,
          pointer.current?.point ?? null,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        show(cursors);
        expires = performance.now() + 4000;
        if (pointer.current && performance.now() - pointer.current.movedAt < 700) interval = 220;
        else if (cursors.some(({ point }) => point !== null)) interval = 420;
      } catch {
        if (performance.now() >= expires) show([]);
        interval = 1400;
      } finally {
        updating = false;
        if (!controller.signal.aborted && document.visibilityState === 'visible')
          timer = window.setTimeout(() => void update(), interval);
      }
    };
    const visibility = () => {
      if (document.visibilityState === 'visible') void update();
      else {
        pointer.current = null;
        show([]);
        window.clearTimeout(timer);
      }
    };
    document.addEventListener('visibilitychange', visibility);
    void update();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [project, folder, scope]);
  return { pointer, peers: snapshot?.scope === scope ? snapshot.peers : [] };
}

export function BoardCursors({
  peers,
  camera,
}: {
  peers: BoardCursor[];
  camera: { x: number; y: number; scale: number };
}) {
  return peers.map(
    ({ id, user, name, point }) =>
      point && (
        <div
          key={`${user}:${id}`}
          className="board-peer-cursor"
          role="img"
          aria-label={'Курсор ' + name}
          style={
            {
              transform:
                'translate(' +
                (camera.x + point.x * camera.scale) +
                'px, ' +
                (camera.y + point.y * camera.scale) +
                'px)',
              ...peerColor(user),
            } as CSSProperties
          }
        >
          <svg width="19" height="22" viewBox="0 0 19 22" aria-hidden="true">
            <path d="m2 2 14 10-7 1.1-3.4 6.3Z" />
          </svg>
          <span>{name}</span>
        </div>
      ),
  );
}

export function BoardParticipants({ user, peers }: { user: User; peers: BoardCursor[] }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const people = new Map([[user.id, user.email]]);
  for (const peer of peers) people.set(peer.user, peer.email);
  const participants = [...people].sort(([a], [b]) =>
    a === user.id ? -1 : b === user.id ? 1 : a - b,
  );
  const visible = 4;
  const avatar = (id: number, email: string) => (
    <span key={id} className="participant-avatar" style={peerColor(id)} title={email}>
      <strong>{email.charAt(0).toUpperCase()}</strong>
      <small>{email}</small>
    </span>
  );
  return (
    <div className="board-participants">
      <button
        type="button"
        ref={button}
        className="participant-stack"
        aria-label={`Участники на проекте (${participants.length})`}
        aria-expanded={open}
        aria-controls={open ? 'active-participants' : undefined}
        onClick={() => setOpen(!open)}
      >
        {participants.slice(0, visible).map(([id, email]) => avatar(id, email))}
        {participants.length > visible && (
          <span className="participant-more" aria-hidden="true">
            +{participants.length - visible}
          </span>
        )}
        {participants.length > 2 && (
          <span className="participant-more-compact" aria-hidden="true">
            +{participants.length - 2}
          </span>
        )}
      </button>
      {open && (
        <Popover
          id="active-participants"
          className="participant-popover"
          role="region"
          aria-label="Сейчас в проекте"
          trigger={button}
          onDismiss={() => setOpen(false)}
        >
          <h2>Сейчас в проекте</h2>
          <ul>
            {participants.map(([id, email]) => (
              <li key={id}>
                <span className="participant-letter" aria-hidden="true" style={peerColor(id)}>
                  {email.charAt(0).toUpperCase()}
                </span>
                <span>
                  {email}
                  {id === user.id ? ' (вы)' : ''}
                </span>
              </li>
            ))}
          </ul>
        </Popover>
      )}
    </div>
  );
}
