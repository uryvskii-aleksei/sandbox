import type { Card, CardLink, DocumentNode } from './types';

export const cardWidth = 188;
export const cardHeight = 94;
export const defaultCardName = 'Новая запись';
export const cardColumnStep = cardWidth + 60;
export const cardDimensions = (card: Card) =>
  !card.size ||
  (card.size.width === cardWidth &&
    (card.autoHeight === true || (card.autoHeight === undefined && card.size.height === 70)))
    ? { width: cardWidth, height: cardHeight }
    : card.size;
export const clampCardSize = (width: number, height: number) => ({
  width: Math.max(180, Math.min(920, Math.round(width))),
  height: Math.max(70, Math.min(760, Math.round(height))),
});

export function childPosition(cards: Card[], parent: Card): Card['coordinates'] {
  const rowStep = cardHeight + 285;
  const clearance = 30;
  for (let index = 0; index <= cards.length; index++) {
    const point = {
      x: parent.coordinates.x + (index % 5) * cardColumnStep,
      y:
        parent.coordinates.y +
        cardDimensions(parent).height +
        135 +
        Math.floor(index / 5) * rowStep,
    };
    if (
      cards.every(
        (card) =>
          point.x + cardWidth + clearance <= card.coordinates.x ||
          point.x >= card.coordinates.x + cardDimensions(card).width + clearance ||
          point.y + cardHeight + clearance <= card.coordinates.y ||
          point.y >= card.coordinates.y + cardDimensions(card).height + clearance,
      )
    )
      return point;
  }
  return {
    x: parent.coordinates.x + cardColumnStep,
    y: parent.coordinates.y + (cards.length + 1) * rowStep,
  };
}

function documentText(node: DocumentNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'memoMedia') {
    const title: unknown = node.attrs?.title;
    return typeof title === 'string' ? title : '';
  }
  if (node.type === 'memoSection') {
    const title: unknown = node.attrs?.title;
    return [typeof title === 'string' ? title : '', ...(node.content?.map(documentText) ?? [])]
      .filter(Boolean)
      .join('\n');
  }
  const separator = node.type === 'paragraph' || node.type === 'heading' ? '' : '\n';
  return node.content?.map(documentText).join(separator) ?? '';
}

export function excerpt(card: Card): string {
  return card.document ? documentText(card.document).trim() : '';
}

export function canConnect(links: CardLink[], source: number, target: number): boolean {
  const pending = [target];
  const visited = new Set<number>();
  while (pending.length) {
    const id = pending.pop();
    if (id === source) return false;
    if (id === undefined || visited.has(id)) continue;
    visited.add(id);
    pending.push(...links.filter((link) => link.source === id).map((link) => link.target));
  }
  return true;
}

export function branchIds(links: CardLink[], root: number): Set<number> {
  const result = new Set<number>();
  const pending = [root];
  while (pending.length) {
    const id = pending.pop();
    if (id === undefined || result.has(id)) continue;
    result.add(id);
    pending.push(...links.filter((link) => link.source === id).map((link) => link.target));
  }
  return result;
}

export function contentSignature(card: Card): string {
  return JSON.stringify({
    name: card.name,
    document: card.document,
  });
}

// Сохраняем ввод, сделанный во время запроса.
export function reconcileSaved(current: Card, sent: Card, saved: Card): Card {
  return {
    ...current,
    name: current.name === sent.name ? saved.name : current.name,
    version: saved.version,
    document:
      JSON.stringify(current.document) === JSON.stringify(sent.document)
        ? saved.document
        : current.document,
  };
}

export function activeLinks(links: CardLink[], card: number | null): Set<CardLink> {
  const result = new Set<CardLink>();
  if (card === null) return result;
  const active = card;

  const incoming = new Map<number, CardLink[]>();
  const outgoing = new Map<number, CardLink[]>();
  const add = (index: Map<number, CardLink[]>, id: number, link: CardLink) => {
    const branch = index.get(id);
    if (branch) branch.push(link);
    else index.set(id, [link]);
  };
  for (const link of links) {
    add(incoming, link.target, link);
    add(outgoing, link.source, link);
  }

  const walk = (index: Map<number, CardLink[]>, next: 'source' | 'target') => {
    const pending = [active];
    const visited = new Set<number>();
    while (pending.length) {
      const id = pending.pop();
      if (id === undefined || visited.has(id)) continue;
      visited.add(id);
      for (const link of index.get(id) ?? []) {
        result.add(link);
        pending.push(link[next]);
      }
    }
  };
  walk(incoming, 'source');
  walk(outgoing, 'target');
  return result;
}
