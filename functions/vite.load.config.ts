// Builds the pick load run (test/load/entry.ts) into functions/lib-load, for the Functions emulator
// only (firebase.load.json). firebase.json deploys functions/lib, which never contains it.
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.ts';

export default mergeConfig(
  base,
  defineConfig({ build: { ssr: 'test/load/entry.ts', outDir: 'lib-load' } }),
);
