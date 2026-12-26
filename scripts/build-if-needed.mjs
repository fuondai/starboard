// Builds the client when dist/ is missing or older than any client source file.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const newest = (path) => {
  const info = statSync(path);
  if (!info.isDirectory()) return info.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((name) => newest(join(path, name))));
};
const output = join(root, 'dist', 'index.html');
const sources = ['client', 'shared', 'vite.config.ts', 'package.json'];
const stale = !existsSync(output) || sources.some((s) => newest(join(root, s)) > statSync(output).mtimeMs);
if (stale) {
  console.log('Building the web client...');
  const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const result = spawnSync(process.execPath, [vite, 'build'], { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
