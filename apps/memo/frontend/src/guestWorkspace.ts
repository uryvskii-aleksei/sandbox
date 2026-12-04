import { ApiError } from './api';
import type { WorkspaceDataClient } from './WorkspaceClient';
import { withoutEmptySections } from './document';
import {
  canConnect,
  cardColumnStep,
  cardDimensions,
  cardHeight,
  cardWidth,
  defaultCardName,
} from './graph';
import type { EntityRef } from './routes';
import { guestUserId, readDraft } from './storage';
import type { BoardMark, Card, CardLink, GuestProjectSnapshot, Project } from './types';

export const guestProjectId = 1;
const defaultName = 'Мой проект';
type Edge = Pick<CardLink, 'source' | 'target' | 'label'>;
type Point = Card['coordinates'];

export function createGuestWorkspace() {
  let name = defaultName;
  let sequence = 0;
  let edges: Edge[] = [];
  const cards = new Map<number, Card>();
  const marks = new Map<number, BoardMark>();
  const liveCards = () => Array.from(cards.values()).filter((card) => !card.deletedAt);
  const project = (): Project => ({ id: guestProjectId, name, cards: liveCards().length });
  const missing = () => {
    throw new ApiError('Элемент полотна не найден.', 404);
  };
  const cardAt = (id: EntityRef): Card => {
    const card =
      typeof id === 'number' ? cards.get(id) : liveCards().find((item) => item.publicId === id);
    return !card || card.deletedAt ? missing() : card;
  };
  const markAt = (id: number) => marks.get(id) ?? missing();
  const changeCard = (card: Card) => {
    const saved = { ...card, version: card.version + 1 };
    cards.set(saved.id, saved);
    return structuredClone(saved);
  };
  const linkOutput = (edge: Edge): CardLink => ({
    ...edge,
    sourceName: cards.get(edge.source)?.name ?? '',
    targetName: cards.get(edge.target)?.name ?? '',
    sourceProject: guestProjectId,
    targetProject: guestProjectId,
  });
  const activeEdges = () =>
    edges.filter(
      ({ source, target }) => !cards.get(source)?.deletedAt && !cards.get(target)?.deletedAt,
    );
  const updateParent = (id: number) => {
    const card = cardAt(id);
    changeCard({ ...card, parent: edges.find((edge) => edge.target === id)?.source ?? null });
  };
  const connect: WorkspaceDataClient['connect'] = async (source, target, label = '') => {
    cardAt(source);
    cardAt(target);
    const remaining = edges.filter((edge) => edge.source !== source || edge.target !== target);
    if (!canConnect(remaining.map(linkOutput), source, target))
      throw new ApiError('Эта связь создаёт цикл.', 422);
    const edge = { source, target, label: label.trim() };
    edges = [...remaining, edge];
    updateParent(target);
    return linkOutput(edge);
  };
  const trashCards = (ids: number[]) => {
    const selected = ids.map(cardAt);
    for (const card of selected) changeCard({ ...card, deletedAt: new Date().toISOString() });
  };
  const nextPoint = (): Point => {
    const neighbors = liveCards();
    const clearance = 24;
    for (let index = 0; index <= neighbors.length * 20; index++) {
      const x = 80 + (index % 3) * cardColumnStep;
      const y = 80 + Math.floor(index / 3) * (cardHeight + 67.5);
      if (
        neighbors.every((card) => {
          const point = card.coordinates;
          const size = cardDimensions(card);
          return (
            x + cardWidth + clearance <= point.x ||
            point.x + size.width + clearance <= x ||
            y + cardHeight + clearance <= point.y ||
            point.y + size.height + clearance <= y
          );
        })
      )
        return { x, y };
    }
    return { x: 1200, y: 80 };
  };
  const shiftPoint = (point: Point, offset: Point): Point => ({
    x: point.x + offset.x,
    y: point.y + offset.y,
  });
  const shiftMark = (mark: BoardMark, offset: Point): BoardMark =>
    mark.kind === 'label'
      ? { ...mark, at: shiftPoint(mark.at, offset) }
      : { ...mark, at: shiftPoint(mark.at, offset), end: shiftPoint(mark.end, offset) };

  const client: WorkspaceDataClient = {
    projects: async () => [project()],
    project: async () => project(),
    renameProject: async (_id, next) => {
      name = next.trim();
      return project();
    },
    cards: async () => structuredClone(liveCards()),
    links: async () => activeEdges().map(linkOutput),
    card: async (id) => structuredClone(cardAt(id)),
    visit: async (id) => structuredClone(cardAt(id)),
    capture: async (body) => {
      const card: Card = {
        id: ++sequence,
        name: body.name?.trim() || defaultCardName,
        project: guestProjectId,
        parent: null,
        size: { width: cardWidth, height: cardHeight },
        autoHeight: true,
        coordinates: body.coordinates ?? nextPoint(),
        version: 1,
        document: body.document,
      };
      cards.set(card.id, card);
      if (body.parent) await connect(body.parent, card.id);
      return structuredClone(cardAt(card.id));
    },
    saveCard: async (card) => {
      const current = cardAt(card.id);
      return changeCard({
        ...current,
        name: card.name.trim(),
        document: card.document,
        size: current.autoHeight ? card.size : current.size,
      });
    },
    setCardAppearance: async (id, { lineColor, reaction }) => {
      const card = cardAt(id);
      const updated = {
        ...card,
        lineColor: lineColor ?? card.lineColor,
        reactions:
          reaction === undefined
            ? card.reactions
            : {
                like: Number(reaction === 'like'),
                dislike: Number(reaction === 'dislike'),
                mine: reaction,
              },
      };
      cards.set(id, updated);
      return structuredClone(updated);
    },
    position: async (card) => {
      const current = cardAt(card.id);
      return changeCard({
        ...current,
        coordinates: card.coordinates,
        size: card.size,
        autoHeight: card.autoHeight,
      });
    },
    copyCard: async (id, body) => {
      const duplicate: Card = {
        ...structuredClone(cardAt(id)),
        reactions: undefined,
        id: ++sequence,
        version: 1,
        parent: null,
        coordinates: body.coordinates,
      };
      cards.set(duplicate.id, duplicate);
      return structuredClone(duplicate);
    },
    deleteCard: async (id) => {
      trashCards([id]);
      return null;
    },
    restoreCard: async (id) => {
      const card = cards.get(id) ?? missing();
      return changeCard({ ...card, deletedAt: null });
    },
    connect,
    disconnect: async (link) => {
      edges = edges.filter((edge) => edge.source !== link.source || edge.target !== link.target);
      updateParent(link.target);
      return null;
    },
    reconnectLink: async (link, source, target) => {
      const prior = edges;
      edges = prior.filter((edge) => edge.source !== link.source || edge.target !== link.target);
      try {
        const saved = await connect(source, target, link.label);
        if (link.target !== target) updateParent(link.target);
        return saved;
      } catch (reason) {
        edges = prior;
        throw reason;
      }
    },
    marks: async () => structuredClone(Array.from(marks.values())),
    createMark: async (_project, mark) => {
      const created = { ...structuredClone(mark), id: ++sequence };
      marks.set(created.id, created);
      return created;
    },
    editMark: async (id, patch) => {
      const updated = { ...markAt(id), ...structuredClone(patch) };
      marks.set(id, updated);
      return updated;
    },
    deleteMark: async (id) => {
      marks.delete(id);
      return null;
    },
    moveSelection: async (_project, selected, selectedMarks, { offset }) => {
      const cardRows = selected.map(({ id }) => cardAt(id));
      const markRows = selectedMarks.map(markAt);
      return {
        cards: cardRows.map((card) =>
          changeCard({
            ...card,
            coordinates: shiftPoint(card.coordinates, offset),
          }),
        ),
        marks: markRows.map((mark) => {
          const moved = shiftMark(mark, offset);
          marks.set(mark.id, moved);
          return moved;
        }),
      };
    },
    trashSelection: async (_project, ids, selectedMarks) => {
      trashCards(ids);
      for (const id of selectedMarks) marks.delete(id);
      return null;
    },
  };
  const snapshot = (): GuestProjectSnapshot | null => {
    const entries = liveCards();
    const visibleMarks = Array.from(marks.values());
    if (!entries.length && !visibleMarks.length && name === defaultName) return null;
    return structuredClone({
      name,
      cards: entries.map((entry) => {
        const draft = readDraft(guestUserId, entry.id)?.card;
        const card = withoutEmptySections({
          ...entry,
          name: draft?.version === entry.version ? draft.name : entry.name,
          document: draft?.document ?? entry.document,
        });
        const { id, name, coordinates, autoHeight, document } = card;
        return {
          id,
          name,
          coordinates,
          size: cardDimensions(card),
          autoHeight,
          lineColor: card.lineColor,
          reaction: card.reactions?.mine,
          document,
        };
      }),
      links: activeEdges(),
      marks: visibleMarks,
    });
  };
  return { client, snapshot };
}
