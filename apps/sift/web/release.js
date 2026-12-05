/* Действия с ведомостями и историей релизов. */
const changeNames = {
  added: 'Добавлен',
  removed: 'Убран',
  version: 'Версия',
  license: 'Лицензия',
  location: 'Расположение',
};
const eventNames = {
  'bdu-linked': 'Появилась связь с БДУ',
  'bdu-unlinked': 'Изменилась привязка БДУ',
  added: 'Новая уязвимость',
  severity: 'Изменилась критичность',
  absent: 'Исчезла из выдачи',
  withdrawn: 'Отозвана источником',
};
const verdictNames = {
  investigating: 'Исследуем',
  affected: 'Подтверждено',
  unaffected: 'Не затронут',
};

function labelField(title, input) {
  const label = el('label', title);
  label.append(input);
  return label;
}
function optionList(options) {
  const input = el('select');
  for (const [value, title] of options) input.add(new Option(title, value));
  return input;
}
function actionButton(title, action) {
  const button = el('button', title, 'secondary');
  button.type = 'button';
  button.onclick = action;
  return button;
}

function pathsControl(id, index) {
  const box = el('div');
  const button = actionButton('Почему пакет в сборке?', async () => {
    button.disabled = true;
    try {
      const data = await api('reports/' + id + '/paths?component=' + index);
      const list = el('ul', null, 'detail-list');
      for (const path of data.paths) {
        const state = {
          complete: 'Прямая зависимость',
          partial: 'Путь известен частично',
          cycle: 'Цикл',
        }[path.state];
        list.append(el('li', path.nodes.join(' → ') + ' · ' + state));
      }
      box.replaceChildren(el('h3', 'Цепочки зависимостей'), list);
      if (data.limited) box.append(el('p', 'Показана ограниченная выборка путей.'));
    } catch (err) {
      button.disabled = false;
      button.textContent = err.message + ' · Повторить';
    }
  });
  box.append(button);
  return box;
}

function releaseControl(id) {
  const box = el('div', null, 'release-tools');
  const result = el('div');
  const button = actionButton('Общая ведомость релиза', async () => {
    button.disabled = true;
    try {
      const r = await api('reports/' + id + '/release');
      result.replaceChildren(
        el('h3', r.product + ' ' + r.release + ' · ' + r.components.length + ' компонентов'),
      );
      for (const s of r.sources)
        result.append(listRow(s.repo, s.revision || 'Ревизия не указана', '#report/' + s.id));
      const rows = el('ul', null, 'detail-list');
      for (const c of r.components) {
        const sources = [...new Set(c.evidence.map((e) => e.repository + ' · ' + e.path))];
        rows.append(el('li', c.name + ' ' + c.version + ' · ' + sources.join(' / ')));
      }
      result.append(
        link('Скачать общую SBOM ↓', './api/reports/' + id + '/release/sbom', 'text-link'),
        rows,
      );
    } catch (err) {
      result.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });
  box.append(button, result);
  return box;
}

function triageForm(id, component, advisory) {
  const form = el('details', null, 'decision-form');
  const records = advisory.decisions || [];
  form.append(
    el(
      'summary',
      records.length
        ? (advisory.reviewDue ? 'Пора пересмотреть · ' : 'Решение · ') +
            verdictNames[records[0].state]
        : 'Разобрать уязвимость',
    ),
  );
  const history = el('ol');
  for (const r of records)
    history.append(
      el(
        'li',
        date(r.recorded) +
          ' · ' +
          verdictNames[r.state] +
          ' · ' +
          r.reason +
          (r.due ? ' · пересмотр ' + r.due : ''),
      ),
    );
  const state = optionList(Object.entries(verdictNames));
  if (records.length) state.value = records[0].state;
  const reason = el('textarea');
  reason.maxLength = 2000;
  reason.required = true;
  const due = el('input');
  due.type = 'date';
  const message = el('p');
  message.setAttribute('role', 'status');
  const editor = el('form');
  editor.append(
    labelField('Решение', state),
    labelField('Обоснование', reason),
    labelField('Дата пересмотра', due),
    el('button', 'Сохранить', 'secondary'),
    message,
  );
  editor.onsubmit = async (e) => {
    e.preventDefault();
    const button = editor.querySelector('button');
    button.disabled = true;
    try {
      await api('reports/' + id + '/decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ecosystem: component.ecosystem,
          name: component.name,
          version: component.version,
          issue: advisory.id,
          state: state.value,
          reason: reason.value,
          due: due.value,
        }),
      });
      const fresh = await api('reports/' + id);
      if (report?.id !== id) return;
      report = fresh;
      const c = fresh.components.find(
        (c) =>
          c.ecosystem === component.ecosystem &&
          c.name === component.name &&
          c.version === component.version,
      );
      const a = c?.advisories.find((a) => a.id === advisory.id);
      if (a) {
        if ($('detail').open) contents();
        const replacement = triageForm(id, c, a);
        replacement.open = true;
        form.replaceWith(replacement);
      }
    } catch (err) {
      message.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
  form.append(history, editor);
  return form;
}

