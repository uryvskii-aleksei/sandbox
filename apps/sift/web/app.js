const $ = (id) => document.getElementById(id);
const el = (tag, value, cls) => {
  const node = document.createElement(tag);
  if (value != null) node.textContent = value;
  if (cls) node.className = cls;
  return node;
};
function link(label, url, cls) {
  const a = el('a', label, cls);
  a.href = url;
  return a;
}
const date = (s) =>
  s
    ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' }).format(
        new Date(s),
      )
    : '';
const roles = {
  snippet: 'Подтверждённый фрагмент',
  sbom: 'Импорт из CycloneDX',
  direct: 'Прямая',
  transitive: 'Транзитивная',
  locked: 'Из lock-файла',
  declared: 'Из манифеста',
};
const stale = (c) => c.checkedAt && Date.now() - Date.parse(c.checkedAt) > 86400000;
const policies = {
  clear: 'Нет совпадений',
  blocked: 'Запрещена политикой',
  review: 'Требует проверки',
};
let reports = [],
  report = null,
  tab = 'components',
  selection = new Map(),
  epoch = 0,
  busy = false;
async function api(path, options) {
  const r = await fetch('./api/' + path, options);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    const error = new Error(body.error || `Ошибка сервера (${r.status})`);
    error.status = r.status;
    throw error;
  }
  return r.json();
}
function empty(title, subtitle) {
  const d = el('div', null, 'empty');
  d.append(el('strong', title), el('span', subtitle));
  return d;
}
function history() {
  const full = location.hash === '#history',
    query = full ? $('history-query').value.toLowerCase() : '';
  const entries = reports.filter((r) =>
    (r.product + ' ' + r.release).toLowerCase().includes(query),
  );
  const rows = (full ? entries : entries.slice(0, 5)).map((r) => {
    const a = link('', '#report/' + r.id, 'report-row');
    const main = el('span', null, 'row-main');
    main.append(
      el('strong', r.product),
      el('span', r.release + ' · ' + (r.ecosystems.join(' / ') || 'Нет компонентов'), 'minor'),
    );
    a.append(
      main,
      el('span', r.count + ' комп.', 'code'),
      el('span', date(r.createdAt), 'minor date'),
      el('span', '↗'),
    );
    return a;
  });
  $('reports').replaceChildren(
    ...(rows.length
      ? rows
      : [
          empty(
            query ? 'Совпадений нет' : 'Здесь появятся ваши сканирования',
            query
              ? 'Измените поисковый запрос.'
              : 'Выберите папку продукта, чтобы сохранить первый отчёт.',
          ),
        ]),
  );
}
function stateLabel(c) {
  if (c.status === 'snippet') return 'Версия по коду неизвестна';
  if (!c.exact) return 'Версия не разрешена';
  if (c.advisories.length) return `Уязвимости · ${c.advisories.length}`;
  if (c.checkedAt) return stale(c) ? 'Проверка устарела' : 'Совпадений нет';
  if (c.status === 'error') return 'Ошибка источника';
  return report.online ? 'Ожидает проверки' : 'Без проверки OSV';
}
function detail(i) {
  const c = report.components[i];
  const h = el('h2', c.name);
  h.id = 'detail-title';
  const box = $('detail-body');
  box.replaceChildren(
    h,
    el(
      'p',
      `${c.ecosystem} · ${c.version} · ${c.exact ? 'точная версия' : 'заявленная версия'}`,
      'mono-line',
    ),
    el('h3', 'Лицензия', 'detail-label'),
    el('p', c.licenses.join(' / ') || 'Не установлена'),
    el('p', policies[c.policy] || 'Требует проверки', 'pill'),
  );
  if (c.policyEvidence?.matched.length)
    box.append(el('p', 'Совпавшие условия: ' + c.policyEvidence.matched.join(', ')));
  if (c.licenseSource) {
    const u = new URL(c.licenseSource);
    if (['https:', 'http:'].includes(u.protocol))
      box.append(link('Метаданные реестра ↗', u.href, 'text-link'));
  }
  box.append(el('h3', 'Где найден компонент', 'detail-label'));
  const list = el('ul', null, 'detail-list');
  for (const e of c.evidence) {
    const li = el('li');
    li.append(
      el('code', e.path),
      el(
        'div',
        [roles[e.role], e.requested, e.parent && 'через ' + e.parent, e.registry]
          .filter(Boolean)
          .join(' · '),
        'minor',
      ),
    );
    list.append(li);
  }
  box.append(
    list,
    el('h3', 'Проверка уязвимостей', 'detail-label'),
    el('p', stateLabel(c) + (c.checkedAt ? ' · OSV, ' + date(c.checkedAt) : '')),
  );
  if (report.id !== 'example') box.append(pathsControl(report.id, i));
  for (const a of c.advisories) box.append(vulnerability(a, c));
  $('detail').showModal();
}
function vulnerability(a, c) {
  const d = el('article', null, 'advisory');
  const h = el('h3');
  h.append(link(a.id, 'https://osv.dev/vulnerability/' + encodeURIComponent(a.id)));
  d.append(h, el('p', `${c.name} ${c.version}${a.severity ? ' · ' + a.severity : ''}`, 'code'));
  if (a.summary) d.append(el('p', a.summary));
  for (const fix of a.fixes || [])
    d.append(
      el(
        'p',
        'Исправлено в ' +
          fix.version +
          ' · ' +
          (fix.branch === 'same-major'
            ? 'текущая основная ветка'
            : 'переход на новую основную версию') +
          ' · опубликовано в npm',
        'pill',
      ),
    );
  if (report.id !== 'example') d.append(triageForm(report.id, c, a));
  if (a.aliases.length) d.append(el('p', a.aliases.join(' · '), 'minor'));
  for (const [id, title] of Object.entries(a.bdu || {}))
    d.append(
      link(
        title ? id + ' · ' + title : id,
        'https://bdu.fstec.ru/vul/' + encodeURIComponent(id.replace('BDU:', '')),
      ),
    );
  return d;
}
function contents() {
  if (!report) return;
  const q = $('query').value.toLowerCase(),
    eco = $('eco').value;
  const filtered = report.components.filter(
    (c) =>
      (!eco || c.ecosystem === eco) &&
      [
        c.name,
        c.version,
        ...c.licenses,
        ...c.evidence.map((e) => e.path),
        ...c.advisories.flatMap((a) => [a.id, ...a.aliases]),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
  );
  for (const id of ['components', 'risks', 'policy', 'snippets'])
    $('show-' + id).setAttribute('aria-pressed', String(id === tab));
  const out = $('report-body');
  out.replaceChildren();
  $('filters').hidden = tab === 'snippets';
  if (tab === 'snippets') {
    const items = report.snippets || [];
    out.append(el('p', 'Проверено файлов C/C++: ' + (report.cppFiles || 0), 'space-sub'));
    out.append(
      ...(items.length
        ? snippetGroups(items)
        : [
            empty(
              'Совпадений в отчёте нет',
              'Проверьте охват эталонных файлов в разделе «Источники».',
            ),
          ]),
    );
    return;
  }
  if (tab === 'risks') {
    const checked = filtered.filter((c) => c.checkedAt).length;
    out.append(
      el('p', `OSV проверил ${checked} из ${filtered.length} компонентов выборки.`, 'metric-note'),
    );
    const records = filtered.flatMap((c) => c.advisories.map((a) => vulnerability(a, c)));
    out.append(
      ...(records.length
        ? records
        : [
            empty(
              'Известных совпадений в отчёте нет',
              checked < filtered.length
                ? 'Есть компоненты без проверки или точной версии.'
                : 'Сведения относятся к датам проверки компонентов.',
            ),
          ]),
    );
    return;
  }
  if (tab === 'policy')
    out.append(
      el(
        'p',
        (report.rules ? 'Редакция ' + report.rules.revision + ' · ' : '') +
          'Запрещены по правилам сканирования: ' +
          (report.denied?.join(', ') || 'список пуст') +
          '.',
        'metric-note',
      ),
    );
  if (!filtered.length) {
    out.append(empty('Компоненты не найдены', 'Проверьте выбранные файлы и фильтры.'));
    return;
  }
  for (const c of filtered) {
    const row = el('button', null, 'component');
    row.type = 'button';
    const text = el('span', null, 'row-main');
    text.append(el('strong', c.name), el('span', c.version, 'code'));
    row.append(
      text,
      el('span', c.ecosystem, 'code'),
      el('span', c.licenses.join(' / ') || 'Лицензия неизвестна', 'minor'),
      el(
        'span',
        tab === 'policy' ? policies[c.policy] : stateLabel(c),
        (tab === 'policy' ? c.policy === 'blocked' : c.advisories.length) ? 'pill warn' : 'pill',
      ),
      el('span', '↗'),
    );
    row.onclick = () => detail(report.components.indexOf(c));
    out.append(row);
  }
}
function showReport() {
  const d = $('report-heading'),
    row = el('div', null, 'heading-row'),
    head = el('div');
  head.append(
    el(
      'p',
      report.id === 'example' ? 'Пример отчёта · автономный режим' : 'Отчёт сканирования',
      'overline',
    ),
    el('h1', report.product),
    el(
      'p',
      `${report.release} · Компонентов: ${report.components.length} · Манифестов: ${report.manifests}`,
    ),
  );
  if (report.repository || report.revision)
    head.append(
      el('p', [report.repository, report.revision].filter(Boolean).join(' · '), 'mono-line'),
    );
  row.append(head);
  if (report.id !== 'example')
    row.append(link('Скачать SBOM ↓', './api/reports/' + report.id + '/sbom', 'secondary'));
  d.replaceChildren(row);
  if (report.repository && report.id !== 'example') d.append(releaseControl(report.id));
  if (report.warnings.length) {
    const details = el('details', null, 'notice');
    details.append(el('summary', 'Замечания к сканированию · ' + report.warnings.length));
    for (const w of report.warnings) details.append(el('p', w, 'minor'));
    d.append(details);
  }
  contents();
}
async function route() {
  const token = ++epoch;
  const hash = location.hash.slice(1) || 'overview';
  const isReport = hash.startsWith('report/');
  const isWorkspace = Object.hasOwn(pageNames, hash);
  $('workspace').hidden = true;
  $('overview').hidden = hash !== 'overview';
  $('journal').hidden = isReport || isWorkspace;
  $('report').hidden = true;
  $('history-filter').hidden = hash !== 'history';
  $('all-reports').hidden = hash !== 'overview';
  $('journal-scan').hidden = hash !== 'history';
  $('journal-title').textContent =
    hash === 'history' ? 'Журнал сканирований' : 'Последние сканирования';
  for (const a of document.querySelectorAll('[data-page]')) {
    if (a.dataset.page === hash) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  $('msg').textContent = 'Загрузка…';
  try {
    if (isWorkspace) {
      await workspace(hash, token);
      return;
    }
    if (isReport) {
      const [, id, section] = hash.split('/');
      const r = await api(id === 'example' ? 'example' : 'reports/' + encodeURIComponent(id));
      if (token !== epoch) return;
      report = r;
      tab = ['snippets', 'policy', 'risks'].includes(section) ? section : 'components';
      $('query').value = '';
      const ecos = [...new Set(r.components.map((c) => c.ecosystem))].sort();
      $('eco').replaceChildren(
        new Option('Все экосистемы', ''),
        ...ecos.map((v) => new Option(v, v)),
      );
      $('eco').value = '';
      $('report').hidden = false;
      showReport();
    } else {
      const data = accountEmail ? await api('reports') : [];
      if (token !== epoch) return;
      reports = data;
      $('products-count').textContent = new Set(data.map((x) => x.product)).size;
      $('scans-count').textContent = data.length;
      $('risks-count').textContent = data.filter((x) => x.findings).length;
      history();
    }
    $('msg').textContent = '';
  } catch (e) {
    if (token === epoch) {
      $('msg').textContent = e.message;
      if (e.status === 401) {
        setAccount(null);
        openAccount('login');
      }
    }
  }
}
for (const t of ['components', 'risks', 'policy', 'snippets'])
  $('show-' + t).onclick = () => {
    tab = t;
    contents();
  };
$('query').oninput = contents;
$('eco').onchange = contents;
$('history-query').oninput = history;
for (const b of document.querySelectorAll('[data-scan]'))
  b.onclick = () => {
    if (accountEmail) $('scan-dialog').showModal();
    else openAccount('login', true);
  };
for (const b of document.querySelectorAll('.close')) b.onclick = () => b.closest('dialog').close();
$('folder-btn').onclick = () => $('folder').click();
$('files-btn').onclick = () => $('files').click();
const names = new Set([
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'packages.config',
  'packages.lock.json',
  'project.assets.json',
  'directory.packages.props',
  'directory.build.props',
  'composer.lock',
  'go.mod',
  'requirements.txt',
]);
const cppExt = /\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx|inl|ipp)$/i;
let candidates = new Map();
for (const id of ['folder', 'files'])
  $(id).onchange = (e) => {
    selection = new Map();
    candidates = new Map();
    const chosen = Array.from(e.target.files);
    if (chosen.length) $('sbom-file').value = '';
    for (const file of chosen) {
      const parts = file.webkitRelativePath
        ? file.webkitRelativePath.split('/').slice(1)
        : [file.name];
      if (
        parts
          .slice(0, -1)
          .some(
            (p) =>
              p.startsWith('.') ||
              ['node_modules', 'bin', 'build', 'out', 'dist', 'coverage'].includes(p),
          )
      )
        continue;
      if (cppExt.test(file.name)) candidates.set(parts.join('/'), file);
      if (
        !parts.slice(0, -1).includes('vendor') &&
        (names.has(file.name.toLowerCase()) || file.name.toLowerCase().endsWith('.csproj'))
      )
        selection.set(parts.join('/'), file);
    }
    const bytes = [...selection.values()].reduce((s, f) => s + f.size, 0);
    if (bytes > 32 * 1024 * 1024 || selection.size > 3000) {
      selection.clear();
      candidates.clear();
      $('selected').textContent = 'Превышен предел 32 МиБ или 3000 файлов. Выберите меньшую папку.';
    } else
      $('selected').textContent =
        `Манифестов: ${selection.size} · файлов C/C++: ${candidates.size}`;
    const form = $('scan-form');
    if (!form.elements.product.value && chosen[0]?.webkitRelativePath)
      form.elements.product.value = chosen[0].webkitRelativePath.split('/')[0];
  };
$('sbom-file').onchange = () => {
  const file = $('sbom-file').files[0];
  if (file) {
    selection.clear();
    candidates.clear();
    $('folder').value = '';
    $('files').value = '';
    $('selected').textContent = 'Ведомость CycloneDX · ' + file.name;
  } else $('selected').textContent = 'Файлы ещё не выбраны';
};
$('scan-form').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  if (busy) return;
  const useCpp = form.elements.includeCpp.checked;
  const sbom = $('sbom-file').files[0],
    rulesFile = $('rules-file').files[0];
  if (!sbom && !selection.size && !(useCpp && candidates.size)) {
    $('form-message').textContent = 'Выберите папку или файлы поддерживаемого формата.';
    return;
  }
  if (
    useCpp &&
    (candidates.size > 150 ||
      [...candidates.values()].reduce((s, f) => s + f.size, 0) > 4 * 1024 * 1024)
  ) {
    $('form-message').textContent = 'Выберите до 150 файлов C/C++ общим объёмом до 4 МиБ.';
    return;
  }
  busy = true;
  form.querySelector('[type=submit]').disabled = true;
  $('form-message').textContent = 'Сканирование…';
  try {
    if (sbom && (selection.size || (useCpp && candidates.size)))
      throw new Error('Выберите один вид входа: ведомость или исходные файлы.');
    const extras = {};
    if (sbom) {
      if (sbom.size > 32 * 1024 * 1024) throw new Error('Предел SBOM — 32 МиБ.');
      extras.sbom = JSON.parse(await sbom.text());
      extras.filename = sbom.name;
    }
    if (rulesFile) {
      if (rulesFile.size > 65536) throw new Error('Файл правил слишком велик.');
      extras.rules = JSON.parse(await rulesFile.text());
    }
    const cpp = Object.create(null);
    if (useCpp) for (const [name, f] of candidates) cpp[name] = await f.text();
    const files = Object.create(null);
    for (const [name, f] of selection) files[name] = await f.text();
    const r = await api('reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...extras,
        product: form.elements.product.value,
        release: form.elements.release.value,
        online: form.elements.online.checked,
        repository: form.elements.repository.value,
        revision: form.elements.revision.value,
        denied: form.elements.denied.value
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        files,
        cpp,
      }),
    });
    $('scan-dialog').close();
    location.hash = 'report/' + r.id;
    $('form-message').textContent = '';
  } catch (err) {
    $('form-message').textContent = err.message;
  } finally {
    busy = false;
    form.querySelector('[type=submit]').disabled = false;
  }
};
const pageNames = {
  search: 'Поиск по релизам',
  compare: 'Сравнение релизов',
  events: 'Изменения рисков',
  products: 'Продукты',
  components: 'Компоненты',
  risks: 'Уязвимости',
  licenses: 'Лицензии',
  snippets: 'Фрагменты',
  sources: 'Источники данных',
};
const decisions = { pending: 'На проверке', accepted: 'Подтверждено', rejected: 'Отклонено' };
let overviewData = null,
  workspaceSource = null;
