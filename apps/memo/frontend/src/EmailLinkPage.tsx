import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api';
import { routeUrl } from './routes';
import { Button } from './ui';

export function EmailLinkPage() {
  const base = import.meta.env.BASE_URL;
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token'));
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [setup, setSetup] = useState<{ email: string; destination: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef<ReturnType<typeof api.redeemEmailLink> | null>(null);

  useEffect(() => {
    if (!token) return;
    let live = true;
    let started = false;
    const open = () => {
      if (started || document.visibilityState !== 'visible') return;
      started = true;
      pending.current ??= api.session().then(() => api.redeemEmailLink(token));
      void pending.current.then(
        ({ project, user, needsPassword }) => {
          if (!live) return;
          const destination = project ? routeUrl(base, { view: 'project', project }) : base;
          if (needsPassword && user) setSetup({ email: user.email, destination });
          else location.replace(destination);
        },
        (reason: unknown) => {
          if (live)
            setError(reason instanceof Error ? reason.message : 'Не удалось открыть ссылку.');
        },
      );
    };
    document.addEventListener('visibilitychange', open);
    open();
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', open);
    };
  }, [attempt, base, token]);

  const savePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!setup || saving) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    if (password !== data.get('confirmation')) {
      setError('Пароли не совпадают.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await api.setInitialPassword(password);
      location.replace(setup.destination);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить пароль.');
      setSaving(false);
    }
  };

  return (
    <main className="email-link-page">
      <section className="auth-form">
        <span className="brand-mark">memo</span>
        <h1>{setup ? 'Установите пароль' : 'Вход в Memo'}</h1>
        {setup ? (
          <>
            <p>В следующий раз вы сможете войти в Memo с этим email и паролем.</p>
            {error && (
              <p role="alert" className="alert">
                {error}
              </p>
            )}
            <form onSubmit={savePassword}>
              <label>
                Email
                <input
                  type="email"
                  name="email"
                  autoComplete="username"
                  value={setup.email}
                  readOnly
                />
              </label>
              <label>
                Пароль
                <input
                  autoFocus
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={72}
                />
              </label>
              <label>
                Повторите пароль
                <input
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={72}
                />
              </label>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? 'Сохраняем…' : 'Сохранить пароль'}
              </Button>
            </form>
            <Button
              variant="text"
              disabled={saving}
              onClick={() => location.replace(setup.destination)}
            >
              Установить позже
            </Button>
          </>
        ) : token && !error ? (
          <p role="status">Открываем Memo…</p>
        ) : (
          <>
            <p role="alert" className="alert">
              {error || 'В письме должна быть полная ссылка.'}
            </p>
            <div className="project-create-actions">
              {token && (
                <Button
                  variant="primary"
                  onClick={() => {
                    pending.current = null;
                    setError('');
                    setAttempt((previous) => previous + 1);
                  }}
                >
                  Повторить
                </Button>
              )}
              <a href={base}>На главную Memo</a>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
