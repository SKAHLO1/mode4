import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkMandates, writeMandates } from '../../src/band/mandates.ts';
import { shipped } from '../../src/paths.ts';

it('ships four generic mandates that still need real settings', () => {
  const problems = checkMandates(shipped('practice', 'mandates'));
  expect(problems.filter((problem) => problem.kind !== 'setting')).toEqual([]);
  // Nothing can know which harness and model each seat runs, so this must not pass yet.
  expect(problems).toHaveLength(12);
});

it('writes configured mandates, refuses to overwrite, and catches specific wording', () => {
  const repo = mkdtempSync(join(tmpdir(), 'mode4-init-'));
  const settings = { harness: 'Claude Code', model: 'claude-sonnet-5-5', effort: 'high' };
  expect(writeMandates(repo, settings)).toHaveLength(4);
  expect(readFileSync(join(repo, 'mandates', 'relay.md'), 'utf8')).toMatch(/^Harness: Claude Code\r?\nModel: claude-sonnet-5-5\r?\nEffort: high\r?\n/);
  expect(checkMandates(join(repo, 'mandates'))).toEqual([]);
  expect(() => writeMandates(repo, settings)).toThrow(/already exist/);
  expect(() => writeMandates(repo, { model: 'a\nInjected: yes' }, true)).toThrow(/one line/);
  writeFileSync(join(repo, 'mandates', 'forge.md'), 'Harness: A\nModel: B\nCall /orders/new and check order_total.\n');
  expect(checkMandates(join(repo, 'mandates')).map((problem) => problem.line)).toEqual([3, 3]);
  rmSync(repo, { recursive: true });
});

it('gives each seat its own Git author, without touching shared settings', () => {
  const repo = mkdtempSync(join(tmpdir(), 'mode4-author-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Owner');
  git('config', 'user.email', 'owner@example.invalid');
  const seats = { relay: 'Relay', forge: 'Forge', redteam: 'RedTeam', revive: 'Revive' };
  for (const [file, name] of Object.entries(seats)) {
    const mandate = readFileSync(shipped('practice', 'mandates', `${file}.md`), 'utf8');
    const [, seatName = '', email = ''] = /^git -c user\.name="([^"]+)" -c user\.email="([^"]+)" commit/m.exec(mandate) ?? [];
    expect(seatName).toBe(name);
    git('-c', `user.name=${seatName}`, '-c', `user.email=${email}`, 'commit', '-q', '--allow-empty', '-m', name);
    expect(git('log', '-1', '--format=%an|%cn|%ae')).toBe(`${name}|${name}|${file}@factory.invalid`);
  }
  expect(git('config', 'user.name')).toBe('Owner');
  rmSync(repo, { recursive: true });
});
