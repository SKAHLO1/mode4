import { builtinModules } from 'node:module';
import { defineConfig } from 'vite';

/** Bundles the command line into one file with no runtime dependencies. */
export default defineConfig({
  build: {
    ssr: 'src/cli/main.ts',
    outDir: 'bin',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      external: [...builtinModules, ...builtinModules.map((name) => `node:${name}`)],
      output: { entryFileNames: 'mode4.js', format: 'es', banner: '#!/usr/bin/env node' },
    },
  },
  ssr: { noExternal: true },
});