function referenceLink(ref, first, last) {
  return (
    `https://github.com/${ref.repo}/blob/${ref.commit}/${ref.path}` +
    (first ? `#L${first}-L${last}` : '')
  );
}
function snippetCard(m) {
  const d = el('article', null, 'advisory snippet-card');
  d.append(
    el('h3', m.reference.name),
    el('p', `${m.path} · строки ${m.first}–${m.last}`, 'mono-line'),
    link(
      `Эталон ${m.reference.version} · ${m.reference.path}, строки ${m.refFirst}–${m.refLast}`,
      referenceLink(m.reference, m.refFirst, m.refLast),
    ),
    el('p', `${m.tokens} токенов · ${m.reference.license} · ${decisions[m.decision]}`, 'minor'),
  );
  d.append(snippetLines(m));
  const actions = el('div', null, 'actions');
  for (const [value, label] of [
    ['accepted', 'Подтвердить источник'],
    ['rejected', 'Отклонить'],
    ['pending', 'Вернуть на проверку'],
  ]) {
    if (m.decision === value) continue;
    const b = el('button', label, 'secondary');
    b.onclick = async () => {
      for (const a of actions.children) a.disabled = true;
      try {
        const id = report.id;
        await api('reports/' + id + '/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: m.id, decision: value }),
        });
        if (report?.id === id) {
          report = await api('reports/' + id);
          contents();
        }
      } catch (e) {
        $('msg').textContent = e.message;
        for (const a of actions.children) a.disabled = false;
      }
    };
    actions.append(b);
  }
  d.append(actions);
  return d;
}
function listRow(title, description, url, badge) {
  const a = link('', url, 'report-row');
  const d = el('span', null, 'row-main');
  d.append(el('strong', title), el('small', description));
  a.append(d);
  if (badge) a.append(el('span', badge, 'pill'));
  a.append(el('span', '↗'));
  return a;
}
function workspaceRender(page) {
  const out = $('workspace-list');
  out.replaceChildren();
  const q = $('workspace-query').value.trim().toLowerCase();
  if (page === 'sources') {
    if (!workspaceSource) return;
    const [dates, docs] = workspaceSource;
    for (const [name, detail, url] of [
      [
        'OSV',
        'Проверяет известные уязвимости по экосистеме, имени и версии. Фоновая проверка: ' +
          (date(dates.osv_updated) || 'ожидается') +
          '.',
        'https://osv.dev/',
      ],
      [
        'БДУ ФСТЭК России',
        'Связи российских бюллетеней с CVE. Последняя проверка выгрузки: ' +
          (date(dates.bdu_checked || dates.bdu_updated) || 'ожидается') +
          '.',
        'https://bdu.fstec.ru/vul',
      ],
      ['npm', 'Лицензия опубликованной версии JavaScript-пакета.', 'https://www.npmjs.com/'],
      ['NuGet', 'Лицензионное выражение из метаданных .nuspec.', 'https://www.nuget.org/'],
      ['PyPI', 'Поле license_expression в метаданных релиза.', 'https://pypi.org/'],
    ])
      out.append(listRow(name, detail, url));
    appendCatalog(out, docs);
    return;
  }
  if (!overviewData) return;
  const rows = [];
  const reports = overviewData.reports;
  if (page === 'products') {
    const groups = new Map();
    for (const r of reports) {
      if (!groups.has(r.product)) groups.set(r.product, []);
      groups.get(r.product).push(r);
    }
    for (const [name, group] of groups) {
      if (![name, ...group.map((x) => x.release)].join(' ').toLowerCase().includes(q)) continue;
      const d = el('details', null, 'notice');
      d.append(el('summary', name + ' · сканирований: ' + group.length));
      for (const r of group)
        d.append(listRow(r.release, date(r.createdAt), '#report/' + r.id, `${r.count} комп.`));
      rows.push(d);
    }
  } else {
    for (const r of reports) {
      if (page === 'snippets') {
        for (const s of r.snippets) {
          if ([s.name, s.path, r.product].join(' ').toLowerCase().includes(q))
            rows.push(
              listRow(
                s.name,
                r.product + ' ' + r.release + ' · ' + s.path,
                '#report/' + r.id + '/snippets',
                decisions[s.decision],
              ),
            );
        }
        continue;
      }
      for (const c of r.items) {
        const key = [r.product, c.name, c.version, c.ecosystem, ...c.issues, ...c.licenses]
          .join(' ')
          .toLowerCase();
        if (!key.includes(q)) continue;
        const where = r.product + ' ' + r.release + ' · ' + c.name + ' ' + c.version;
        if (page === 'risks') {
          for (const id of c.issues)
            rows.push(listRow(id, where, '#report/' + r.id + '/risks', c.ecosystem));
        } else if (page === 'licenses') {
          rows.push(
            listRow(
              c.licenses.join(' / ') || 'Лицензия неизвестна',
              where,
              '#report/' + r.id + '/policy',
              policies[c.policy],
            ),
          );
        } else
          rows.push(
            listRow(
              c.name + ' ' + c.version,
              r.product +
                ' ' +
                r.release +
                ' · ' +
                (c.licenses.join(' / ') || 'Неизвестная лицензия'),
              '#report/' + r.id,
              c.ecosystem,
            ),
          );
      }
    }
  }
  if (page === 'snippets')
    out.append(
      el(
        'p',
        'Поиск непрерывных фрагментов по отпечаткам C/C++. Подтверждённый источник входит в состав. Версию использованной библиотеки аналитик проверяет отдельно.',
        'space-sub',
      ),
    );
  if (page === 'risks') {
    const items = reports.flatMap((r) => r.items);
    out.append(
      el(
        'p',
        `Компонентов с результатом OSV: ${items.filter((c) => ['checked', 'cached'].includes(c.state)).length} из ${items.length}.`,
        'space-sub',
      ),
    );
  }
  if (!rows.length)
    out.append(
      empty(
        q
          ? 'Совпадений нет'
          : accountEmail
            ? 'Раздел пока пуст'
            : 'Сканирования доступны после входа',
        q
          ? 'Измените поисковый запрос.'
          : accountEmail
            ? 'Данные появятся после подходящего сканирования.'
            : 'Войдите или создайте аккаунт, чтобы начать проверку.',
      ),
    );
  else {
    let shown = 0;
    const more = el('button', 'Показать ещё', 'secondary');
    const append = () => {
      more.remove();
      out.append(...rows.slice(shown, shown + 60));
      shown += 60;
      if (shown < rows.length) out.append(more);
    };
    more.onclick = append;
    append();
  }
  if (overviewData.more)
    out.append(
      el('p', 'Обзор включает последние 50 сканирований. Остальные доступны в журнале.', 'minor'),
    );
  if (['components', 'risks'].includes(page))
    out.append(link('Найти пакет, CVE или БДУ по всей истории →', '#search', 'text-link'));
  if (page === 'snippets' && workspaceSource) appendCatalog(out, workspaceSource[1]);
}
function appendCatalog(out, docs) {
  const d = el('details', null, 'notice');
  d.append(
    el(
      'summary',
      `Эталоны C/C++ · библиотек: ${new Set(docs.map((x) => x.name)).size}, файлов: ${docs.length}`,
    ),
  );
  const list = el('ul', null, 'catalog-items');
  for (const r of docs) {
    const li = el('li');
    li.append(link(`${r.name} ${r.version} · ${r.path}`, referenceLink(r)));
    list.append(li);
  }
  d.append(list);
  out.append(d);
}
async function workspace(page, token) {
  $('workspace').hidden = false;
  $('workspace-title').textContent = pageNames[page];
  if (['search', 'compare', 'events'].includes(page)) {
    $('workspace-tools').hidden = true;
    $('msg').textContent = '';
    await releaseWorkspace(page, token);
    return;
  }
  $('workspace-tools').hidden = page === 'sources';
  $('workspace-query').value = '';
  $('workspace-list').replaceChildren();
  let data = null,
    sources = null;
  if (page !== 'sources')
    data = accountEmail ? await api('portfolio') : { reports: [], more: false };
  if (page === 'sources' || page === 'snippets')
    sources = await Promise.all([api('sources'), api('corpus')]);
  if (token !== epoch) return;
  $('msg').textContent = '';
  overviewData = data;
  workspaceSource = sources;
  workspaceRender(page);
  $('workspace-query').oninput = () => workspaceRender(page);
}

