import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/**
 * Puts the whole app in one HTML file that opens from disk, with a policy that blocks
 * every network request. Nothing can be uploaded, even by mistake.
 */
const singleFile = (): Plugin => ({
  name: 'mode4-single-file',
  apply: 'build',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const html = bundle['index.html'];
    if (html?.type !== 'asset') throw new Error('index.html is missing from the build');
    let script = '';
    let style = '';
    for (const [name, item] of Object.entries(bundle)) {
      if (item.type === 'chunk') script += item.code;
      else if (name.endsWith('.css')) style += item.source;
      else continue;
      delete bundle[name];
    }
    // A closing tag inside a string would end the inline element early.
    script = script.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
    const policy = [
      "default-src 'none'",
      `script-src ${hash(script)}`,
      `style-src ${hash(style)}`,
      'img-src data:',
      "base-uri 'none'",
      "form-action 'none'",
    ].join('; ');
    html.source = String(html.source)
      .replace(/<script\b[^>]*><\/script>\s*/g, '')
      .replace(/<link rel="(?:stylesheet|modulepreload)"[^>]*>\s*/g, '')
      .replace('</head>', () => `<meta http-equiv="Content-Security-Policy" content="${policy}">\n<style>${style}</style>\n</head>`)
      .replace('</body>', () => `<script type="module">${script}</script>\n</body>`);
  },
});

export default defineConfig({
  plugins: [react(), singleFile()],
  base: './',
  build: { assetsInlineLimit: Number.MAX_SAFE_INTEGER, cssCodeSplit: false, modulePreload: false },
  server: { host: '127.0.0.1', port: 5174 },
  preview: { host: '127.0.0.1', port: 4174, strictPort: true },
  test: { include: ['tests/{unit,integration}/**/*.test.ts'], testTimeout: 60_000 },
});
