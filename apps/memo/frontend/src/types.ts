export interface DocumentNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocumentNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}

export type MemoDocument = DocumentNode & { type: 'doc'; content: DocumentNode[] };

export interface User {
  id: number;
  email: string;
}
export interface Session {
  user: User | null;
  csrfToken: string;
}
export interface Project {
  access?: 'owner' | 'editor';
  id: number;
  publicId?: string;
  name: string;
  cards?: number;
  inbox?: boolean;
  deletedAt?: string | null;
}
export interface BoardCursor {
  id: string;
  user: number;
  name: string;
  email: string;
  point: { x: number; y: number } | null;
}
export interface ImportedGuestProject extends Project {
  cardIds?: Record<number, number>;
}
export type CardReaction = 'like' | 'dislike';
export interface CardAppearanceUpdate {
  lineColor?: string;
  reaction?: CardReaction | null;
}
export const defaultLineColor = '#1f408a';
export interface Card {
  id: number;
  publicId?: string;
  project: number;
  name: string;
  parent: number | null;
  coordinates: { x: number; y: number };
  size?: { width: number; height: number };
  autoHeight?: boolean;
  lineColor?: string;
  reactions?: { like: number; dislike: number; mine: CardReaction | null };
  version: number;
  document?: MemoDocument;
  pinned?: boolean;
  deletedAt?: string | null;
  updatedAt?: string | null;
  openedAt?: string | null;
}
// Существующий тип square хранит и квадраты, и прямоугольники.
export type SketchKind = 'line' | 'square';
export type Sketch = {
  at: Card['coordinates'];
  end: Card['coordinates'];
  text?: string;
} & ({ kind: SketchKind } | { kind: 'stroke'; points: Card['coordinates'][] });
export type NewBoardMark =
  { kind: 'label'; at: Card['coordinates']; text: string; scale?: number } | Sketch;
export type BoardMark = NewBoardMark & { id: number };
export type BoardClipboard = { cardId: number } | { mark: NewBoardMark };
export interface GuestProjectSnapshot {
  name: string;
  cards: (Pick<Card, 'id' | 'name' | 'coordinates' | 'size' | 'autoHeight' | 'document'> &
    CardAppearanceUpdate)[];
  links: Pick<CardLink, 'source' | 'target' | 'label'>[];
  marks: BoardMark[];
}
export interface BoardMarkUpdate {
  at?: Card['coordinates'];
  end?: Card['coordinates'];
  text?: string;
  scale?: number;
}
export interface BoardSelection {
  cards: number[];
  marks: number[];
}
export type BoardMove = { offset: Card['coordinates'] };
export interface CardLink {
  source: number;
  target: number;
  label: string;
  sourceName: string;
  targetName: string;
  sourceProject: number;
  targetProject: number;
}
export interface SearchResult {
  cards: Card[];
  hasMore: boolean;
}
export interface Trash {
  cards: Card[];
  projects: Project[];
}
export interface LinkPreview {
  title: string;
  description: string;
  image: string;
  link: string;
}
export function moveItem<T>(values: T[], index: number, offset: number): T[] {
  const destination = index + offset;
  if (destination < 0 || destination >= values.length) return values;
  const result = [...values];
  const [item] = result.splice(index, 1);
  result.splice(destination, 0, item);
  return result;
}

export function safeUrl(value: string): string {
  if (/[\\\x00-\x20]/.test(value)) return '';
  if (/^\/(?!\/)/.test(value)) return value;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}