const narrowMenu = window.matchMedia('(max-width: 760px)');
const divider = $('nav-resize');
let desktopCompact = false;
let menuWidth = 248;
try {
  desktopCompact = localStorage.getItem('sift.nav.compact') === 'true';
  const savedWidth = Number(localStorage.getItem('sift.nav.width'));
  if (savedWidth >= 192 && savedWidth <= 340) menuWidth = savedWidth;
} catch {}
function sizeMenu(width) {
  menuWidth = Math.max(192, Math.min(340, Math.round(width)));
  document.body.style.setProperty('--sidebar-width', menuWidth + 'px');
  divider.setAttribute('aria-valuenow', String(menuWidth));
}
function saveMenuWidth() {
  try {
    localStorage.setItem('sift.nav.width', String(menuWidth));
  } catch {}
}
function collapseMenu(compact) {
  document.body.classList.toggle('nav-compact', compact);
  const toggle = $('nav-toggle');
  const label = compact ? 'Развернуть меню' : 'Свернуть меню';
  toggle.setAttribute('aria-expanded', String(!compact));
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
}
$('nav-toggle').onclick = () => {
  const compact = !document.body.classList.contains('nav-compact');
  collapseMenu(compact);
  if (!narrowMenu.matches) {
    desktopCompact = compact;
    try {
      localStorage.setItem('sift.nav.compact', String(compact));
    } catch {}
  }
};
$('section-menu').addEventListener('click', (event) => {
  if (narrowMenu.matches && event.target.closest('a,button')) {
    collapseMenu(true);
    if (event.target.closest('a')) $('main').focus();
  }
});
divider.onpointerdown = (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  divider.setPointerCapture(event.pointerId);
};
divider.onpointermove = (event) => {
  if (divider.hasPointerCapture(event.pointerId)) sizeMenu(event.clientX);
};
divider.onlostpointercapture = saveMenuWidth;
divider.onkeydown = (event) => {
  const widths = { ArrowLeft: menuWidth - 8, ArrowRight: menuWidth + 8, Home: 192, End: 340 };
  if (!Object.hasOwn(widths, event.key)) return;
  event.preventDefault();
  sizeMenu(widths[event.key]);
  saveMenuWidth();
};
narrowMenu.addEventListener('change', () => collapseMenu(narrowMenu.matches || desktopCompact));
sizeMenu(menuWidth);
collapseMenu(narrowMenu.matches || desktopCompact);
document.querySelector('.skip').onclick = (e) => {
  e.preventDefault();
  $('main').focus();
};
let accountEmail = null,
  accountMode = 'login',
  scanAfterLogin = false;
