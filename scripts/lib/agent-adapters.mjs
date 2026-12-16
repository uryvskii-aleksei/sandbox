import fs from 'node:fs';
import path from 'node:path';

function read(root, file) {
  const absolute = path.join(root, file);
  if (
    !fs.lstatSync(absolute).isFile() ||
    fs.realpathSync(absolute) !== path.join(fs.realpathSync(root), file)
  ) {
    throw new Error('Нужен обычный файл проекта');
  }
  return fs.readFileSync(absolute, 'utf8').replaceAll('\r\n', '\n');
}

// В адаптерах используются плоские заголовки YAML и строковые поля TOML.
export function entry(root, file, name, errors) {
  try {
    const raw = read(root, file);
    const toml = file.endsWith('.toml');
    const match = raw.match(/^---\n([\s\S]*?)\n---\n/);
    const header = toml ? raw : match?.[1];
    if (!header) throw new Error('Нет заголовка');
    const fields = Object.create(null);
    for (const line of header.split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      const pair = line.match(toml ? /^([\w-]+)\s*=\s*"(.+)"$/ : /^([\w-]+):\s+(.+)$/);
      if (!pair || Object.hasOwn(fields, pair[1])) throw new Error('Ошибка или повтор поля');
      fields[pair[1]] = pair[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
    const body = toml ? fields.developer_instructions : raw.slice(match[0].length).trim();
    if (
      !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name) ||
      fields.name !== name ||
      !fields.description ||
      !body
    )
      throw new Error('Проверьте имя, описание и инструкции');
    return { fields, body, header };
  } catch (error) {
    errors.push(`${file}: ${error.message}`);
    return null;
  }
}

export function checkSkillAdapters(root) {
  const errors = [];
  const names = [];
  const folders = (dir) =>
    fs
      .readdirSync(path.join(root, dir), { withFileTypes: true })
      .filter((item) => item.isDirectory() || item.isSymbolicLink())
      .map((item) => item.name);
  const pointers = new Set(folders('.claude/skills'));
  for (const name of folders('.agents/skills')) {
    names.push(name);
    const source = `.agents/skills/${name}/SKILL.md`;
    const adapter = `.claude/skills/${name}/SKILL.md`;
    const canonical = entry(root, source, name, errors);
    const pointer = entry(root, adapter, name, errors);
    pointers.delete(name);
    if (!pointer || !canonical) continue;
    if (pointer.header !== canonical.header) errors.push(`Разошлись метаданные skill ${name}`);
    if (
      pointer.body !==
      `Read @${source} and follow its instructions. Resolve relative links from the canonical file, not this pointer.`
    )
      errors.push(`Неверная ссылка или лишние инструкции: ${adapter}`);
  }
  for (const name of pointers) errors.push(`Адаптер без канонического skill: ${name}`);
  try {
    if (read(root, 'CLAUDE.md').trim() !== '@AGENTS.md')
      errors.push('CLAUDE.md должен импортировать только AGENTS.md');
  } catch {
    errors.push('Нет доступного CLAUDE.md');
  }
  return { names, errors };
}

export function checkHooks(root) {
  const errors = [];
  for (const runtime of ['codex', 'claude', 'cursor']) {
    const file = runtime === 'claude' ? '.claude/settings.json' : `.${runtime}/hooks.json`;
    try {
      const { hooks } = JSON.parse(read(root, file));
      const cursor = runtime === 'cursor';
      const events = cursor
        ? ['afterFileEdit', 'stop', 'subagentStop']
        : ['PostToolUse', 'Stop', 'SubagentStop'];
      for (const [i, event] of events.entries()) {
        const script = '.agents/hooks/scripts/' + (i ? 'verify-changes.cjs' : 'format-touched.cjs');
        const flags = (i ? '--hook ' : '') + '--runtime ' + runtime;
        const prefix = {
          cursor: `node "${script}"`,
          codex: `node "$(git rev-parse --show-toplevel)/${script}"`,
          claude: `node -e "const root = process.env.CLAUDE_PROJECT_DIR; if (root) require(root + '/' + process.argv[1]).main(); else console.log('{}')" ${script}`,
        }[runtime];
        const groups = hooks?.[event];
        const matcher = runtime === 'claude' ? '^(Edit|Write)$' : '^(ApplyPatch|apply_patch)$';
        const commands = cursor ? groups : groups?.[0]?.hooks;
        const handler = commands?.[0];
        if (
          !Array.isArray(groups) ||
          groups.length !== 1 ||
          !Array.isArray(commands) ||
          commands.length !== 1 ||
          (!cursor &&
            (handler?.type !== 'command' || groups[0].matcher !== (i ? undefined : matcher))) ||
          handler?.command !== prefix + ' ' + flags ||
          !fs.lstatSync(path.join(root, script), { throwIfNoEntry: false })?.isFile()
        ) {
          errors.push(`Проверьте событие ${event} и команду ${script} в ${file}`);
        }
      }
    } catch {
      errors.push(`Недоступная или повреждённая конфигурация: ${file}`);
    }
  }
  return errors;
}

function prose(text) {
  return text
    .replace(/^ {0,3}(`{3,}|~{3,}).*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

function anchors(text) {
  const ids = new Set();
  for (const [, title] of prose(text).matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const slug = title
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
      .replaceAll(' ', '-');
    let id = slug;
    for (let n = 1; ids.has(id); n++) id = slug + '-' + n;
    ids.add(id);
  }
  return ids;
}

export function checkLinks(root, file, text) {
  const errors = [];
  const agent =
    /^(?:\.agents\/|\.claude\/|\.cursor\/|AGENTS\.md$|README\.md$|docs\/(?:development|designs\/agent-harness)\.md$)/.test(
      file,
    );
  const links = prose(text).replace(/(`+)[^`\n]*\1/g, '');
  for (const [, quoted, plain] of links.matchAll(
    /(?:\]\(\s*|^ {0,3}\[[^\]\n]+\]:\s*)(?:<([^>]+)>|([^\s)]+))/gm,
  )) {
    const href = quoted ?? plain;
    if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) continue;
    try {
      const [url, fragment] = href.split('#');
      const name = decodeURIComponent(url.split('?')[0]);
      const dest = name
        ? path.resolve(path.dirname(path.join(root, file)), name)
        : path.join(root, file);
      const relative = path.relative(root, dest);
      if (
        relative.startsWith('..' + path.sep) ||
        relative === '..' ||
        path.isAbsolute(relative) ||
        !fs.existsSync(dest) ||
        (agent &&
          fragment &&
          dest.endsWith('.md') &&
          !anchors(read(root, relative)).has(decodeURIComponent(fragment)))
      ) {
        errors.push(`Сломанная ссылка ${file}: ${href}`);
      }
    } catch {
      errors.push(`Некорректная ссылка ${file}: ${href}`);
    }
  }
  return errors;
}
