import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/** Git bilgisi (git yoksa ya da depo değilse boş). */
function git(cmd: string): string {
  try {
    return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const [major, minor] = pkg.version.split('.');
const commits = git('rev-list --count HEAD');
// 78. commit, 0.5 serisinin ilk sürümü.
const version = commits ? `${major}.${minor}.${Math.max(0, Number(commits) - 78)}` : pkg.version;
const hash = git('rev-parse --short HEAD') || 'dev';
const dirty = git('status --porcelain --untracked-files=no') !== '';
const date = git('log -1 --format=%cI') || new Date().toISOString();

export default defineConfig({
  base: '/fetih-1453/',
  server: { port: 5173 },
  build: { rollupOptions: { input: ['index.html', 'birimler.html'] } },
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __GIT_HASH__: JSON.stringify(dirty ? `${hash}+` : hash),
    __BUILD_DATE__: JSON.stringify(date),
  },
  test: { include: ['tests/**/*.test.ts'] },
} as never);
