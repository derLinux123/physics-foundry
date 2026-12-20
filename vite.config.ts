import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Erzeugt nach dem Build einen Service Worker mit versionierter Precache-Liste.
 * Die Version ist ein Hash über alle ausgelieferten Dateien: jede Änderung am
 * Build erzeugt einen neuen Cache-Namen, alte Caches werden beim Aktivieren gelöscht.
 */
function serviceWorkerPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'physics-foundry-sw',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string): void => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else files.push(relative(outDir, full).split('\\').join('/'));
        }
      };
      walk(outDir);
      const assets = files.filter((f) => f !== 'sw.js' && !f.endsWith('.map')).sort();
      const template = readFileSync('src/app/sw-template.js', 'utf8');
      const hash = createHash('sha256').update(template);
      for (const f of assets) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 12);
      const sw = template
        .replace('__CACHE_VERSION__', version)
        .replace('__PRECACHE_LIST__', JSON.stringify(['./', ...assets.map((a) => `./${a}`)]));
      writeFileSync(join(outDir, 'sw.js'), sw);
    },
  };
}

export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true },
  plugins: [serviceWorkerPlugin()],
});
