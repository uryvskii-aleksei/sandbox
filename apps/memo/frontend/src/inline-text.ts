import type { DocumentNode } from './types';

const nodeText = (node: DocumentNode) => (node.type === 'hardBreak' ? '\n' : (node.text ?? ''));

export const inlineText = (nodes: DocumentNode[] = []) => nodes.map(nodeText).join('');

export function textNodes(text: string): DocumentNode[] {
  return text
    .split('\n')
    .flatMap((line, index) => [
      ...(index ? [{ type: 'hardBreak' }] : []),
      ...(line ? [{ type: 'text', text: line }] : []),
    ]);
}

export function replaceInlineText(node: DocumentNode, value: string): DocumentNode {
  const current = node.content ?? [];
  const previous = inlineText(current);
  if (value === previous) return node;

  const existing = Array.from(previous);
  const next = Array.from(value);
  let prefix = 0;
  let suffix = 0;
  while (prefix < existing.length && existing[prefix] === next[prefix]) prefix++;
  while (
    suffix < existing.length - prefix &&
    suffix < next.length - prefix &&
    existing[existing.length - 1 - suffix] === next[next.length - 1 - suffix]
  )
    suffix++;

  const prefixLength = existing.slice(0, prefix).join('').length;
  const suffixOffset = existing.slice(0, existing.length - suffix).join('').length;
  const before: DocumentNode[] = [];
  const after: DocumentNode[] = [];
  let marks: DocumentNode['marks'];
  let offset = 0;
  for (const part of current) {
    const text = nodeText(part);
    const end = offset + text.length;
    // Вставленный текст наследует оформление первой заменяемой части.
    if (
      part.type === 'text' &&
      offset <= prefixLength &&
      (prefixLength < end || (prefixLength === end && end === previous.length))
    ) {
      marks = part.marks;
    }
    if (offset < prefixLength) {
      before.push(
        end <= prefixLength ? part : { ...part, text: text.slice(0, prefixLength - offset) },
      );
    }
    if (end > suffixOffset) {
      after.push(
        offset >= suffixOffset ? part : { ...part, text: text.slice(suffixOffset - offset) },
      );
    }
    offset = end;
  }
  const inserted = textNodes(next.slice(prefix, next.length - suffix).join(''));
  const content: DocumentNode[] = [];
  for (const part of [
    ...before,
    ...inserted.map((item) => (item.type === 'text' && marks ? { ...item, marks } : item)),
    ...after,
  ]) {
    const previousPart = content.at(-1);
    if (
      previousPart?.type === 'text' &&
      part.type === 'text' &&
      JSON.stringify(previousPart.marks ?? []) === JSON.stringify(part.marks ?? [])
    ) {
      content[content.length - 1] = {
        ...previousPart,
        text: (previousPart.text ?? '') + (part.text ?? ''),
      };
    } else content.push(part);
  }
  return { ...node, content };
}
