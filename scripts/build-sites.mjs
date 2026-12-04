import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteNames = ['amodu', 'wave', 'purpur', 'stonehaus', 'relay-17'];

function versionedAssets(output, files) {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file}\0`);
    hash.update(fs.readFileSync(path.join(output, file)));
    hash.update('\0');
  }
  const prefix = `assets/${hash.digest('hex').slice(0, 16)}`;
  fs.mkdirSync(path.join(output, prefix), { recursive: true });
  for (const file of files) {
    fs.copyFileSync(path.join(output, file), path.join(output, prefix, file));
  }
  return prefix;
}

/** Создаёт отдельную копию файлов сайта для дальнейшей поставки. */
export function buildSite(appDirectory) {
  const source = path.join(appDirectory, 'site');
  const output = path.join(appDirectory, 'dist');
  for (const file of fs.readdirSync(source, { recursive: true, withFileTypes: true })) {
    if (file.isSymbolicLink() || /^(?:\.env(?:\..*)?|\.git|node_modules)$/.test(file.name)) {
      throw new Error('Сборка не должна содержать symlink, секреты или зависимости разработки.');
    }
  }
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(output, { recursive: true });
  const appName = path.basename(appDirectory);
  const nestedVersions = appName === 'purpur' ? 'purpur' : null;
  for (const entry of fs.readdirSync(source)) {
    if (entry === nestedVersions) continue;
    fs.cpSync(path.join(source, entry), path.join(output, entry), {
      recursive: true,
      preserveTimestamps: true,
    });
  }
  if (nestedVersions) {
    for (const version of ['v1', 'v2', 'v3']) {
      fs.cpSync(path.join(source, nestedVersions, version), path.join(output, version), {
        recursive: true,
        preserveTimestamps: true,
      });
    }
  }
  if (appName === 'amodu') {
    // Страница открывается в корне, а её ресурсы поставляются в каталог /amodu/.
    const indexPath = path.join(output, 'index.html');
    const html = fs.readFileSync(indexPath, 'utf8');
    const prefix = versionedAssets(output, ['styles.css']);
    const publicHtml = html
      .replace(/(<a\b[^>]*?\bhref=")\/(?!\/)/g, '$1https://amodu.ru/')
      .replace(
        /(href|src)="\.\/(styles\.css|assets\/[^"]+)"/g,
        (_, attribute, asset) =>
          `${attribute}="/amodu/${asset === 'styles.css' ? `${prefix}/styles.css` : asset}"`,
      );
    fs.writeFileSync(indexPath, publicHtml);
  }
  if (appName === 'relay-17') {
    // Общий адрес версии меняется даже при правке транзитивного импорта.
    const files = fs
      .readdirSync(output)
      .filter((file) => file === 'styles.css' || file.endsWith('.mjs'))
      .sort();
    const prefix = versionedAssets(output, files);
    const indexPath = path.join(output, 'index.html');
    const html = fs.readFileSync(indexPath, 'utf8');
    const publicHtml = html
      .replace('href="./styles.css"', `href="./${prefix}/styles.css"`)
      .replace('src="./main.mjs"', `src="./${prefix}/main.mjs"`);
    fs.writeFileSync(indexPath, publicHtml);
  }
  return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const selected = process.argv.slice(2).find((value) => value !== '--check');
  if (selected && !siteNames.includes(selected)) throw new Error('Неизвестный сайт.');
  let count = 0;
  for (const name of selected ? [selected] : siteNames) {
    const app = path.join(repo, 'apps', name);
    if (check) {
      const source = path.join(app, 'site');
      for (const entry of fs.readdirSync(source, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.m?js$/.test(entry.name)) continue;
        const result = spawnSync(
          process.execPath,
          ['--check', path.join(entry.parentPath, entry.name)],
          { stdio: 'inherit' },
        );
        if (result.error || result.status !== 0) process.exit(1);
        count++;
      }
    } else console.log(`${name}: ${buildSite(app)}`);
  }
  if (check) console.log(`Проверен синтаксис ${count} JavaScript-файлов сайтов.`);
}