function setAccount(email) {
  accountEmail = email;
  const label = email ? 'Аккаунт' : 'Войти';
  $('account-label').textContent = label;
  $('account-button').title = label;
  $('account-button').setAttribute('aria-label', label);
}
function openAccount(mode, scanNext = false) {
  accountMode = mode;
  scanAfterLogin = scanNext;
  const signed = Boolean(accountEmail);
  const register = mode === 'register';
  $('account-title').textContent = signed
    ? 'Ваш аккаунт'
    : register
      ? 'Создать аккаунт'
      : 'Вход в Sift';
  $('account-hint').textContent = signed
    ? accountEmail
    : register
      ? 'Введите свою почту и придумайте пароль.'
      : 'Войдите, чтобы открыть свои сканирования.';
  $('account-form').hidden = signed;
  $('account-logout').hidden = !signed;
  $('account-submit').textContent = register ? 'Зарегистрироваться' : 'Войти';
  $('account-switch').textContent = register ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт';
  $('account-form').elements.password.autocomplete = register ? 'new-password' : 'current-password';
  $('account-form').elements.password.value = '';
  $('account-message').textContent = '';
  if (!$('account-dialog').open) $('account-dialog').showModal();
  if (!signed) $('account-form').elements.email.focus();
}
function accountRequest(action, data) {
  return api('auth/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}
$('account-button').onclick = () => openAccount('login');
$('account-switch').onclick = () =>
  openAccount(accountMode === 'register' ? 'login' : 'register', scanAfterLogin);
$('account-dialog').addEventListener('close', () => {
  $('account-form').elements.password.value = '';
});
$('account-form').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  $('account-submit').disabled = true;
  try {
    const user = await accountRequest(accountMode, {
      email: form.elements.email.value,
      password: form.elements.password.value,
    });
    setAccount(user.email);
    form.reset();
    $('account-dialog').close();
    await route();
    if (scanAfterLogin) $('scan-dialog').showModal();
  } catch (err) {
    $('account-message').textContent = err.message;
  } finally {
    $('account-submit').disabled = false;
  }
};
$('account-logout').onclick = async () => {
  try {
    await accountRequest('logout', {});
    setAccount(null);
    $('account-dialog').close();
    // Новый документ освобождает загруженный отчёт и выбранные файлы.
    location.replace(location.pathname + location.search + '#overview');
    location.reload();
  } catch (err) {
    $('account-message').textContent = err.message;
  }
};
async function start() {
  try {
    const me = await api('auth/me');
    setAccount(me.email);
    window.addEventListener('hashchange', route);
    await route();
  } catch (err) {
    $('msg').textContent = err.message;
  }
}
start();
