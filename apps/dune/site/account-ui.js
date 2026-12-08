import { slots } from './progress.js';
import { restore } from './game.js';
import { houses } from './data.js';
const labels = { campaign: 'Кампания', skirmish: 'Одиночная игра' };
function describe(raw) {
  const s = restore(raw);
  return s
    ? houses[s.house].name +
        ' · ' +
        (s.mode === 'campaign' ? 'операция ' + s.level : 'схватка') +
        ' · ' +
        Math.floor(s.clock / 60) +
        ' мин · ' +
        Math.floor(s.credits) +
        ' кр.'
    : 'Сохранённая партия';
}
export function connectAccount(progress, { modal, close, leave, persist, refresh }) {
  const sign = document.getElementById('account'),
    notice = document.getElementById('syncNotice'),
    dialog = document.getElementById('dialog');
  const body = document.getElementById('dialogBody');
  const lock = (value) => {
    dialog.dataset.locked = value ? 'true' : '';
    for (const btn of body.querySelectorAll('button,input')) btn.disabled = value;
  };
  function update() {
    sign.textContent = progress.account ? progress.account.login : 'Войти';
    const conflict = slots.some((k) => progress.conflicts[k]);
    notice.hidden = !progress.account || (!progress.error && !conflict);
    notice.textContent = conflict
      ? 'Сравнить версии сохранения'
      : progress.error
        ? 'Сохранено на устройстве · проверить связь'
        : '';
    refresh();
  }
  progress.changed = update;
  function choose(slot, local, remote, isGuest) {
    return new Promise((resolve) => {
      const finish = (value) => {
        lock(true);
        resolve(value);
      };
      modal(
        'merge',
        'СОХРАНЕНИЯ',
        labels[slot] + ' · две версии',
        [
          (isGuest ? 'Гостевая партия' : 'На устройстве') + ' — ' + describe(local),
          'В аккаунте — ' + describe(remote),
          'Выберите партию для продолжения в аккаунте.',
        ],
        [
          [isGuest ? 'Перенести гостевую' : 'Оставить с устройства', () => finish(true)],
          ['Оставить из аккаунта', () => finish(false)],
        ],
      );
      dialog.dataset.locked = 'true';
    });
  }
  async function conflicts() {
    for (const k of slots) {
      while (progress.conflicts[k]) {
        const keep = await choose(k, progress.pending[k].raw, progress.cloud[k].raw, false);
        await progress.resolve(k, keep);
      }
    }
  }
  async function handleLogin(data, claimGuest) {
    close();
    leave();
    modal('account', 'АККАУНТ', 'Подключение сохранений', [], []);
    dialog.dataset.locked = 'true';
    progress.reset(data);
    await conflicts();
    await progress.settle();
    if (claimGuest)
      for (const k of slots) {
        const guest = progress.guest(k);
        if (!guest || !restore(guest)) continue;
        const saved = progress.read(k);
        if (saved && saved !== guest && !(await choose(k, guest, saved, true))) continue;
        progress.write(k, guest, true);
        await progress.flush(k);
      }
    await conflicts();
    close();
    update();
  }
  function form(register = false) {
    modal(
      'account',
      'АККАУНТ',
      register ? 'Регистрация' : 'Вход',
      ['Можно играть гостем. При входе гостевую партию можно продолжить на другом устройстве.'],
      [],
    );
    const actions = body.querySelector('.actions'),
      form = document.createElement('form');
    form.className = 'account-form';
    const field = (label, name, type, complete) => {
      const l = document.createElement('label'),
        input = document.createElement('input');
      l.textContent = label;
      Object.assign(input, { name, type, autocomplete: complete, required: true });
      l.append(input);
      form.append(l);
      return input;
    };
    const login = field('Логин', 'login', 'text', 'username'),
      password = field(
        'Пароль',
        'password',
        'password',
        register ? 'new-password' : 'current-password',
      );
    login.minLength = 3;
    login.maxLength = 32;
    login.pattern = '[A-Za-z0-9_.\\-]{3,32}';
    password.minLength = 8;
    password.maxLength = 128;
    if (register) {
      const hint = document.createElement('small');
      hint.textContent =
        'Логин — 3–32 латинских символа, цифры, точка, дефис или подчёркивание. Пароль — от 8 символов.';
      form.append(hint);
    }
    const msg = document.createElement('p');
    msg.setAttribute('role', 'status');
    form.append(msg);
    const submit = document.createElement('button');
    submit.className = 'gold';
    submit.textContent = register ? 'Создать аккаунт' : 'Войти';
    form.append(submit);
    const alt = document.createElement('button');
    alt.className = 'outline';
    alt.type = 'button';
    alt.textContent = register ? 'У меня есть аккаунт' : 'Зарегистрироваться';
    alt.onclick = () => openForm(!register);
    actions.append(alt);
    const back = document.createElement('button');
    back.className = 'outline';
    back.textContent = 'Назад';
    back.onclick = close;
    actions.append(back);

    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const credentials = { login: login.value, password: password.value };
      lock(true);
      msg.textContent = 'Подключение…';
      try {
        await progress.settle();
        const data = await progress.request(register ? 'register' : 'login', credentials);
        password.value = '';
        lock(false);
        await handleLogin(data, true);
      } catch (e) {
        lock(false);
        msg.textContent = e.message;
        update();
      }
    };
    body.insertBefore(form, actions);
    login.focus();
  }
  const openForm = form;
  function profile() {
    const info = slots.map(
      (k) => labels[k] + ' — ' + (progress.read(k) ? describe(progress.read(k)) : 'нет сохранения'),
    );
    const actions = [['Продолжить', close]];
    if (progress.error || slots.some((k) => progress.conflicts[k])) {
      info.unshift(progress.error || 'Партия изменилась на другом устройстве.');
      actions.push(
        [
          'Синхронизировать',
          async () => {
            await progress.settle();
            if (slots.some((k) => progress.conflicts[k])) {
              leave();
              await conflicts();
            }
            profile();
          },
        ],
        ['Войти снова', () => openForm(false)],
      );
    }
    actions.push([
      'Выйти из аккаунта',
      async () => {
        lock(true);
        try {
          await progress.settle();
          await progress.request('logout', { owner: progress.account.id });
        } catch (e) {
          if (e.status !== 401) {
            lock(false);
            body.querySelector('p').textContent = e.message;
            return;
          }
        }
        lock(false);
        close();
        leave();
        progress.reset();
        update();
      },
    ]);
    modal('account', 'АККАУНТ', progress.account.login, info, actions);
  }
  sign.onclick = () => {
    persist();
    if (progress.account) profile();
    else openForm(false);
  };
  notice.onclick = sign.onclick;
  return async () => {
    try {
      progress.reset(await progress.request('session'));
      await progress.settle();
    } catch {
      /* Гостевая партия доступна и при недоступном сервере. */
    }
    update();
    sign.disabled = false;
  };
}
