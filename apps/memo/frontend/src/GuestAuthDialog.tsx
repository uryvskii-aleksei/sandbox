import { useRef } from 'react';
import type { FormEvent } from 'react';
import { Button, IconButton, Modal } from './ui';

export function GuestAuthDialog({
  mode,
  changeMode,
  busy,
  transferring,
  error,
  info,
  dismiss,
  authenticate,
  retry,
}: {
  mode: 'login' | 'register';
  changeMode: () => void;
  busy: boolean;
  transferring: boolean;
  error: string;
  info: string;
  dismiss: () => void;
  authenticate: (event: FormEvent<HTMLFormElement>) => void;
  retry: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const login = mode === 'login';
  const alert = error && (
    <p className="alert" role="alert">
      {error}
    </p>
  );
  return (
    <Modal
      className={transferring ? 'guest-auth guest-auth-transferring' : 'guest-auth'}
      aria-labelledby="guest-auth-title"
      locked={busy || transferring}
      initialFocus={close}
      dismiss={dismiss}
    >
      {transferring ? (
        <>
          <h2 id="guest-auth-title">Сохранение полотна</h2>
          {alert}
          <Button variant="primary" disabled={busy} onClick={retry}>
            {busy ? 'Сохраняем…' : 'Повторить перенос'}
          </Button>
        </>
      ) : (
        <div className="guest-auth-layout">
          <IconButton
            ref={close}
            className="guest-auth-close"
            icon="close"
            label="Закрыть"
            disabled={busy}
            onClick={dismiss}
          />
          <section className="auth-intro">
            <span className="brand-mark">memo</span>
            <h2>
              Дайте мыслям
              <br />
              своё пространство.
            </h2>
            <p>
              Собирайте заметки, стройте семейное дерево, связывайте темы и находите новые идеи.
            </p>
            <div className="auth-illustration" aria-hidden="true">
              <svg className="auth-connections connections" viewBox="0 0 336 142">
                <path d="M168 58v19q0 5-5 5H61q-5 0-5 5v12" />
                <path d="M168 58v19q0 5 5 5h102q5 0 5 5v12" />
              </svg>
              <div className="mind-card auth-diagram-card">Первая идея</div>
              <div className="mind-card auth-diagram-card">Новая связь</div>
              <div className="mind-card auth-diagram-card">Большая картина</div>
            </div>
          </section>
          <section className="auth-form">
            <p className="eyebrow">ВАШЕ ПРОСТРАНСТВО</p>
            <h2 id="guest-auth-title">{login ? 'С возвращением' : 'Начнём с аккаунта'}</h2>
            <p>
              {login
                ? 'Войдите, чтобы продолжить работу с записями.'
                : 'Сохраняйте свои проекты и принимайте приглашения.'}
            </p>
            {alert}
            {info && <p role="status">{info}</p>}
            <form onSubmit={authenticate}>
              <label>
                {import.meta.env.DEV && login ? 'Email или логин' : 'Email'}
                <input
                  name="email"
                  type={import.meta.env.DEV && login ? 'text' : 'email'}
                  autoComplete={login ? 'username' : 'email'}
                  required
                  maxLength={254}
                />
              </label>
              <label>
                Пароль
                <input
                  name="password"
                  type="password"
                  required
                  minLength={8}
                  maxLength={72}
                  autoComplete={login ? 'current-password' : 'new-password'}
                />
              </label>
              <Button
                type="submit"
                variant="primary"
                className={login ? 'login-button' : undefined}
                icon={login ? 'login' : undefined}
                disabled={busy}
              >
                {busy ? 'Подождите…' : login ? 'Войти' : 'Создать аккаунт'}
              </Button>
              {login && (
                <Button
                  type="submit"
                  variant="text"
                  value="email-link"
                  formNoValidate
                  disabled={busy}
                >
                  Войти по ссылке из письма
                </Button>
              )}
            </form>
            <Button variant="text" disabled={busy} onClick={changeMode}>
              {login ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
            </Button>
          </section>
        </div>
      )}
    </Modal>
  );
}
