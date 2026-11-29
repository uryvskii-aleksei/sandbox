import { useRef, useState } from 'react';
import { api, resolveMediaUrl } from './api';
import { blockDocument, documentUrl, recordBlockOptions } from './document';
import type { structuredBlock } from './document';
import type { MemoDocument } from './types';

export function RecordBlockInput({
  block,
  guest,
  disabled,
  autoFocus,
  change,
  pending,
  error,
}: {
  block: NonNullable<ReturnType<typeof structuredBlock>>;
  guest: boolean;
  disabled: boolean;
  autoFocus: boolean;
  change: (document: MemoDocument) => void;
  pending: (value: boolean) => void;
  error: (message: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const uploadInput = useRef<HTMLInputElement>(null);
  const { kind, title, value } = block;
  const label = recordBlockOptions.find((option) => option.kind === kind)?.label ?? '';
  const upload = async (file: File | undefined) => {
    if (!file || (kind !== 'image' && kind !== 'file')) return;
    if (file.size > 5 * 1024 * 1024) {
      error('Выберите файл до 5 МБ.');
      if (uploadInput.current) uploadInput.current.value = '';
      return;
    }
    setUploading(true);
    pending(true);
    try {
      const result = await api.upload(file, kind);
      change(blockDocument(kind, result.url, file.name.slice(0, 128)));
    } catch (reason) {
      error(reason instanceof Error ? reason.message : 'Не удалось загрузить файл.');
    } finally {
      if (uploadInput.current) uploadInput.current.value = '';
      pending(false);
      setUploading(false);
    }
  };
  const href = documentUrl(resolveMediaUrl(value));
  if (kind === 'popover') {
    return (
      <label>
        Текст поповера
        <textarea
          rows={3}
          autoFocus={autoFocus}
          readOnly={disabled}
          maxLength={10000}
          value={value}
          onChange={(event) => change(blockDocument(kind, event.target.value))}
        />
      </label>
    );
  }
  return (
    <div className="record-typed-input">
      {kind !== 'file' && (
        <label>
          {kind === 'image' ? 'Адрес изображения' : label}
          <input
            type={kind === 'date' ? 'date' : 'text'}
            inputMode={kind === 'date' ? undefined : 'url'}
            autoFocus={autoFocus}
            readOnly={disabled}
            placeholder={kind === 'date' ? undefined : 'https://…'}
            maxLength={4096}
            value={value}
            onChange={(event) => change(blockDocument(kind, event.target.value, title))}
          />
        </label>
      )}
      {href && kind === 'image' && (
        <img className="media-preview" src={href} alt={title} referrerPolicy="no-referrer" />
      )}
      {href && kind === 'file' && (
        <a href={href} download>
          {title || 'Скачать файл'}
        </a>
      )}
      {(kind === 'image' || kind === 'file') &&
        (guest ? (
          <p className="help-text">Войдите, чтобы загружать файлы.</p>
        ) : (
          <label className="upload-label">
            {uploading ? 'Загрузка…' : 'Выбрать файл до 5 МБ'}
            <input
              ref={uploadInput}
              type="file"
              autoFocus={kind === 'file' && autoFocus}
              disabled={disabled || uploading}
              accept={kind === 'image' ? 'image/jpeg,image/png,image/gif,image/webp' : undefined}
              onChange={(event) => void upload(event.target.files?.[0])}
            />
          </label>
        ))}
    </div>
  );
}
