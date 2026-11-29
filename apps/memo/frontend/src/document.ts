import { safeUrl } from './types';
import { textNodes } from './inline-text';
import type { Card, DocumentNode, MemoDocument } from './types';

export interface RecordSection {
  id: string;
  title: string;
  document: MemoDocument;
}

export const recordBlockOptions = [
  { kind: 'text', label: 'Текст', icon: 'text' },
  { kind: 'image', label: 'Изображение', icon: 'image' },
  { kind: 'date', label: 'Дата', icon: 'calendar' },
  { kind: 'link', label: 'Ссылка', icon: 'link' },
  { kind: 'file', label: 'Файл', icon: 'record' },
] as const;

export type RecordBlockKind = (typeof recordBlockOptions)[number]['kind'];
type StructuredKind = Exclude<RecordBlockKind, 'text'>;

export function blockDocument(kind: RecordBlockKind, value = '', title = ''): MemoDocument {
  if (kind === 'text') return textDocument(value);
  const node: DocumentNode =
    kind === 'image' || kind === 'file'
      ? { type: 'memoMedia', attrs: { kind, src: value, title } }
      : kind === 'link'
        ? { type: 'memoLink', attrs: { href: value } }
        : { type: 'memoDate', attrs: { value } };
  return { type: 'doc', content: [node] };
}

export function structuredBlock(document: MemoDocument): {
  kind: StructuredKind;
  value: string;
  title: string;
} | null {
  if (document.content.length !== 1) return null;
  const [{ type, attrs }] = document.content;
  const string = (key: string) => (typeof attrs?.[key] === 'string' ? attrs[key] : '');
  if (type === 'memoMedia' && (attrs?.kind === 'image' || attrs?.kind === 'file')) {
    return { kind: attrs.kind, value: string('src'), title: string('title') };
  }
  if (type === 'memoLink') return { kind: 'link', value: string('href'), title: '' };
  if (type === 'memoDate') return { kind: 'date', value: string('value'), title: '' };
  return null;
}

export function hasSectionContent({ title, document }: RecordSection): boolean {
  return (
    !!title || document.content.some((node) => node.type !== 'paragraph' || !!node.content?.length)
  );
}

export function sectionText({ document }: RecordSection): string | null {
  const paragraphs: string[] = [];
  for (const paragraph of document.content) {
    if (paragraph.type !== 'paragraph') return null;
    let text = '';
    for (const node of paragraph.content ?? []) {
      if (node.type === 'hardBreak') text += '\n';
      else if (node.type === 'text' && !node.marks?.length) text += node.text ?? '';
      else return null;
    }
    paragraphs.push(text);
  }
  return paragraphs.join('\n');
}

export function hasEditableText(node: DocumentNode): boolean {
  return (
    node.type === 'paragraph' ||
    node.type === 'heading' ||
    (node.content?.some(hasEditableText) ?? false)
  );
}

export function textDocument(text: string): MemoDocument {
  const content = textNodes(text);
  return {
    type: 'doc',
    content: [content.length ? { type: 'paragraph', content } : { type: 'paragraph' }],
  };
}

export function withoutEmptySections(card: Card): Card {
  if (!card.document?.content.every((node) => node.type === 'memoSection')) return card;
  const sections = recordSections(card);
  const populated = sections.filter((section) => {
    const block = structuredBlock(section.document);
    if (block) return !!block.value.trim();
    const text = sectionText(section);
    return text === null || !!section.title || !!text.trim();
  });
  return populated.length === sections.length
    ? card
    : { ...card, document: sectionDocument(populated) };
}

export function recordSections(card: Card): RecordSection[] {
  const document = card.document;
  if (!document) return [];
  if (!document.content.every((node) => node.type === 'memoSection'))
    return [{ id: 'text', title: '', document }];
  return document.content.map((node, index) => ({
    id: typeof node.attrs?.id === 'string' ? node.attrs.id : `section-${index}`,
    title: typeof node.attrs?.title === 'string' ? node.attrs.title : '',
    document: {
      type: 'doc',
      content: node.content?.length ? node.content : [{ type: 'paragraph' }],
    },
  }));
}

export function sectionDocument(sections: RecordSection[]): MemoDocument {
  if (!sections.length) return { type: 'doc', content: [{ type: 'paragraph' }] };
  return {
    type: 'doc',
    content: sections.map(({ id, title, document }) => ({
      type: 'memoSection',
      attrs: { id, title },
      content: document.content,
    })),
  };
}

export const documentUrl = (value: string) =>
  /^(?:https?:\/\/|\/(?:[a-zA-Z0-9_-]+\/)*api\/media\/[a-f0-9]{32}$)/i.test(value)
    ? safeUrl(value)
    : '';

export function recordImages(card: Card): string[] {
  const images: string[] = [];
  const visit = (node: DocumentNode) => {
    if (
      node.type === 'memoMedia' &&
      node.attrs?.kind === 'image' &&
      typeof node.attrs.src === 'string'
    ) {
      const url = documentUrl(node.attrs.src);
      if (url) images.push(url);
    }
    node.content?.forEach(visit);
  };
  if (card.document) visit(card.document);
  return images;
}
