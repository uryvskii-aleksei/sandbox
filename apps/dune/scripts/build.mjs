import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const path = (name) => fileURLToPath(new URL('../' + name, import.meta.url));
rmSync(path('dist'), { recursive: true, force: true });
cpSync(path('site'), path('dist'), { recursive: true });
mkdirSync(path('dist/api'), { recursive: true });
cpSync(path('server/index.php'), path('dist/api/index.php'));
