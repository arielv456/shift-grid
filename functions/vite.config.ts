// Builds the deployable functions folder, functions/lib (firebase.json `functions.source`):
//   index.js one bundle; the workspace package @shift-grid/rules is inlined
//   package.json  generated: only the registry dependencies, pinned to the installed versions, no scripts —
//                 Cloud Build would otherwise try to install the workspace package and run our build script.
import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import pkg from './package.json' with { type: 'json' };

const registryDeps = Object.keys(pkg.dependencies).filter(
  (name) => !name.startsWith('@shift-grid/'),
);

/** The version npm installed, read from the nearest node_modules (packages may hide package.json in `exports`). */
function installedVersion(name: string): string {
  for (let dir = import.meta.dirname; ; dir = dirname(dir)) {
    const file = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(file)) {
      return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version;
    }
    if (dir === dirname(dir)) throw new Error(`${name} is not installed`);
  }
}

function deployManifest(): Plugin {
  return {
    name: 'shift-grid:deploy-manifest',
    generateBundle() {
      const manifest = {
        name: 'shift-grid-functions',
        private: true,
        type: 'module',
        main: 'index.js',
        engines: pkg.engines,
        dependencies: Object.fromEntries(
          registryDeps.map((name) => [name, installedVersion(name)]),
        ),
      };
      this.emitFile({
        type: 'asset',
        fileName: 'package.json',
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  // Only the process environment counts: no local dotenv file can change a deploy build.
  envDir: false,
  plugins: [deployManifest()],
  build: {
    ssr: 'src/index.ts',
    outDir: 'lib',
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    sourcemap: true,
    rolldownOptions: {
      external: [
        ...builtinModules,
        ...builtinModules.map((name) => `node:${name}`),
        ...registryDeps.flatMap((name) => [name, new RegExp(`^${name}/`)]),
      ],
      output: { format: 'es', entryFileNames: 'index.js' },
    },
  },
  ssr: { noExternal: ['@shift-grid/rules'] },
});
