import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { resolveMediaUrl } from './api';
import { documentUrl, hasSectionContent, sectionText, textDocument } from './document';
import type { RecordSection } from './document';
import { inlineText, replaceInlineText } from './inline-text';
import type { DocumentNode, MemoDocument } from './types';

export function RecordTextInput({
  label,
  value,
  change,
  readOnly,
  autoFocus,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
  readOnly?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <div className="record-text-draft">
      <span className="record-text-mirror" aria-hidden="true">
        {value + '\u200b'}
      </span>
      <textarea
        className="record-text-input"
        aria-label={label}
        rows={1}
        autoFocus={autoFocus}
        readOnly={readOnly}
        value={value}
        onChange={(event) => change(event.target.value)}
      />
    </div>
  );
}

interface NodeEditor {
  change: (node: DocumentNode) => void;
  claimFocus: () => boolean;
  readOnly: boolean;
}

function contentNodes(
  nodes: DocumentNode[] = [],
  change?: (nodes: DocumentNode[]) => void,
  editing?: Omit<NodeEditor, 'change'>,
): ReactNode {
  return nodes.map((node, index) => (
    <Fragment key={index}>
      {contentNode(
        node,
        change && editing
          ? {
              ...editing,
              change: (next) =>
                change(nodes.map((item, position) => (position === index ? next : item))),
            }
          : undefined,
      )}
    </Fragment>
  ));
}

function contentNode(node: DocumentNode, editor?: NodeEditor): ReactNode {
  const children = () =>
    contentNodes(
      node.content,
      editor && ((content) => editor.change({ ...node, content })),
      editor,
    );
  if (
    editor &&
    (node.type === 'paragraph' || node.type === 'heading' || node.type === 'memoPopover')
  ) {
    const archivedPopover = node.type === 'memoPopover';
    return (
      <RecordTextInput
        label={node.type === 'heading' ? 'Заголовок' : 'Текст'}
        value={archivedPopover ? String(node.attrs?.value ?? '') : inlineText(node.content)}
        change={(value) =>
          editor.change(
            archivedPopover ? textDocument(value).content[0] : replaceInlineText(node, value),
          )
        }
        autoFocus={editor.claimFocus()}
        readOnly={editor.readOnly}
      />
    );
  }
  switch (node.type) {
    case 'text':
      return (
        node.marks?.reduce<ReactNode>((content, mark) => {
          if (mark.type === 'bold') return <strong>{content}</strong>;
          if (mark.type === 'italic') return <em>{content}</em>;
          const href =
            mark.type === 'link' && typeof mark.attrs?.href === 'string'
              ? documentUrl(resolveMediaUrl(mark.attrs.href))
              : '';
          return href ? (
            <a href={href} target="_blank" rel="noreferrer">
              {content}
            </a>
          ) : (
            content
          );
        }, node.text) ?? node.text
      );
    case 'hardBreak':
      return <br />;
    case 'paragraph':
      return node.content?.length ? <p>{children()}</p> : null;
    case 'heading':
      return node.attrs?.level === 3 ? <h4>{children()}</h4> : <h3>{children()}</h3>;
    case 'bulletList':
      return <ul>{children()}</ul>;
    case 'orderedList':
      return (
        <ol start={typeof node.attrs?.start === 'number' ? node.attrs.start : 1}>{children()}</ol>
      );
    case 'listItem':
      return <li>{children()}</li>;
    case 'memoDate': {
      const value = typeof node.attrs?.value === 'string' ? node.attrs.value : '';
      return value ? <time dateTime={value}>{value.split('-').reverse().join('.')}</time> : null;
    }
    case 'memoLink': {
      const href =
        typeof node.attrs?.href === 'string' ? documentUrl(resolveMediaUrl(node.attrs.href)) : '';
      return href ? (
        <a href={href} target="_blank" rel="noreferrer">
          {href}
        </a>
      ) : null;
    }
    case 'memoPopover':
      return typeof node.attrs?.value === 'string' ? (
        <p className="record-plain-text">{node.attrs.value}</p>
      ) : null;
    case 'memoMedia': {
      const src =
        typeof node.attrs?.src === 'string' ? documentUrl(resolveMediaUrl(node.attrs.src)) : '';
      const title = typeof node.attrs?.title === 'string' ? node.attrs.title : '';
      if (!src) return null;
      if (node.attrs?.kind === 'image')
        return <img src={src} alt={title} loading="lazy" referrerPolicy="no-referrer" />;
      if (node.attrs?.kind === 'file')
        return (
          <a href={src} download>
            {title || 'Скачать файл'}
          </a>
        );
      if (node.attrs?.kind === 'video')
        return <video src={src} aria-label={title || 'Видео'} controls preload="none" />;
      if (node.attrs?.kind === 'audio')
        return <audio src={src} aria-label={title || 'Аудио'} controls preload="none" />;
      return null;
    }
    default:
      return null;
  }
}

export function RecordContent({
  section,
  index,
  edit,
  change,
  autoFocus = false,
  readOnly = false,
}: {
  section: RecordSection;
  index: number;
  edit?: () => void;
  change?: (document: MemoDocument) => void;
  autoFocus?: boolean;
  readOnly?: boolean;
}) {
  if (change) {
    let focus = autoFocus;
    return (
      <div className="record-content record-document-fields">
        {contentNodes(section.document.content, (content) => change({ type: 'doc', content }), {
          readOnly,
          claimFocus: () => {
            const available = focus;
            focus = false;
            return available;
          },
        })}
      </div>
    );
  }
  const text = sectionText(section);
  return (
    <section
      className={edit ? 'record-content editable-section' : 'record-content'}
      tabIndex={edit ? 0 : undefined}
      aria-label={`${section.title || `Текстовый блок ${index + 1}`}${edit ? '. Enter для редактирования' : ''}`}
      onClick={(event) => {
        if (!(event.target instanceof Element) || event.target.closest('a, button, audio, video'))
          return;
        const selection = window.getSelection();
        if (selection?.isCollapsed !== false || !event.currentTarget.contains(selection.anchorNode))
          edit?.();
      }}
      onKeyDown={(event) => {
        if (
          !edit ||
          event.target !== event.currentTarget ||
          (event.key !== 'Enter' && event.key !== ' ')
        )
          return;
        event.preventDefault();
        edit();
      }}
    >
      {section.title && <h2>{section.title}</h2>}
      {text === null
        ? contentNodes(section.document.content)
        : text && <p className="record-plain-text">{text}</p>}
      {!hasSectionContent(section) && <p className="help-text">Пустой блок</p>}
    </section>
  );
}
