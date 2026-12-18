// Packs Mode4, installs the tarball into an empty project, and uses it the way another
// developer would. Run after `npm run build`.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32', ...opts });
// The Windows shell needs quotes around paths with spaces. Without a shell they would be literal.
const arg = (path) => (process.platform === 'win32' ? JSON.stringify(path) : path);
const work = mkdtempSync(join(tmpdir(), 'mode4 package '));
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n      ${detail}`}`);
  if (!ok) failures += 1;
};

let server;
try {
  const packed = JSON.parse(sh(npm, ['pack', '--json', '--pack-destination', arg(work)]))[0];
  const files = packed.files.map((file) => file.path);
  check('tarball holds the command, the page and the factory tasks', ['bin/mode4.js', 'dist/index.html', 'factory/tasks/garden/task.json', 'practice/mandates/relay.md'].every((f) => files.includes(f)));
  check('tarball leaves out source, tests and fixtures', !files.some((f) => /^(src|tests|fixtures|node_modules)\//.test(f)), files.join(', '));
  console.log(`      ${packed.filename}: ${files.length} files, ${(packed.size / 1024).toFixed(0)} kB`);

  const project = join(work, 'consumer');
  mkdirSync(project);
  writeFileSync(join(project, 'package.json'), '{"name":"consumer","private":true}');
  sh(npm, ['install', '--no-audit', '--no-fund', '--ignore-scripts', arg(join(work, packed.filename))], { cwd: project });
  const installed = JSON.parse(readFileSync(join(project, 'package-lock.json'), 'utf8'));
  check('installs with no runtime dependencies', Object.keys(installed.packages).length === 2, Object.keys(installed.packages).join(', '));

  const bin = join(project, 'node_modules', 'mode4', 'bin', 'mode4.js');
  const run = (args, cwd = project) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }) };
    } catch (error) {
      return { code: error.status, out: `${error.stdout}${error.stderr}` };
    }
  };
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  check('mode4 --version', run(['--version']).out.trim() === pkg.version);
  check('mode4 check-mandates flags the shipped UNSET settings', run(['check-mandates']).code === 1);

  const repo = join(project, 'result repo');
  mkdirSync(repo);
  const init = run(['init', repo, '--harness', 'Claude Code', '--model', 'claude-sonnet-5-5', '--effort', 'high']);
  check('mode4 init writes four mandates', init.code === 0 && /mandates\/revive\.md/.test(init.out), init.out);
  check('mode4 init refuses to overwrite', run(['init', repo]).code === 1);
  check('mode4 check-mandates passes the written mandates', run(['check-mandates', join(repo, 'mandates')]).code === 0);
  const pre = run(['preflight', repo]);
  check('mode4 preflight reports what a fresh repository lacks', pre.code === 1 && /FACTORY\.md is missing/.test(pre.out) && /room\.json is missing/.test(pre.out), pre.out);

  const factory = run(['factory', '--scenario', 'clean', '--out', join(project, 'run one')]);
  check('mode4 factory runs a real clean scenario to Ready', factory.code === 0 && /Ready/.test(factory.out), factory.out.slice(-400));
  const recording = JSON.parse(readFileSync(join(project, 'run one', 'recording.json'), 'utf8'));
  check('the factory recording is marked as a local run', recording.meta.origin === 'local-run' && recording.events.length > 10);

  server = spawn(process.execPath, [bin, 'serve', '--port', '0', '--quiet'], { cwd: project });
  const url = await new Promise((resolve, reject) => {
    let text = '';
    server.stdout.on('data', (chunk) => {
      text += chunk;
      const found = /http:\/\/\S+:\d+/.exec(text);
      if (found) resolve(found[0]);
    });
    server.on('exit', (code) => reject(new Error(`serve exited with ${code}`)));
    setTimeout(() => reject(new Error('serve did not start')), 10_000);
  });
  const health = await fetch(`${url}/healthz`).then((r) => r.json());
  check('mode4 serve answers /healthz', health.status === 'ok' && health.version === pkg.version);
  const page = await fetch(url);
  const html = await page.text();
  check('mode4 serve delivers the replay with security headers', page.status === 200 && html.includes('<div id="root">') && /frame-ancestors 'none'/.test(page.headers.get('content-security-policy') ?? '') && page.headers.get('x-content-type-options') === 'nosniff');
  check('mode4 serve refuses other paths and methods', (await fetch(`${url}/../package.json`)).status === 404 && (await fetch(url, { method: 'POST' })).status === 405);
} catch (error) {
  check('package test ran to the end', false, error instanceof Error ? error.stack : String(error));
} finally {
  if (server && server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill('SIGTERM');
    await exited;
  }
  rmSync(work, { recursive: true, force: true });
}
console.log(failures === 0 ? '\nPackage works when installed.' : `\n${failures} package check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
