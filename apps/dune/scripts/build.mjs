import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'site'),
  output = join(root, 'dist');
const files = readdirSync(source, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(source.length + 1))
  .sort();
const hash = createHash('sha256');
for (const name of files)
  hash
    .update(name + '\0')
    .update(readFileSync(join(source, name)))
    .update('\0');
const version = 'r/' + hash.digest('hex').slice(0, 16);

// Корень остаётся тем же каталогом для локального PHP с bind mount.
mkdirSync(output, { recursive: true });
for (const entry of readdirSync(output))
  rmSync(join(output, entry), { recursive: true, force: true });
for (const name of files) {
  if (name === 'index.html') continue;
  cpSync(join(source, name), join(output, version, name));
}
const html = readFileSync(join(source, 'index.html'), 'utf8').replace(
  /(src|href)="\.\/(ui\.js|style\.css)"/g,
  (_, attr, name) => attr + '="./' + version + '/' + name + '"',
);
writeFileSync(join(output, 'index.html'), html);
mkdirSync(join(output, 'api'), { recursive: true });
for (const file of ['index.php', 'rooms.php', 'lobby.php'])
  cpSync(join(root, 'server', file), join(output, 'api', file));
