import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { ApiError, resolveMediaUrl } from './api';
import { recordImages } from './document';
import { useWorkspaceClient } from './WorkspaceClient';
import { BoardContextMenu } from './BoardContextMenu';
import { BoardCursors } from './BoardCursors';
import type { useBoardPresence } from './BoardCursors';
import type { BoardMenuItem } from './BoardContextMenu';
import { MarkLayer, useCanvasMarks } from './CanvasMarks';
import type { StartShapeDrag } from './CanvasMarks';
import { nearbyControls } from './canvasControls';
import { CardTitleEditor, CardTitleFit } from './CardTitleEditor';
import { CardAppearanceDialog } from './CardAppearanceDialog';
import {
  linkEdge,
  linkPort,
  oppositeLinkEdge,
  routeBoardLinks,
  routeConnection,
} from './connectionRoutes';
import { LinkControl } from './LinkControl';
import { Icon, IconButton } from './ui';
import { defaultLineColor } from './types';
import {
  activeLinks,
  canConnect,
  cardDimensions,
  cardHeight,
  cardWidth,
  clampCardSize,
  defaultCardName,
} from './graph';
import { isTextInput, markTools } from './shortcuts';
import type { CanvasTool } from './shortcuts';
import { readLocal, writeLocal } from './storage';
import { TrashDialog } from './TrashDialog';
import type {
  BoardClipboard,
  BoardMark,
  BoardMove,
  BoardSelection,
  Card,
  CardLink,
  NewBoardMark,
} from './types';

export type BoardFocus = { id: number; center: boolean; editTitle?: boolean; keepCamera?: boolean };
type TitleEdit = { id: number; initialText?: string; selectText?: boolean };
type TrashRequest =
  { card: Card } | { link: CardLink } | { selection: BoardSelection; requestId: string };

interface Props {
  cards: Card[];
  links: CardLink[];
  projectId: number;
  presence: ReturnType<typeof useBoardPresence> | null;
  tool: CanvasTool | null;
  toggleTool: (tool: CanvasTool) => void;
  clearTool: () => void;
  closeEditor: () => boolean;
  locate: (card: Card) => void;
  busy: boolean;
  keyboardDisabled: boolean;
  storageKey: string;
  focus: BoardFocus | null;
  consumeTitleFocus: (focus: BoardFocus) => void;
  editingCardId: number | null;
  sidebarWidth: number;
  clipboard: BoardClipboard | null;
  copy: (item: BoardClipboard) => void;
  pasteCard: (source: number, at: Card['coordinates']) => void;
  createRecord: (at: Card['coordinates']) => void;
  open: (card: Card, editing?: boolean) => void;
  rename: (id: number, name: string) => Promise<Card>;
  appearanceSaved: (card: Card) => void;
  moveSelection: (cards: Card[], marks: number[], move: BoardMove) => Promise<BoardMark[]>;
  remove: (card: Card) => Promise<void>;
  removeSelection: (selection: BoardSelection, requestId: string) => Promise<void>;
  child: (card: Card) => void;
  position: (card: Card) => Promise<void>;
  connect: (source: number, target: number, label?: string) => Promise<void>;
  disconnect: (link: CardLink) => Promise<void>;
  reconnect: (link: CardLink, source: number, target: number) => Promise<void>;
}
interface Camera {
  scale: number;
  x: number;
  y: number;
}
const defaultScale = 0.65;
const previousDefaultScale = 0.5;
const minScale = 0.1;
const maxScale = 2;
const zoomStep = defaultScale / 10;
const newCardSize = { width: cardWidth, height: cardHeight };
const newCardCenter = { x: newCardSize.width / 2, y: newCardSize.height / 2 };

const resizeEdges = [
  'top',
  'right',
  'bottom',
  'left',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
] as const;
type Edge = (typeof resizeEdges)[number];
type Bounds = { size: NonNullable<Card['size']>; coordinates: Card['coordinates'] };
type ResizeGesture = {
  card: Card;
  edge: Edge;
  x: number;
  y: number;
  pointer: number;
  scale: number;
};
interface Drag {
  card: Card | null;
  fromCardHalo: boolean;
  rightClickTarget: Element | null;
  selecting: boolean;
  selection: BoardSelection | null;
  pointer: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
}
const emptySelection: BoardSelection = { cards: [], marks: [] };
const shapeDragId = (owner: Element | null) =>
  owner?.matches('g[data-kind="square"]') ? owner.getAttribute('data-menu-mark') : null;
const nativeContextTargets =
  'input,textarea,select,[contenteditable],.mark-error,.zoom-controls,.board-trash,.connection-control,.link-hit';
type MenuTarget = { card: Card } | { mark: BoardMark } | null;
type MenuPosition = { clientX: number; clientY: number };
const coordinateLimit = 100000;

function markAt(mark: NewBoardMark, point: Card['coordinates']): NewBoardMark {
  if (mark.kind === 'label') return { ...mark, at: point };
  const dx = mark.end.x - mark.at.x;
  const dy = mark.end.y - mark.at.y;
  const start = (at: number, delta: number) =>
    Math.max(
      -coordinateLimit - Math.min(0, delta),
      Math.min(coordinateLimit - Math.max(0, delta), at),
    );
  const at = { x: start(point.x, dx), y: start(point.y, dy) };
  return { ...mark, at, end: { x: at.x + dx, y: at.y + dy } };
}

function dragRectangle(drag: Drag, event: PointerEvent<HTMLElement>, board: DOMRect) {
  const x = Math.max(board.left, Math.min(board.right, event.clientX));
  const y = Math.max(board.top, Math.min(board.bottom, event.clientY));
  return new DOMRect(
    Math.min(drag.x, x),
    Math.min(drag.y, y),
    Math.abs(x - drag.x),
    Math.abs(y - drag.y),
  );
}

function cameraValue(value: unknown): value is Camera {
  return (
    typeof value === 'object' &&
    value !== null &&
    'scale' in value &&
    typeof value.scale === 'number' &&
    Number.isFinite(value.scale) &&
    value.scale >= minScale &&
    value.scale <= maxScale &&
    'x' in value &&
    typeof value.x === 'number' &&
    Number.isFinite(value.x) &&
    'y' in value &&
    typeof value.y === 'number' &&
    Number.isFinite(value.y)
  );
}