function snippetGroups(items) {
  const groups = new Map();
  for (const hit of items) {
    const key = hit.region || JSON.stringify([hit.path, hit.first, hit.last]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(hit);
  }
  return [...groups.values()].map((hits) => {
    if (hits.length === 1) return snippetCard(hits[0]);
    const section = el('section', null, 'advisory');
    const input = optionList(
      hits.map((h) => [
        h.id,
        h.reference.name + ' ' + h.reference.version + ' · ' + decisions[h.decision],
      ]),
    );
    input.value = (hits.find((h) => h.decision === 'accepted') || hits[0]).id;
    const panel = el('div');
    input.onchange = () =>
      panel.replaceChildren(snippetCard(hits.find((h) => h.id === input.value)));
    input.onchange();
    section.append(
      el('h3', hits[0].path + ' · строки ' + hits[0].first + '–' + hits[0].last),
      labelField('Возможные источники · ' + hits.length, input),
      panel,
    );
    return section;
  });
}
async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('');
}
function snippetLines(hit) {
  const box = el('details');
  box.append(el('summary', 'Сравнить строки'));
  const file = el('input');
  file.type = 'file';
  const local = el('pre'),
    reference = el('pre');
  const lines = (text, first, last) =>
    text
      .split(/\r\n|\r|\n/)
      .slice(first - 1, last)
      .map((s, i) => first + i + '  ' + s)
      .join('\n');
  if (hit.digest) {
    file.onchange = async () => {
      const selected = file.files[0];
      if (!selected) return;
      try {
        if (selected.size > 4 * 1024 * 1024) throw new Error('Файл превышает 4 МиБ.');
        const text = await selected.text();
        if ((await sha256(new TextEncoder().encode(text))) !== hit.digest)
          throw new Error('Файл изменился. Повторите сканирование.');
        local.textContent = lines(text, hit.first, hit.last);
      } catch (e) {
        local.textContent = e.message;
      }
    };
    box.append(labelField('Открыть локальный файл для сверки', file));
  } else local.textContent = 'Для сверки локальных строк повторите сканирование.';
  const pub = hit.reference;
  const button = actionButton('Показать строки эталона', async () => {
    button.disabled = true;
    try {
      const path = [...pub.repo.split('/'), pub.commit, ...pub.path.split('/')]
        .map(encodeURIComponent)
        .join('/');
      const res = await fetch('https://raw.githubusercontent.com/' + path, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!res.ok) throw new Error('Эталон временно недоступен.');
      const bytes = await res.arrayBuffer();
      if ((await sha256(bytes)) !== pub.sha256)
        throw new Error('Контрольная сумма эталона изменилась.');
      reference.textContent = lines(new TextDecoder().decode(bytes), hit.refFirst, hit.refLast);
    } catch (e) {
      reference.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  });
  const columns = el('div', null, 'source-columns');
  for (const [title, pre] of [
    ['Проверяемый файл', local],
    ['Эталон', reference],
  ]) {
    const col = el('div');
    col.append(el('strong', title), pre);
    columns.append(col);
  }
  box.append(button, columns);
  return box;
}

async function releaseWorkspace(page, token) {
  const out = $('workspace-list');
  out.replaceChildren();
  if (!accountEmail) {
    out.append(empty('Войдите в аккаунт', 'Здесь доступны сведения по вашим релизам.'));
    return;
  }
  if (page === 'compare') {
    const reports = await api('reports');
    if (token !== epoch) return;
    if (reports.length < 2) {
      out.append(empty('Нужны два отчёта', 'Сохраните ещё одно сканирование для сравнения.'));
      return;
    }
    const options = reports.map((r) => [
      r.id,
      r.product + ' · ' + r.release + ' · ' + date(r.createdAt) + ' · ' + r.id.slice(0, 8),
    ]);
    const base = optionList(options),
      target = optionList(options);
    base.selectedIndex = 1;
    const result = el('div');
    const form = el('form', null, 'release-tools');
    form.append(
      labelField('Базовый отчёт', base),
      labelField('Сравнить с', target),
      el('button', 'Сравнить', 'solid'),
    );
    form.onsubmit = async (e) => {
      e.preventDefault();
      const button = form.querySelector('button');
      button.disabled = true;
      const oldId = base.value,
        newId = target.value;
      try {
        const data = await api(
          'reports/compare?' + new URLSearchParams({ base: oldId, target: newId }),
        );
        if (token !== epoch) return;
        result.replaceChildren();
        if (!data.changes.length)
          result.append(
            empty('Состав одинаков', 'Версии, лицензии и места использования совпадают.'),
          );
        for (const diff of data.changes) {
          const row = el('article', null, 'advisory');
          row.append(el('h3', changeNames[diff.change] + ' · ' + (diff.after || diff.before).name));
          for (const [side, id, title] of [
            [diff.before, oldId, 'Было'],
            [diff.after, newId, 'Стало'],
          ]) {
            if (side)
              row.append(
                listRow(
                  title + ' · ' + side.version,
                  [side.licenses.join(' / '), ...side.paths].filter(Boolean).join(' · '),
                  '#report/' + id,
                  diff.ecosystem,
                ),
              );
          }
          result.append(row);
        }
      } catch (err) {
        result.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    };
    out.append(form, result);
    return;
  }
  const result = el('div'),
    form = el('form', null, 'release-tools'),
    input = el('input');
  input.type = 'search';
  input.required = true;
  input.placeholder = 'Название пакета, CVE или БДУ';
  input.maxLength = 500;
  if (page === 'search') {
    form.append(labelField('Поиск по всей истории', input), el('button', 'Найти', 'solid'));
    out.append(form);
  }
  const more = actionButton('Показать ещё', () => run(false));
  more.hidden = true;
  let offset = 0,
    query = '',
    generation = 0;
  async function run(reset) {
    if (reset) {
      offset = 0;
      query = input.value.trim();
      result.replaceChildren();
    }
    const gen = ++generation;
    more.disabled = true;
    try {
      const params = new URLSearchParams({ q: query, offset: String(offset) });
      const data = await api('reports/' + page + '?' + params);
      if (gen !== generation || token !== epoch) return;
      for (const r of data.items) {
        if (page === 'events') {
          result.append(
            listRow(
              eventNames[r.change] + ' · ' + r.issue,
              [r.product, r.release, r.name + '@' + r.version, r.before, r.after, date(r.observed)]
                .filter(Boolean)
                .join(' · '),
              '#report/' + r.report + '/risks',
            ),
          );
        } else {
          const detail = [
            r.product + ' ' + r.release,
            r.repo,
            r.revision,
            ...r.paths,
            r.exact
              ? r.checkedAt
                ? 'OSV · ' + date(r.checkedAt)
                : 'Ожидает проверки OSV'
              : 'Версия требует уточнения',
          ];
          result.append(
            listRow(
              r.name + ' ' + r.version,
              detail.filter(Boolean).join(' · '),
              '#report/' + r.report,
              r.eco,
            ),
          );
        }
      }
      offset += data.items.length;
      more.hidden = !data.more;
      if (!offset)
        result.append(
          page === 'search'
            ? empty('Совпадений нет', 'Проверьте идентификатор или название пакета.')
            : empty(
                'Изменений пока нет',
                'Здесь появятся изменения после повторной проверки координат.',
              ),
        );
    } catch (err) {
      if (gen === generation) {
        more.hidden = true;
        result.append(el('p', err.message));
      }
    } finally {
      if (gen === generation) more.disabled = false;
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    run(true);
  };
  out.append(result, more);
  if (page === 'events') {
    await run(true);
    const due = el('section'),
      rows = el('div');
    let cursor = 0;
    const next = actionButton('Ещё решения', () => loadDue());
    async function loadDue() {
      next.disabled = true;
      try {
        const data = await api('reports/due?offset=' + cursor);
        if (token !== epoch) return;
        if (data.items.length && !due.isConnected) {
          due.append(el('h2', 'Пора пересмотреть'), rows, next);
          out.prepend(due);
        }
        for (const r of data.items)
          rows.append(
            listRow(
              r.issue + ' · ' + r.name,
              r.product + ' ' + r.release + ' · ' + r.due,
              '#report/' + r.report + '/risks',
            ),
          );
        cursor += data.items.length;
        next.hidden = !data.more;
      } catch (err) {
        if (token === epoch) result.append(el('p', err.message));
      } finally {
        next.disabled = false;
      }
    }
    await loadDue();
  }
}
