import fs from 'node:fs';
import path from 'node:path';
import { entry } from './agent-adapters.mjs';

/** Проверяет, что роли обнаруживаются во всех поддерживаемых адаптерах. */
export function checkRoleAdapters(root) {
  const errors = [];
  const canonicalDirectory = path.join(root, '.agents/roles');
  const roles = fs
    .readdirSync(canonicalDirectory)
    .filter((name) => name.endsWith('.md'))
    .sort();
  const names = roles.map((name) => name.slice(0, -3));
  for (const role of names) {
    const canonical = `.agents/roles/${role}.md`;
    const source = entry(root, canonical, role, errors);
    for (const runtime of ['.codex', '.claude', '.cursor']) {
      const codex = runtime === '.codex';
      const file = `${runtime}/agents/${role}.${codex ? 'toml' : 'md'}`;
      const adapter = entry(root, file, role, errors);
      if (!source || !adapter) continue;
      const { fields, body } = adapter;
      if (
        fields.description !== source.fields.description ||
        (codex ? fields.model !== undefined : fields.model !== 'inherit') ||
        (runtime === '.cursor' && fields.readonly !== source.fields.readonly) ||
        (runtime === '.claude' &&
          source.fields.readonly === 'true' &&
          (!fields.tools ||
            fields.tools.split(/,\s*/).some((tool) => !['Read', 'Glob', 'Grep'].includes(tool))))
      ) {
        errors.push(`Разошлись описание или настройки роли: ${file}`);
      }
      if (
        body !== `Read and follow ${codex ? '' : '@'}${canonical} as the complete role contract.`
      ) {
        errors.push(`Неверная ссылка или лишние инструкции роли: ${file}`);
      }
    }
  }
  for (const runtime of ['.codex', '.claude', '.cursor']) {
    const directory = path.join(root, runtime, 'agents');
    if (!fs.existsSync(directory)) continue;
    const extension = runtime === '.codex' ? '.toml' : '.md';
    for (const file of fs.readdirSync(directory).filter((name) => name.endsWith(extension))) {
      if (!names.includes(file.slice(0, -extension.length))) {
        errors.push(`Адаптер без канонической роли: ${runtime}/agents/${file}`);
      }
    }
  }
  return { roles: names, errors };
}