interface References {
  ids: number[];
  positions: Record<string, Card['coordinates']>;
}
function referenceView(value: unknown): References {
  const result: References = { ids: [], positions: {} };
  if (
    typeof value !== 'object' ||
    value === null ||
    !('ids' in value) ||
    !Array.isArray(value.ids) ||
    !('positions' in value) ||
    typeof value.positions !== 'object' ||
    value.positions === null
  )
    return result;
  result.ids = value.ids.filter(
    (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0,
  );
  const entries: [string, unknown][] = Object.entries(value.positions);
  for (const [id, point] of entries) {
    if (!/^[1-9]\d*$/.test(id)) continue;
    if (
      typeof point === 'object' &&
      point !== null &&
      'x' in point &&
      typeof point.x === 'number' &&
      Number.isFinite(point.x) &&
      'y' in point &&
      typeof point.y === 'number' &&
      Number.isFinite(point.y)
    )
      result.positions[id] = { x: point.x, y: point.y };
  }
  return result;
}

export function Board({
  cards,
  links,
  projectId,
  presence,
  tool,
  toggleTool,
  clearTool,
  closeEditor,
  locate,
  busy,
  keyboardDisabled,
  storageKey,
  focus,
  consumeTitleFocus,
  editingCardId,
  sidebarWidth,
  clipboard,
  copy,
  pasteCard,
  createRecord,
  open,
  rename,
  appearanceSaved,
  moveSelection,
  remove,
  removeSelection,
  child,
  position,
  connect,
  disconnect,
  reconnect,
}: Props) {
  const api = useWorkspaceClient();
  const [savedCamera] = useState(() => {
    const value = readLocal(storageKey);
    return cameraValue(value) ? value : null;
  });
  const [camera, setCamera] = useState<Camera>(
    savedCamera ?? { scale: defaultScale, x: 40, y: 60 },
  );
  const [temporary, setTemporary] = useState<Record<number, Card['coordinates']>>({});
  const [resizePreview, setResizePreview] = useState<(Bounds & { id: number }) | null>(null);
  const [marquee, setMarquee] = useState<{ rect: DOMRect; selection: BoardSelection } | null>(null);
  const [groupOffset, setGroupOffset] = useState<Card['coordinates'] | null>(null);
  const [group, setGroup] = useState<BoardSelection>(emptySelection);
  const [trash, setTrash] = useState<TrashRequest | null>(null);
  const [appearanceCard, setAppearanceCard] = useState<Card | null>(null);
  const [trashError, setTrashError] = useState('');
  const [trashHovered, setTrashHovered] = useState(false);
  const [source, setSource] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [cursor, setCursor] = useState<Card['coordinates'] | null>(null);
  const [references, setReferences] = useState<References>(() =>
    referenceView(readLocal(`${storageKey}:references`)),
  );
  const [external, setExternal] = useState<Card[]>([]);
  const [referenceError, setReferenceError] = useState('');
  const [referenceRevision, setReferenceRevision] = useState(0);
  const [reconnecting, setReconnecting] = useState<{
    link: CardLink;
    moving: 'source' | 'target';
  } | null>(null);
  const [selectedId, setSelectedId] = useState(focus?.id ?? null);
  const [dismissedCardActions, setDismissedCardActions] = useState<number | null>(null);
  const [titleEdit, setTitleEdit] = useState<TitleEdit | null>(null);
  const [hoveredLink, setHoveredLink] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [contextMenu, setContextMenu] = useState<
    | (MenuPosition & {
        target: MenuTarget;
        returnFocus: HTMLElement | SVGElement;
      })
    | null
  >(null);
  const root = useRef<HTMLElement>(null);
  const recordPreview = useRef<HTMLDivElement>(null);
  const previewEnabled = tool === 'record' && !busy && !keyboardDisabled && !contextMenu && !trash;
  const trashButton = useRef<HTMLButtonElement>(null);
  const viewport = useRef<{
    width: number;
    height: number;
    editingCardId: number | null;
    sidebarWidth: number;
  } | null>(null);
  const keepCameraOnEditorClose = useRef(false);
  const drag = useRef<Drag | null>(null);
  const startShapeDrag = useRef<StartShapeDrag>(null);
  const nearbyControlOwner = useRef<Element | null>(null);
  const mousePosition = useRef<MenuPosition | null>(null);
  const handledRightPress = useRef(false);
  const canvasPress = useRef<{
    x: number;
    y: number;
    moved: boolean;
    tool: CanvasTool | null;
  } | null>(null);
  const appliedFocus = useRef<BoardFocus | null>(null);
  const modifierSelectionHandled = useRef(false);
  const markPointer = useRef<number | null>(null);
  const resizing = useRef<ResizeGesture | null>(null);
  const linking = useRef(false);
  const linkPress = useRef<{
    x: number;
    y: number;
    pointer: number;
    moved: boolean;
    child?: Card;
  } | null>(null);
  const suppressLinkClick = useRef(false);
  const linkFocus = useRef<HTMLElement | SVGElement | null>(null);
  const marks = useCanvasMarks(projectId);
  const linkMode = tool === 'link';
  const onThisBoard = (card: Card) => card.project === projectId;
  const draggedSelection = (current: Drag): BoardSelection =>
    current.selection ??
    (current.card && onThisBoard(current.card)
      ? { cards: [current.card.id], marks: [] }
      : emptySelection);
  const overTrash = ({ clientX, clientY }: MenuPosition) => {
    const bounds = trashButton.current?.getBoundingClientRect();
    return (
      !!bounds &&
      clientX >= bounds.left &&
      clientX < bounds.right &&
      clientY >= bounds.top &&
      clientY < bounds.bottom
    );
  };
  const highlightCard = (id: number) => {
    marks.cancel();
    setGroup(emptySelection);
    setSelectedId(id);
  };
  const selectCard = (card: Card) => {
    highlightCard(card.id);
    centerCard(card);
    open(card, true);
  };
  const saveTitle = async (id: number, name: string) => {
    const renamed = await rename(id, name);
    setExternal((items) => items.map((item) => (item.id === id ? renamed : item)));
  };
  const point = (card: Card) =>
    resizePreview?.id === card.id
      ? resizePreview.coordinates
      : (temporary[card.id] ?? card.coordinates);
  const size = (card: Card) =>
    resizePreview?.id === card.id ? resizePreview.size : cardDimensions(card);
  const centerCard = (card: Card) => {
    const board = root.current;
    if (!board) return;
    const { x, y } = point(card);
    const { width, height } = size(card);
    const cx = x + width / 2;
    const cy = y + height / 2;
    setCamera((current) => ({
      ...current,
      x: board.clientWidth / 2 - cx * current.scale,
      y: board.clientHeight / 2 - cy * current.scale,
    }));
  };
  const neededReferences = useMemo(() => {
    const localIds = new Set(cards.map((card) => card.id));
    const linked = links
      .filter((link) => localIds.has(link.source) || localIds.has(link.target))
      .flatMap((link) => [link.source, link.target]);
    return [...new Set([...references.ids, ...linked])].filter((id) => !localIds.has(id));
  }, [cards, links, references.ids]);
  const referenceKey = neededReferences
    .slice()
    .sort((a, b) => a - b)
    .join(',');
  const allCards = useMemo(
    () => [
      ...cards,
      ...external
        .filter((card) => neededReferences.includes(card.id))
        .map((card, index) => ({
          ...card,
          coordinates: references.positions[String(card.id)] ?? {
            x:
              Math.max(
                320,
                ...cards.map((item) => item.coordinates.x + cardDimensions(item).width),
              ) +
              80 +
              index * 280,
            y: 80,
          },
        })),
    ],
    [cards, external, neededReferences, references.positions],
  );
  const visible = allCards;
  const blocks = useMemo(
    () => visible.map((card) => ({ id: card.id, ...point(card), ...size(card) })),
    [visible, temporary, resizePreview],
  );
  const routedLinks = useMemo(() => routeBoardLinks(links, blocks), [links, blocks]);
  useEffect(() => {
    writeLocal(`${storageKey}:references`, references);
  }, [references, storageKey]);
  useEffect(() => {
    let live = true;
    if (!neededReferences.length) {
      setExternal([]);
      setReferenceError('');
      return;
    }
    const requested =
      referenceRevision > 0
        ? neededReferences
        : neededReferences.filter((id) => !external.some((card) => card.id === id));
    if (!requested.length) {
      setReferenceError('');
      return;
    }
    void Promise.allSettled(requested.map((id) => api.card(id))).then((results) => {
      if (!live) return;
      setExternal((current) => {
        const available = new Map(current.map((card) => [card.id, card]));
        results.forEach((result, index) => {
          if (result.status === 'fulfilled') available.set(result.value.id, result.value);
          else if (result.reason instanceof ApiError && result.reason.status === 404)
            available.delete(requested[index]);
        });
        return [...available.values()].filter((card) => neededReferences.includes(card.id));
      });
      setReferenceError(
        results.some((result) => result.status === 'rejected')
          ? 'Некоторые записи с других полотен недоступны. Повторите загрузку.'
          : '',
      );
    });
    return () => {
      live = false;
    };
  }, [referenceKey, referenceRevision]);
  const selection = visible.some((card) => card.id === selectedId) ? selectedId : null;
  const highlightedLinks = useMemo(() => activeLinks(links, selection), [links, selection]);
  const neighbors = new Set(
    routedLinks.flatMap(({ link }) =>
      highlightedLinks.has(link) ? [link.source, link.target] : [],
    ),
  );
  const fit = (items = visible) => {
    if (!root.current || !items.length) return;
    const left = Math.min(...items.map((card) => point(card).x));
    const top = Math.min(...items.map((card) => point(card).y));
    const right = Math.max(...items.map((card) => point(card).x + size(card).width));
    const bottom = Math.max(...items.map((card) => point(card).y + size(card).height));
    const width = root.current.clientWidth;
    const height = root.current.clientHeight;
    const scale = Math.max(
      minScale,
      Math.min(defaultScale, (width - 80) / (right - left), (height - 150) / (bottom - top)),
    );
    setCamera({
      scale,
      x: (width - (right - left) * scale) / 2 - left * scale,
      y: (height - (bottom - top) * scale) / 2 - top * scale,
    });
  };
  const zoom = (requestedScale: number) => {
    const scale = Math.max(minScale, Math.min(maxScale, requestedScale));
    const element = root.current;
    if (!element) return;
    setCamera((current) => ({
      scale,
      x: element.clientWidth / 2 - ((element.clientWidth / 2 - current.x) * scale) / current.scale,
      y:
        element.clientHeight / 2 - ((element.clientHeight / 2 - current.y) * scale) / current.scale,
    }));
  };
  useEffect(() => {
    writeLocal(storageKey, { ...camera, defaultScale });
  }, [camera, storageKey]);
  useLayoutEffect(() => {
    if (!savedCamera) fit(allCards);
    else if (!('defaultScale' in savedCamera) && savedCamera.scale === previousDefaultScale)
      zoom(defaultScale);
    // Полотно монтируется отдельно для каждого проекта.
  }, []);
  useLayoutEffect(() => {
    if (focus === null) {
      appliedFocus.current = null;
      return;
    }
    if (appliedFocus.current === focus) return;
    const card = allCards.find((item) => item.id === focus.id);
    if (!card) return;
    appliedFocus.current = focus;
    setSelectedId(card.id);
    if (focus.center) centerCard(card);
    if (focus.editTitle) {
      const board = root.current?.getBoundingClientRect();
      const bounds = root.current
        ?.querySelector(`[data-card-id="${card.id}"]`)
        ?.getBoundingClientRect();
      if (
        !focus.center &&
        !focus.keepCamera &&
        board &&
        bounds &&
        (bounds.left < board.left ||
          bounds.top < board.top ||
          bounds.right > board.right ||
          bounds.bottom > board.bottom)
      )
        centerCard(card);
      setTitleEdit({ id: card.id, selectText: true });
      consumeTitleFocus(focus);
    }
  }, [allCards, focus, consumeTitleFocus]);
  useLayoutEffect(() => {
    const board = root.current;
    if (!board) return;
    const resizeViewport = () => {
      const width = board.clientWidth;
      const height = board.clientHeight;
      const before = viewport.current;
      viewport.current = { width, height, editingCardId, sidebarWidth };
      if (before?.editingCardId != null && editingCardId === null) {
        const keepCamera = keepCameraOnEditorClose.current;
        keepCameraOnEditorClose.current = false;
        if (keepCamera) return;
      }
      if (!before?.width || !before.height || (before.width === width && before.height === height))
        return;
      if (before.sidebarWidth !== sidebarWidth && before.editingCardId === editingCardId) {
        return;
      }
      const anchor = allCards.find((card) => card.id === (editingCardId ?? before.editingCardId));
      setCamera((current) => {
        if (anchor) {
          const { width: cardWidth, height: cardHeight } = cardDimensions(anchor);
          const cx = (anchor.coordinates.x + cardWidth / 2) * current.scale + current.x;
          const cy = (anchor.coordinates.y + cardHeight / 2) * current.scale + current.y;
          return {
            ...current,
            x: current.x + (cx / before.width) * (width - before.width),
            y: current.y + (cy / before.height) * (height - before.height),
          };
        }
        const x = current.x + (width - before.width) / 2;
        const y = current.y + (height - before.height) / 2;
        const card = cards.find((item) => item.id === selectedId);
        if (!card) return { ...current, x, y };
        const bounds = cardDimensions(card);
        const cx = (card.coordinates.x + bounds.width / 2) * current.scale + x;
        const cy = (card.coordinates.y + bounds.height / 2) * current.scale + y;
        const inset = (center: number, span: number, extent: number) => {
          const margin = Math.min(span / 2, (extent * current.scale) / 2 + 12);
          return Math.max(margin, Math.min(span - margin, center)) - center;
        };
        return {
          ...current,
          x: x + inset(cx, width, bounds.width),
          y: y + inset(cy, height, bounds.height),
        };
      });
    };
    resizeViewport();
    const observer = new ResizeObserver(resizeViewport);
    observer.observe(board);
    return () => observer.disconnect();
  }, [allCards, cards, editingCardId, selectedId, sidebarWidth]);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (busy) return;
      event.preventDefault();
      setCamera((current) => {
        if (!event.ctrlKey && !event.metaKey)
          return { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY };
        const rect = element.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const scale = Math.max(
          minScale,
          Math.min(maxScale, current.scale * Math.exp(-event.deltaY * 0.01)),
        );
        return {
          scale,
          x: x - ((x - current.x) * scale) / current.scale,
          y: y - ((y - current.y) * scale) / current.scale,
        };
      });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [busy]);
  const cancelLink = () => {
    setSource(null);
    setTarget(null);
    setCursor(null);
    linking.current = false;
    linkPress.current = null;
    setReconnecting(null);
  };
  const beginLink = (id: number) => {
    cancelLink();
    setSource(id);
    setNotice('');
  };
  const cardAtPointer = ({ clientX, clientY }: MenuPosition) => {
    const id = document
      .elementFromPoint(clientX, clientY)
      ?.closest('[data-card-id]')
      ?.getAttribute('data-card-id');
    return id ? Number(id) : null;
  };
  const worldPoint = (event: MenuPosition, offset?: Card['coordinates']) => {
    const rect = root.current?.getBoundingClientRect();
    const clamp = (value: number) => Math.max(-coordinateLimit, Math.min(coordinateLimit, value));
    return {
      x: clamp((event.clientX - (rect?.left ?? 0) - camera.x) / camera.scale - (offset?.x ?? 0)),
      y: clamp((event.clientY - (rect?.top ?? 0) - camera.y) / camera.scale - (offset?.y ?? 0)),
    };
  };
  const pair = (anchor: number, candidate: number) =>
    reconnecting?.moving === 'source'
      ? ([candidate, anchor] as const)
      : ([anchor, candidate] as const);
  const validTarget = (anchor: number, candidate: number) => {
    const [from, to] = pair(anchor, candidate);
    const available = reconnecting
      ? links.filter(
          (link) =>
            link.source !== reconnecting.link.source || link.target !== reconnecting.link.target,
        )
      : links;
    return (
      from !== to &&
      !available.some((link) => link.source === from && link.target === to) &&
      canConnect(available, from, to)
    );
  };
  const requestTrash = (target: TrashRequest) => {
    setTrashError('');
    setTrash(target);
  };
  const confirmGroup = (selection: BoardSelection) =>
    requestTrash({ selection, requestId: crypto.randomUUID() });
  useLayoutEffect(() => {
    if (canvasPress.current) canvasPress.current.moved = true;
    cancelLink();
    if (tool || markPointer.current !== null) {
      marks.cancel();
      markPointer.current = null;
    }
    if (tool) setGroup(emptySelection);
    if (linkMode) {
      setSelectedId(null);
      setNotice('');
    }
  }, [tool]);
  const dismissMenu = () => {
    const trigger = contextMenu?.returnFocus;
    if (trigger && document.activeElement?.closest('.board-context-menu')) trigger.focus();
    setContextMenu(null);
  };
  const showMenu = (element: Element, position: MenuPosition) => {
    const board = root.current;
    if (!board || busy || trash) return false;
    if (element.closest(nativeContextTargets)) return false;
    const cardId = Number(element.closest('[data-card-id]')?.getAttribute('data-card-id'));
    const markId = Number(element.closest('[data-menu-mark]')?.getAttribute('data-menu-mark'));
    const card = visible.find((item) => item.id === cardId);
    const mark = marks.items.find((item) => item.id === markId);
    const focus = element.closest('button,[tabindex]');
    const returnFocus = focus instanceof HTMLElement || focus instanceof SVGElement ? focus : board;
    setContextMenu({ ...position, target: card ? { card } : mark ? { mark } : null, returnFocus });
    return true;
  };
  const menuItems = (menu: MenuPosition & { target: MenuTarget }): BoardMenuItem[] => {
    const { target } = menu;
    if (target && 'card' in target) {
      const card = target.card;
      return [
        {
          label: 'Редактировать',
          icon: 'pencil',
          action: () => {
            cancelLink();
            highlightCard(card.id);
            centerCard(card);
            open(card, true);
          },
        },
        ...(onThisBoard(card)
          ? [
              {
                label: 'Добавить связанную запись',
                icon: 'plus' as const,
                disabled: busy,
                action: () => usePlus(card),
              },
            ]
          : []),
        { label: 'Цвет и реакции', icon: 'palette', action: () => setAppearanceCard(card) },
        { label: 'Копировать', icon: 'copy', action: () => copy({ cardId: card.id }) },
        {
          label: 'Удалить',
          icon: 'trash',
          danger: true,
          action: () => requestTrash({ card }),
        },
      ];
    }
    if (target && 'mark' in target) {
      const { id, ...mark } = target.mark;
      const hasCaption = mark.kind === 'square';
      return [
        ...(mark.kind === 'stroke'
          ? []
          : [
              {
                label: hasCaption
                  ? mark.text
                    ? 'Изменить подпись'
                    : 'Добавить подпись'
                  : 'Редактировать',
                icon: 'pencil' as const,
                disabled: marks.locked,
                action: () => {
                  cancelLink();
                  marks.cancel();
                  setGroup(emptySelection);
                  setSelectedId(null);
                  marks.choose(target.mark);
                },
              },
            ]),
        { label: 'Копировать', icon: 'copy', action: () => copy({ mark }) },
        {
          label: 'Удалить',
          icon: 'trash',
          danger: true,
          disabled: marks.locked,
          action: () => confirmGroup({ cards: [], marks: [id] }),
        },
      ];
    }
    const at = worldPoint(menu);
    return [
      {
        label: 'Вставить',
        icon: 'paste',
        disabled: !clipboard || ('mark' in clipboard && marks.locked),
        action: () => {
          if (!clipboard) return;
          if ('cardId' in clipboard) pasteCard(clipboard.cardId, at);
          else void marks.store(markAt(clipboard.mark, at));
        },
      },
      { label: 'Создать запись', icon: 'record', action: () => createRecord(at) },
      ...markTools.map(({ kind, icon, label }) => ({
        label,
        icon,
        disabled: marks.locked,
        action: () => toggleTool(kind),
      })),
    ];
  };
  const finishLink = async (anchor: number, candidate: number) => {
    if (!validTarget(anchor, candidate)) {
      setNotice('Связь уже существует или создаёт цикл.');
      cancelLink();
      return;
    }
    const operation = reconnecting;
    const [from, to] = pair(anchor, candidate);
    cancelLink();
    try {
      if (operation) await reconnect(operation.link, from, to);
      else await connect(from, to);
      setNotice(operation ? 'Связь переназначена.' : 'Связь сохранена.');
    } catch {
      setNotice('Связь не подтверждена. Проверьте сообщение и повторите.');
    }
  };
  const selectReconnection = (link: CardLink, moving: 'source' | 'target') => {
    cancelLink();
    marks.cancel();
    setGroup(emptySelection);
    setReconnecting({ link, moving });
    setSource(moving === 'source' ? link.target : link.source);
  };
  const captureLink = (event: PointerEvent<HTMLElement | SVGElement>, child?: Card) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    linkFocus.current = event.currentTarget;
    suppressLinkClick.current = false;
    linkPress.current = {
      x: event.clientX,
      y: event.clientY,
      pointer: event.pointerId,
      moved: false,
      child,
    };
    linking.current = true;
  };
  const startReconnection = (
    event: PointerEvent<SVGPathElement>,
    link: CardLink,
    start: Card['coordinates'],
    end: Card['coordinates'],
  ) => {
    event.stopPropagation();
    if (busy || source !== null || tool || event.button !== 0) return;
    const point = worldPoint(event);
    const fromStart = Math.hypot(point.x - start.x, point.y - start.y);
    const fromEnd = Math.hypot(point.x - end.x, point.y - end.y);
    selectReconnection(link, fromStart < fromEnd ? 'source' : 'target');
    captureLink(event);
  };
  const usePlus = (card: Card) => (onThisBoard(card) ? child(card) : locate(card));
  const start = (
    event: PointerEvent<HTMLElement>,
    card: Card | null,
    pan = false,
    moveGroup = false,
  ) => {
    if (
      busy ||
      (source !== null && (!linkMode || !pan || linking.current)) ||
      drag.current ||
      resizing.current ||
      (!pan && event.button !== 0) ||
      (!pan &&
        !moveGroup &&
        event.target instanceof Element &&
        event.target.closest('button:not(.card-title),select,input,textarea'))
    )
      return;
    event.stopPropagation();
    if (!pan && tool) {
      if ((tool === 'square' || tool === 'stroke') && marks.start(tool, worldPoint(event))) {
        event.currentTarget.setPointerCapture(event.pointerId);
        setSelectedId(null);
        markPointer.current = event.pointerId;
      }
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const selection = moveGroup || (card && group.cards.includes(card.id)) ? group : null;
    const selecting = !card && !selection && !pan && event.pointerType !== 'touch';
    const fromCardHalo = !!card && event.currentTarget === root.current;
    if (!card || fromCardHalo) {
      const input = document.activeElement;
      if (
        !pan &&
        event.target === event.currentTarget &&
        input instanceof HTMLTextAreaElement &&
        input.classList.contains('card-title-input')
      ) {
        input.blur();
      }
      event.preventDefault();
    }
    if (selecting) {
      setSelectedId(null);
      setGroup(emptySelection);
      marks.cancel();
    }
    const origin = card ? point(card) : { x: camera.x, y: camera.y };
    const rightClickTarget =
      pan && event.button === 2 && event.target instanceof Element ? event.target : null;
    if (rightClickTarget) handledRightPress.current = true;
    drag.current = {
      card,
      fromCardHalo,
      rightClickTarget,
      selecting,
      selection,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: origin.x,
      startY: origin.y,
      moved: false,
    };
  };
  const resized = (event: PointerEvent<HTMLElement>, current: ResizeGesture): Bounds => {
    const { width, height } = cardDimensions(current.card);
    const left = current.edge.includes('left');
    const top = current.edge.includes('top');
    const horizontal = left ? -1 : current.edge.includes('right') ? 1 : 0;
    const vertical = top ? -1 : current.edge.includes('bottom') ? 1 : 0;
    const next = clampCardSize(
      width + (horizontal * (event.clientX - current.x)) / current.scale,
      height + (vertical * (event.clientY - current.y)) / current.scale,
    );
    return {
      size: next,
      coordinates: {
        x: current.card.coordinates.x + (left ? width - next.width : 0),
        y: current.card.coordinates.y + (top ? height - next.height : 0),
      },
    };
  };
  const saveSize = async (card: Card, next: Bounds) => {
    const original = cardDimensions(card);
    if (original.width === next.size.width && original.height === next.size.height) return;
    setResizePreview({ id: card.id, ...next });
    try {
      await position({ ...card, ...next, autoHeight: false });
    } catch {
      setNotice('Не удалось сохранить размер карточки.');
    } finally {
      setResizePreview(null);
    }
  };
  const selectionIn = (box: DOMRect, board: HTMLElement): BoardSelection => {
    const covered = (selector: string, id: string) =>
      [...board.querySelectorAll<HTMLElement | SVGElement>(selector)].flatMap((element) => {
        const rect = element.getBoundingClientRect();
        return box.left <= rect.left &&
          box.right >= rect.right &&
          box.top <= rect.top &&
          box.bottom >= rect.bottom
          ? [Number(element.getAttribute(id))]
          : [];
      });
    return {
      cards: covered('.mind-card:not(.reference-card)', 'data-card-id'),
      marks: covered(
        '.mark-stroke[data-mark-id], .canvas-label-item[data-mark-id]',
        'data-mark-id',
      ),
    };
  };
  const selectionTarget = (element: Element) => {
    if (element.closest('input, textarea')) return null;
    const card = Number(
      element.closest('.mind-card:not(.reference-card)')?.getAttribute('data-card-id'),
    );
    if (card) return { kind: 'cards' as const, id: card };
    const mark = Number(element.closest('[data-menu-mark]')?.getAttribute('data-menu-mark'));
    return mark ? { kind: 'marks' as const, id: mark } : null;
  };
  const toggleSelection = ({ kind, id }: NonNullable<ReturnType<typeof selectionTarget>>) => {
    const selectedMark = marks.selected;
    const selectedCard =
      selectedId !== null && cards.some((card) => card.id === selectedId) ? selectedId : null;
    setGroup((current) => {
      const base =
        current.cards.length || current.marks.length
          ? current
          : {
              cards: selectedCard === null ? [] : [selectedCard],
              marks: selectedMark === null ? [] : [selectedMark],
            };
      const items = base[kind];
      return {
        ...base,
        [kind]: items.includes(id) ? items.filter((item) => item !== id) : [...items, id],
      };
    });
    setSelectedId(null);
    marks.cancel();
  };
  const offsetFor = (event: PointerEvent<HTMLElement>, current: Drag) => {
    const x = (event.clientX - current.x) / camera.scale;
    const y = (event.clientY - current.y) / camera.scale;
    if (!current.selection) return { x, y };
    const points = [
      ...cards
        .filter(({ id }) => current.selection?.cards.includes(id))
        .map(({ coordinates }) => coordinates),
      ...marks.items
        .filter(({ id }) => current.selection?.marks.includes(id))
        .flatMap((mark) => (mark.kind === 'label' ? [mark.at] : [mark.at, mark.end])),
    ];
    const limit = (value: number, axis: 'x' | 'y') =>
      points.reduce(
        (result, point) =>
          Math.max(-coordinateLimit - point[axis], Math.min(coordinateLimit - point[axis], result)),
        value,
      );
    return { x: limit(x, 'x'), y: limit(y, 'y') };
  };
  const showNearbyControls = (owner: Element | null, dragArea = false) => {
    root.current?.toggleAttribute('data-element-drag-area', dragArea);
    if (nearbyControlOwner.current !== owner) {
      nearbyControlOwner.current?.removeAttribute('data-controls-nearby');
      owner?.setAttribute('data-controls-nearby', '');
      nearbyControlOwner.current = owner;
    }
    if (
      dismissedCardActions !== null &&
      owner?.getAttribute('data-card-id') !== String(dismissedCardActions)
    ) {
      setDismissedCardActions(null);
    }
  };
  const controlOwnerAt = (target: EventTarget | null, position: MenuPosition) => {
    const board = root.current;
    if (!board || tool || source !== null) return null;
    return nearbyControls(
      board,
      target,
      position.clientX,
      position.clientY,
      camera.scale,
      worldPoint(position),
    );
  };
  const placeRecordPreview = (position: MenuPosition | null) => {
    const preview = recordPreview.current;
    if (!preview) return;
    if (position) {
      const { x, y } = worldPoint(position, newCardCenter);
      preview.style.transform = `translate(${x}px, ${y}px)`;
    }
    preview.style.visibility = position ? 'visible' : 'hidden';
  };
  const updateHover = (target: EventTarget | null, position: MenuPosition) => {
    const owner = controlOwnerAt(target, position);
    showNearbyControls(
      owner,
      !busy &&
        target === root.current &&
        (owner?.hasAttribute('data-card-id') === true ||
          (!marks.locked && shapeDragId(owner) !== null)),
    );
    placeRecordPreview(target === root.current ? position : null);
  };
  useLayoutEffect(() => {
    const position = mousePosition.current;
    if (position && !drag.current) {
      updateHover(document.elementFromPoint(position.clientX, position.clientY), position);
    }
  }, [camera, tool, source, previewEnabled, sidebarWidth, editingCardId]);
  const move = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && !event.buttons) {
      const position = { clientX: event.clientX, clientY: event.clientY };
      mousePosition.current = position;
      updateHover(event.target, position);
    }
    if (resizing.current) {
      if (event.pointerId === resizing.current.pointer)
        setResizePreview({ id: resizing.current.card.id, ...resized(event, resizing.current) });
      return;
    }
    if (markPointer.current === event.pointerId && marks.move(worldPoint(event), event.shiftKey))
      return;
    if (source !== null && (linking.current || (linkMode && !event.buttons && !drag.current))) {
      const press = linkPress.current;
      if (press && press.pointer !== event.pointerId) return;
      if (press && !press.moved) {
        if (Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) <= 5) return;
        press.moved = true;
        suppressLinkClick.current = true;
      }
      const candidate = cardAtPointer(event);
      if (linkMode && candidate === source && !linking.current) {
        setCursor(null);
        setTarget(null);
      } else {
        setCursor(worldPoint(event));
        setTarget(candidate);
      }
      return;
    }
    const current = drag.current;
    if (!current || busy || current.pointer !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    current.moved ||= Math.abs(dx) + Math.abs(dy) > 5;
    if (!current.moved) return;
    if (current.selecting && root.current) {
      const board = root.current.getBoundingClientRect();
      const box = dragRectangle(current, event, board);
      setMarquee({
        rect: new DOMRect(box.x - board.x, box.y - board.y, box.width, box.height),
        selection: selectionIn(box, root.current),
      });
    } else if (current.selection || current.card) {
      const { cards: draggedCards, marks: draggedMarks } = draggedSelection(current);
      setTrashHovered((draggedCards.length > 0 || draggedMarks.length > 0) && overTrash(event));
      const ids = current.selection?.cards ?? (current.card ? [current.card.id] : []);
      const offset = offsetFor(event, current);
      if (current.selection) {
        setGroupOffset(offset);
        setTemporary(
          Object.fromEntries(
            cards
              .filter((card) => ids.includes(card.id))
              .map((card) => [
                card.id,
                { x: card.coordinates.x + offset.x, y: card.coordinates.y + offset.y },
              ]),
          ),
        );
      } else if (current.card) {
        setTemporary({
          [current.card.id]: { x: current.startX + offset.x, y: current.startY + offset.y },
        });
      }
    } else setCamera((value) => ({ ...value, x: current.startX + dx, y: current.startY + dy }));
  };
  const end = async (event: PointerEvent<HTMLElement>, cancelled = false) => {
    const resize = resizing.current;
    if (resize) {
      if (resize.pointer !== event.pointerId) return;
      resizing.current = null;
      setResizePreview(null);
      if (!cancelled) await saveSize(resize.card, resized(event, resize));
      return;
    }
    if (markPointer.current === event.pointerId) {
      markPointer.current = null;
      if (cancelled) {
        marks.cancel();
        clearTool();
      } else {
        marks.move(worldPoint(event), event.shiftKey);
        if (marks.finish() && tool !== 'stroke') clearTool();
      }
      return;
    }
    if (linking.current && source !== null) {
      const press = linkPress.current;
      if (press && press.pointer !== event.pointerId) return;
      if (press && !press.moved) {
        if (linkMode && !cancelled) {
          linking.current = false;
          linkPress.current = null;
          return;
        }
        cancelLink();
        if (!cancelled && press.child) {
          if (event.pointerType === 'mouse') {
            setDismissedCardActions(press.child.id);
            if (linkFocus.current instanceof HTMLButtonElement) linkFocus.current.blur();
          }
          usePlus(press.child);
        }
        return;
      }
      const destination = cardAtPointer(event);
      if (!cancelled && destination !== null) await finishLink(source, destination);
      else {
        cancelLink();
        setNotice(cancelled ? 'Создание связи отменено.' : 'Отпустите связь на другой карточке.');
      }
      return;
    }
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    setTrashHovered(false);
    const moved =
      current.moved ||
      Math.abs(event.clientX - current.x) + Math.abs(event.clientY - current.y) > 5;
    if (current.rightClickTarget) {
      if (!cancelled && !moved) showMenu(current.rightClickTarget, event);
      return;
    }
    if (current.selecting) {
      setMarquee(null);
      const board = root.current;
      if (!cancelled && board && current.moved) {
        setGroup(selectionIn(dragRectangle(current, event, board.getBoundingClientRect()), board));
      }
      return;
    }
    try {
      if (cancelled) return;
      if (!moved) {
        if (current.card) {
          if (!current.fromCardHalo) selectCard(current.card);
        } else if (!current.selection) {
          marks.cancel();
          setSelectedId(null);
          setGroup(emptySelection);
        }
        return;
      }
      if (overTrash(event)) {
        const selection = draggedSelection(current);
        if (selection.cards.length || selection.marks.length) {
          if (busy) return;
          confirmGroup(selection);
          return;
        }
      }
      const offset = offsetFor(event, current);
      if (current.selection) {
        const moving = current.selection;
        const movingCards = cards.filter(({ id }) => moving.cards.includes(id));
        marks.applyMoved(await moveSelection(movingCards, moving.marks, { offset }));
      } else if (current.card) {
        const card = current.card;
        const coordinates = { x: current.startX + offset.x, y: current.startY + offset.y };
        if (onThisBoard(card)) await position({ ...card, size: cardDimensions(card), coordinates });
        else
          setReferences((value) => ({
            ...value,
            positions: { ...value.positions, [card.id]: coordinates },
          }));
      }
    } catch {
      // Ошибка показана приложением, положение откатывается.
    } finally {
      setTemporary({});
      setGroupOffset(null);
    }
  };
  const trashFromCanvas = async (card: Card) => {
    await remove(card);
    const positions = { ...references.positions };
    delete positions[String(card.id)];
    const next = { ids: references.ids.filter((id) => id !== card.id), positions };
    writeLocal(`${storageKey}:references`, next);
    setReferences(next);
    setExternal((items) => items.filter((item) => item.id !== card.id));
  };
  const confirmTrash = async () => {
    if (!trash || busy) return;
    setTrashError('');
    try {
      if ('card' in trash) await trashFromCanvas(trash.card);
      else if ('link' in trash) await disconnect(trash.link);
      else {
        await removeSelection(trash.selection, trash.requestId);
        setGroup(emptySelection);
      }
      setTrash(null);
    } catch (reason) {
      setTrashError(
        reason instanceof Error ? reason.message : 'Не удалось удалить выбранные элементы.',
      );
    }
  };
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (
        busy ||
        keyboardDisabled ||
        trash ||
        event.defaultPrevented ||
        event.isComposing ||
        (event.target instanceof Element && !!event.target.closest('dialog[open]'))
      )
        return;
      if (event.key === 'Escape' && tool) return;
      if (
        event.key === 'Escape' &&
        (source !== null ||
          marks.draft ||
          marks.selected !== null ||
          group.cards.length ||
          group.marks.length)
      ) {
        event.preventDefault();
        cancelLink();
        marks.cancel();
        setGroup(emptySelection);
        linkFocus.current?.focus();
        setSelectedId(null);
        return;
      }
      if (isTextInput(event) || event.ctrlKey || event.metaKey) return;
      if (event.altKey || (source !== null && event.key !== 'Escape')) return;
      const card = visible.find((item) => item.id === selection);
      if (event.key === '+' || event.key === '-' || event.key === '−') {
        event.preventDefault();
        zoom(camera.scale + (event.key === '+' ? zoomStep : -zoomStep));
      } else if (event.key === 'Escape') {
        setSelectedId(null);
      } else if (
        !event.repeat &&
        !event.shiftKey &&
        (event.key === 'Delete' || event.key === 'Backspace') &&
        !tool &&
        !marks.draft
      ) {
        event.preventDefault();
        if (group.cards.length || group.marks.length) confirmGroup(group);
        else if (marks.selected !== null) confirmGroup({ cards: [], marks: [marks.selected] });
        else if (card) requestTrash({ card });
      } else if (!event.repeat && !event.shiftKey && card && !tool && !marks.draft) {
        if (event.code === 'KeyE') {
          event.preventDefault();
          centerCard(card);
          open(card, true);
        } else if (event.code === 'KeyL') {
          event.preventDefault();
          beginLink(card.id);
        }
      }
      if (
        !event.defaultPrevented &&
        card &&
        !tool &&
        !marks.draft &&
        !group.cards.length &&
        !group.marks.length &&
        event.key.length === 1 &&
        event.key !== ' ' &&
        event.target instanceof Node &&
        root.current?.contains(event.target)
      ) {
        event.preventDefault();
        setTitleEdit({ id: card.id, initialText: event.key });
      }
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  });
  const sourceCard = allCards.find((card) => card.id === source);
  const movingStart = reconnecting?.moving === 'source';
  const destinationCard = allCards.find((card) => card.id === target);
  const snappedRoute = useMemo(() => {
    if (!sourceCard || !destinationCard || !validTarget(sourceCard.id, destinationCard.id))
      return null;
    const [from, to] = movingStart ? [destinationCard, sourceCard] : [sourceCard, destinationCard];
    const pending: CardLink = {
      source: from.id,
      target: to.id,
      label: '',
      sourceName: from.name,
      targetName: to.name,
      sourceProject: from.project,
      targetProject: to.project,
    };
    const old = reconnecting?.link;
    const planned = [
      ...links.filter((link) => !old || link.source !== old.source || link.target !== old.target),
      pending,
    ].sort((a, b) => a.source - b.source || a.target - b.target);
    return routeBoardLinks(planned, blocks).find(({ link }) => link === pending) ?? null;
  }, [sourceCard, destinationCard, movingStart, reconnecting, links, blocks]);
  const fixedBlock = blocks.find(({ id }) => id === source);
  const targetBlock = blocks.find(({ id }) => id === target && id !== source);
  const toward = targetBlock ?? cursor;
  const fixedEdge = fixedBlock && toward ? linkEdge(fixedBlock, toward) : null;
  const fixedPort = fixedBlock && fixedEdge ? linkPort(fixedBlock, fixedEdge) : null;
  const movingPort =
    targetBlock && fixedEdge
      ? linkPort(targetBlock, oppositeLinkEdge[fixedEdge])
      : cursor && { at: cursor };
  const draftRoute =
    snappedRoute ??
    (cursor && fixedPort && movingPort
      ? routeConnection(
          movingStart ? movingPort : fixedPort,
          movingStart ? fixedPort : movingPort,
          blocks,
        )
      : null);
  const linkNotice = sourceCard
    ? target !== null
      ? validTarget(sourceCard.id, target)
        ? linking.current
          ? 'Отпустите, чтобы связать'
          : 'Выберите запись, чтобы связать'
        : 'Недопустимая связь'
      : reconnecting
        ? 'Выберите карточку для нового конца связи'
        : `Начало связи: ${sourceCard.name}`
    : null;
  const highlightedGroup = marquee?.selection ?? group;
  const trashableCards = group.cards.length
    ? group.cards
    : cards.filter((card) => card.id === selection).map((card) => card.id);
  const worldStyle: CSSProperties & { '--board-scale': number } = {
    transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,
    '--board-scale': camera.scale,
  };
  return (
    <section
      ref={root}
      className="board"
      data-tool={tool ?? undefined}
      aria-label="Полотно проекта"
      tabIndex={0}
      onContextMenu={(event) => {
        // Браузер может вызвать contextmenu до отпускания кнопки мыши.
        if (event.button === 2 && handledRightPress.current) {
          event.preventDefault();
          return;
        }
        if (event.ctrlKey && event.target instanceof Element) {
          const item = selectionTarget(event.target);
          if (item) {
            if (
              !modifierSelectionHandled.current &&
              !busy &&
              !marks.locked &&
              !tool &&
              source === null
            ) {
              toggleSelection(item);
            }
            modifierSelectionHandled.current = false;
            event.preventDefault();
            return;
          }
        }
        if (event.target instanceof Element && showMenu(event.target, event)) {
          event.preventDefault();
        }
      }}
      onClickCapture={(event) => {
        if (
          appearanceCard ||
          (event.target instanceof Element && event.target.closest('.card-appearance-trigger'))
        )
          return;
        const press = canvasPress.current;
        canvasPress.current = null;
        if (linkMode) {
          if (!(event.target instanceof Element)) return;
          const id = event.target.closest('[data-card-id]')?.getAttribute('data-card-id');
          if (!id) return;
          event.stopPropagation();
          if (busy || event.button !== 0 || (event.detail !== 0 && press?.moved) || linking.current)
            return;
          const cardId = Number(id);
          if (source === null) beginLink(cardId);
          else if (source !== cardId) void finishLink(source, cardId);
          return;
        }
        if (tool === 'record' || press?.tool === 'record') {
          if (
            !busy &&
            tool === 'record' &&
            press?.tool === 'record' &&
            !press.moved &&
            event.button === 0 &&
            event.target === event.currentTarget
          ) {
            keepCameraOnEditorClose.current = editingCardId !== null;
            if (closeEditor() || editingCardId === null)
              createRecord(worldPoint(event, newCardCenter));
            else keepCameraOnEditorClose.current = false;
          }
          return;
        }
        if (
          event.button === 0 &&
          !press?.moved &&
          event.target instanceof Element &&
          (!event.target.closest('.mind-card, .board-context-menu, .board-trash') ||
            event.target.closest('.card-actions'))
        ) {
          const shape =
            event.target.closest('.mark-lines [data-menu-mark]') ||
            (event.target === event.currentTarget &&
              shapeDragId(controlOwnerAt(event.target, event)) !== null);
          keepCameraOnEditorClose.current = editingCardId !== null && Boolean(shape);
          if (!closeEditor()) keepCameraOnEditorClose.current = false;
        }
        if (
          (event.ctrlKey || event.metaKey) &&
          event.target instanceof Element &&
          selectionTarget(event.target)
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key === ' ' &&
          event.target instanceof Element &&
          !busy &&
          !marks.locked &&
          !tool &&
          source === null
        ) {
          const target = selectionTarget(event.target);
          if (target) {
            event.preventDefault();
            toggleSelection(target);
            return;
          }
        }
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        if (!(event.target instanceof Element)) return;
        const rect = event.target.getBoundingClientRect();
        if (showMenu(event.target, { clientX: rect.left + 12, clientY: rect.top + 12 }))
          event.preventDefault();
      }}
      onPointerDownCapture={(event) => {
        canvasPress.current =
          event.button === 0 ? { x: event.clientX, y: event.clientY, moved: false, tool } : null;
        modifierSelectionHandled.current = false;
        handledRightPress.current = false;
        if (
          event.button === 0 &&
          event.target instanceof Element &&
          !busy &&
          !marks.locked &&
          !tool &&
          source === null
        ) {
          const item = selectionTarget(event.target);
          if (item && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            event.stopPropagation();
            toggleSelection(item);
            modifierSelectionHandled.current = true;
            return;
          }
          if (item?.kind === 'marks' && event.target.closest('.mark-hit,.canvas-label')) {
            if (group.marks.includes(item.id)) start(event, null, false, true);
            else {
              setGroup(emptySelection);
              setSelectedId(null);
            }
          }
        }
        if (
          event.target instanceof Element &&
          event.target.closest('.board') === root.current &&
          (event.button === 1 ||
            (event.button === 2 && !event.ctrlKey && !event.target.closest(nativeContextTargets)))
        ) {
          event.preventDefault();
          placeRecordPreview(null);
          start(event, null, true);
        }
      }}
      onPointerDown={(event) => {
        if (
          source !== null &&
          !linking.current &&
          event.button === 0 &&
          event.target === event.currentTarget
        ) {
          cancelLink();
          return;
        }
        if (linkMode) return;
        const owner =
          event.button === 0 &&
          event.pointerType === 'mouse' &&
          event.target === event.currentTarget
            ? controlOwnerAt(event.target, event)
            : null;
        const markId = shapeDragId(owner);
        if (markId !== null && !marks.locked) {
          const id = Number(markId);
          if (group.marks.includes(id)) {
            start(event, null, false, true);
            return;
          }
          if (startShapeDrag.current?.(event, id)) {
            setGroup(emptySelection);
            setSelectedId(null);
            return;
          }
        }
        const cardId = owner?.getAttribute('data-card-id');
        start(event, cardId ? (visible.find((card) => card.id === Number(cardId)) ?? null) : null);
      }}
      onPointerMoveCapture={(event) => {
        const current = canvasPress.current;
        if (!current || current.moved) return;
        current.moved =
          Math.abs(event.clientX - current.x) + Math.abs(event.clientY - current.y) > 5;
        if (current.moved && current.tool === 'record') placeRecordPreview(null);
      }}
      onPointerMove={(event) => {
        if (presence)
          presence.pointer.current = { point: worldPoint(event), movedAt: performance.now() };
        move(event);
      }}
      onPointerLeave={() => {
        if (presence) presence.pointer.current = null;
        mousePosition.current = null;
        placeRecordPreview(null);
        showNearbyControls(null);
        if (linkMode && !linking.current) {
          setCursor(null);
          setTarget(null);
        }
      }}
      onPointerUp={(event) => {
        if (presence && event.pointerType === 'touch') presence.pointer.current = null;
        void end(event);
        if (recordPreview.current && event.pointerType === 'mouse' && !event.buttons) {
          const position = { clientX: event.clientX, clientY: event.clientY };
          mousePosition.current = position;
          updateHover(document.elementFromPoint(position.clientX, position.clientY), position);
        }
      }}
      onPointerCancel={(event) => {
        canvasPress.current = null;
        if (presence) presence.pointer.current = null;
        placeRecordPreview(null);
        void end(event, true);
      }}
    >
      <IconButton
        ref={trashButton}
        className="board-trash"
        icon="trash"
        label="Переместить выбранные записи в корзину"
        aria-haspopup="dialog"
        data-drop-active={trashHovered || undefined}
        disabled={busy || source !== null || !!tool || !trashableCards.length}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => confirmGroup({ cards: trashableCards, marks: [] })}
      />
      {presence && <BoardCursors peers={presence.peers} camera={camera} />}
      {contextMenu && (
        <BoardContextMenu
          x={contextMenu.clientX}
          y={contextMenu.clientY}
          label={contextMenu.target ? 'Действия элемента' : 'Инструменты полотна'}
          items={menuItems(contextMenu)}
          dismiss={dismissMenu}
        />
      )}
      {marquee && (
        <div
          className="board-marquee"
          aria-hidden="true"
          style={{
            left: marquee.rect.x,
            top: marquee.rect.y,
            width: marquee.rect.width,
            height: marquee.rect.height,
          }}
        />
      )}
      {marks.error && (
        <div className="mark-error" role="alert" onPointerDown={(event) => event.stopPropagation()}>
          {marks.error}{' '}
          <button className="text-button" onClick={marks.retry}>
            Повторить
          </button>
        </div>
      )}
      {referenceError && (
        <div
          className="canvas-reference-error"
          role="alert"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {referenceError}
          <button
            className="text-button"
            onClick={() => setReferenceRevision((value) => value + 1)}
          >
            Повторить
          </button>
        </div>
      )}
      <div className="board-world" style={worldStyle} inert={tool !== null && !linkMode}>
        <MarkLayer
          marks={marks}
          scale={camera.scale}
          busy={busy || source !== null || linkMode}
          group={highlightedGroup.marks}
          offset={groupOffset}
          shapeDragRef={startShapeDrag}
          overTrash={overTrash}
          onTrashHover={setTrashHovered}
          requestRemove={(id) => confirmGroup({ cards: [], marks: [id] })}
        />
        <svg className="connections" width="1" height="1" aria-hidden="true">
          {routedLinks.map(({ link, key, d, start, end }) => {
            const grouped =
              highlightedGroup.cards.includes(link.source) &&
              highlightedGroup.cards.includes(link.target);
            const appearance =
              grouped || highlightedLinks.has(link)
                ? 'related-link'
                : selection === null
                  ? ''
                  : 'dimmed-link';
            return (
              <g key={key}>
                <path
                  d={d}
                  className={`${appearance} ${reconnecting?.link.source === link.source && reconnecting.link.target === link.target ? 'reconnecting-link' : ''}`}
                />
                <path d={d} className="canvas-controls-range" data-link-label={`edge-${key}`} />
                <path
                  d={d}
                  className="link-hit"
                  onPointerDown={(event) => startReconnection(event, link, start, end)}
                  onPointerEnter={() => setHoveredLink(key)}
                  onPointerLeave={() => setHoveredLink(null)}
                  onClick={() => {
                    if (!suppressLinkClick.current) document.getElementById(`edge-${key}`)?.focus();
                  }}
                />
              </g>
            );
          })}
          {sourceCard && draftRoute && (
            <path
              className={`draft-link ${target !== null && !validTarget(sourceCard.id, target) ? 'invalid' : ''}`}
              d={draftRoute.d}
            />
          )}
        </svg>
        {routedLinks.map(({ link, key, center }) => (
          <LinkControl
            key={key}
            link={link}
            highlighted={hoveredLink === key}
            dimmed={selection !== null && !highlightedLinks.has(link)}
            busy={busy}
            inert={linkMode}
            style={{ left: center.x, top: center.y }}
            save={(item, label) => connect(item.source, item.target, label)}
            requestRemove={(link) => requestTrash({ link })}
            reassign={(moving) => selectReconnection(link, moving)}
          />
        ))}
        {visible.map((card) => {
          const connected = source !== null && target === card.id;
          const local = onThisBoard(card);
          const images = recordImages(card);
          const grouped = highlightedGroup.cards.includes(card.id);
          const cardSize = size(card);
          const hasReactions = Boolean(card.reactions?.like || card.reactions?.dislike);
          const titleSize = hasReactions ? { ...cardSize, height: cardSize.height - 22 } : cardSize;
          const style = {
            left: point(card).x,
            top: point(card).y,
            width: cardSize.width,
            height: cardSize.height,
            borderTopColor: card.lineColor ?? defaultLineColor,
          };
          return (
            <article
              key={card.id}
              data-card-id={card.id}
              data-link-source={(linkMode && source === card.id) || undefined}
              data-has-images={images.length > 0 || undefined}
              data-has-reactions={hasReactions || undefined}
              data-actions-dismissed={dismissedCardActions === card.id || undefined}
              className={`mind-card ${local ? '' : 'reference-card'} ${connected ? (validTarget(source ?? card.id, card.id) ? 'valid-target' : 'invalid-target') : ''} ${grouped ? 'grouped-card' : selection === card.id ? 'focused-card' : neighbors.has(card.id) ? 'related-card' : ''} ${temporary[card.id] ? 'dragging-card' : ''}`}
              style={style}
              onPointerDown={(event) => {
                if (!linkMode) {
                  start(event, card);
                  return;
                }
                if (busy || source !== null || drag.current || event.button !== 0) return;
                event.stopPropagation();
                beginLink(card.id);
                captureLink(event);
              }}
            >
              {images.length > 0 && (
                <div className="card-image-background" aria-hidden="true">
                  {images.map((url, index) => (
                    <img
                      key={index}
                      src={resolveMediaUrl(url)}
                      alt=""
                      draggable={false}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  ))}
                </div>
              )}
              {titleEdit?.id === card.id ? (
                <CardTitleEditor
                  card={card}
                  size={titleSize}
                  initialText={titleEdit.initialText}
                  selectText={titleEdit.selectText}
                  save={(name) => saveTitle(card.id, name)}
                  close={() => setTitleEdit((edit) => (edit?.id === card.id ? null : edit))}
                />
              ) : (
                <CardTitleFit text={card.name} size={titleSize}>
                  <button
                    className="card-title"
                    disabled={busy}
                    title={card.name}
                    aria-keyshortcuts={source === null && !tool ? 'F2' : undefined}
                    aria-label={
                      source !== null
                        ? `Связать с ${card.name}`
                        : linkMode
                          ? `Начать связь от записи ${card.name}`
                          : `Открыть запись ${card.name}`
                    }
                    aria-pressed={source === null ? grouped || selection === card.id : undefined}
                    onFocus={() => {
                      if (source !== null) setTarget(card.id);
                    }}
                    onBlur={() => {
                      if (!linking.current) setTarget(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'F2' || busy || source !== null || tool) return;
                      event.preventDefault();
                      highlightCard(card.id);
                      setTitleEdit({ id: card.id });
                    }}
                    onClick={(event) => {
                      if (event.ctrlKey || event.metaKey) return;
                      if (source !== null && !linking.current) void finishLink(source, card.id);
                      else if (event.detail === 0) selectCard(card);
                    }}
                  >
                    <span className="card-title-text">{card.name}</span>
                  </button>
                </CardTitleFit>
              )}
              {hasReactions && card.reactions && (
                <div className="card-reaction-counts">
                  {(['like', 'dislike'] as const).map((kind) => {
                    const count = card.reactions?.[kind];
                    if (!count) return null;
                    const label = kind === 'like' ? 'Лайки' : 'Дизлайки';
                    return (
                      <span
                        key={kind}
                        role="img"
                        aria-label={`${label}: ${count}`}
                        title={`${label}: ${count}`}
                        data-mine={card.reactions?.mine === kind || undefined}
                      >
                        <Icon name={kind} size={15} />
                        {count}
                      </span>
                    );
                  })}
                </div>
              )}
              {local &&
                !tool &&
                source === null &&
                resizeEdges.map((edge) => {
                  const keyboard = edge === 'bottom-right';
                  return (
                    <span
                      key={edge}
                      className={`card-edge ${edge}`}
                      role={keyboard ? 'button' : undefined}
                      aria-label={keyboard ? `Изменить размер: ${card.name}` : undefined}
                      aria-disabled={keyboard ? busy : undefined}
                      tabIndex={keyboard && !busy ? 0 : undefined}
                      aria-keyshortcuts={
                        keyboard ? 'ArrowLeft ArrowRight ArrowUp ArrowDown' : undefined
                      }
                      onPointerDown={(event) => {
                        if (busy || event.button !== 0 || resizing.current) return;
                        event.stopPropagation();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        resizing.current = {
                          card,
                          edge,
                          x: event.clientX,
                          y: event.clientY,
                          pointer: event.pointerId,
                          scale: camera.scale,
                        };
                      }}
                      onKeyDown={
                        keyboard
                          ? (event) => {
                              if (busy) return;
                              const dx =
                                event.key === 'ArrowRight'
                                  ? 16
                                  : event.key === 'ArrowLeft'
                                    ? -16
                                    : 0;
                              const dy =
                                event.key === 'ArrowDown' ? 16 : event.key === 'ArrowUp' ? -16 : 0;
                              if (!dx && !dy) return;
                              event.preventDefault();
                              const { width, height } = size(card);
                              void saveSize(card, {
                                size: clampCardSize(width + dx, height + dy),
                                coordinates: card.coordinates,
                              });
                            }
                          : undefined
                      }
                    />
                  );
                })}
              <div
                className="card-actions"
                hidden={linkMode}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
              >
                <div className="card-actions-below">
                  <IconButton
                    className="card-action link-output"
                    icon={local ? 'plus' : 'board'}
                    iconSize={20}
                    label={
                      local
                        ? `Добавить потомка к ${card.name}`
                        : `Открыть исходный проект ${card.name}`
                    }
                    tooltip={
                      local
                        ? 'Клик — добавить потомка. Перетащите, чтобы создать связь.'
                        : undefined
                    }
                    disabled={busy}
                    onPointerDown={(event) => {
                      if (busy || source !== null || event.button !== 0) return;
                      marks.cancel();
                      setGroup(emptySelection);
                      beginLink(card.id);
                      captureLink(event, card);
                    }}
                    onClick={(event) => {
                      if (event.detail === 0) usePlus(card);
                    }}
                  />
                </div>
                {!tool && source === null && (
                  <div className="card-actions-appearance">
                    <IconButton
                      className="card-appearance-trigger"
                      icon="palette"
                      iconSize={18}
                      label={`Цвет и реакции: ${card.name}`}
                      aria-haspopup="dialog"
                      disabled={busy}
                      onClick={() => setAppearanceCard(card)}
                    />
                  </div>
                )}
              </div>
            </article>
          );
        })}
        {previewEnabled && (
          <div
            ref={recordPreview}
            className="mind-card record-preview"
            style={newCardSize}
            aria-hidden="true"
          >
            <CardTitleFit text={defaultCardName} size={newCardSize}>
              <span className="card-title card-title-text">{defaultCardName}</span>
            </CardTitleFit>
          </div>
        )}
      </div>
      {!allCards.length && !marks.items.length && !tool && !marks.draft && (
        <div className="board-empty">
          <span>✧</span>
          <h2>Здесь пока пусто</h2>
          <p>Добавьте запись.</p>
        </div>
      )}
      <div className="zoom-controls" onPointerDown={(event) => event.stopPropagation()}>
        <button aria-label="Уменьшить масштаб" onClick={() => zoom(camera.scale - zoomStep)}>
          −
        </button>
        <input
          aria-label="Масштаб полотна"
          type="range"
          min={Math.round((minScale / defaultScale) * 100)}
          max={Math.round((maxScale / defaultScale) * 100)}
          step="1"
          value={Math.round((camera.scale / defaultScale) * 100)}
          aria-valuetext={`${Math.round((camera.scale / defaultScale) * 100)}%`}
          onChange={(event) => zoom((Number(event.target.value) * defaultScale) / 100)}
        />
        <button
          className="zoom-reset"
          aria-label="Сбросить масштаб до 100%"
          onClick={() => zoom(defaultScale)}
        >
          {Math.round((camera.scale / defaultScale) * 100)}%
        </button>
        <button aria-label="Увеличить масштаб" onClick={() => zoom(camera.scale + zoomStep)}>
          ＋
        </button>
      </div>
      <span className="sr-only" role="status">
        {linkNotice ??
          (group.cards.length || group.marks.length
            ? `Выделено элементов: ${group.cards.length + group.marks.length}`
            : notice || (linkMode ? 'Выберите начальную запись.' : ''))}
      </span>
      {trash && (
        <TrashDialog
          target={trash}
          error={trashError}
          busy={busy}
          cancel={() => setTrash(null)}
          confirm={() => void confirmTrash()}
        />
      )}
      {appearanceCard && (
        <CardAppearanceDialog
          card={appearanceCard}
          dismiss={() => setAppearanceCard(null)}
          save={async (patch) => {
            const saved = await api.setCardAppearance(appearanceCard.id, patch);
            if (onThisBoard(saved)) appearanceSaved(saved);
            else setExternal((items) => items.map((item) => (item.id === saved.id ? saved : item)));
          }}
        />
      )}
    </section>
  );
}
