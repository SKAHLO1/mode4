import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { runFactory } from '../../factory/factory.ts';
import type { FactoryOptions } from '../../factory/factory.ts';
import { reduce } from '../../src/domain/reduce.ts';
import { parseRecording } from '../../src/domain/schema.ts';
import type { Mode4Event } from '../../src/domain/schema.ts';

const root = mkdtempSync(join(tmpdir(), 'mode4-test-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

let count = 0;
const run = (options: Partial<FactoryOptions>) => {
  const dir = options.dir ?? join(root, `run-${(count += 1)}`);
  const { state, workspace } = runFactory({ ...options, dir });
  return { dir, state, events: workspace.events };
};
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: join(dir, 'repo'), encoding: 'utf8' }).trim();
const of = <K extends Mode4Event['kind']>(events: Mode4Event[], kind: K) =>
  events.filter((event): event is Extract<Mode4Event, { kind: K }> => event.kind === kind);

describe('practice factory', () => {
  it('ships a clean build without inventing a failure', () => {
    const { state, events } = run({ scenario: 'clean' });
    expect(state.recordedVerdict.verdict).toBe('released');
    expect(of(events, 'transfer')).toHaveLength(0);
    expect(of(events, 'check').every((check) => check.result === 'pass')).toBe(true);
  });

  it('recovers through real commits, a real restart and an independent check', () => {
    const { dir, state, events } = run({ scenario: 'recovery' });
    expect(state.recordedVerdict.verdict).toBe('released');
    const failed = of(events, 'check').find((check) => check.result === 'fail');
    expect(failed).toMatchObject({ clause: 'R07', expected: 'Pip', observed: 'Empty', actor: 'redteam' });
    for (const candidate of of(events, 'candidate')) expect(git(dir, 'cat-file', '-t', candidate.revision)).toBe('commit');

    const replacement = of(events, 'candidate').at(-1)?.revision ?? '';
    const reviewers = of(events, 'check').filter((check) => check.revision === replacement).map((check) => check.actor);
    expect(reviewers).toHaveLength(5);
    expect(reviewers).not.toContain('revive');
    expect(git(dir, 'log', '--format=%an', replacement)).toContain('Revive (practice)');
    // The replacement starts from the checkpoint, so it does not contain the rejected build.
    expect(git(dir, 'rev-list', replacement)).not.toContain(failed?.revision);

    for (const check of of(events, 'check'))
      expect(readFileSync(join(dir, check.evidenceRef), 'utf8')).toContain(check.revision);
    const saved = parseRecording(JSON.parse(readFileSync(join(dir, 'recording.json'), 'utf8')));
    expect(saved.meta.origin).toBe('local-run');
    expect(reduce(saved.events).eligibility).toBe('ready');
  });

  it('stops after two failed repairs and one failed takeover', () => {
    const { state, events } = run({ scenario: 'budget' });
    expect(state.recordedVerdict.verdict).toBe('blocked');
    expect(of(events, 'transfer')).toHaveLength(1);
    expect(of(events, 'close')).toHaveLength(0);
    const writers = of(events, 'candidate').filter((item) => item.phase === 'submitted').map((item) => item.actor);
    expect(writers).toEqual(['forge', 'forge', 'forge', 'revive']);
  });

  it('sends a lost part again before work starts', () => {
    const { events, state } = run({ scenario: 'lost-part' });
    expect(of(events, 'ack')[0]?.parts).toEqual([1, 3]);
    expect(of(events, 'assignment')[1]).toMatchObject({ parts: [2], recipients: ['forge'] });
    expect(state.recordedVerdict.verdict).toBe('released');
  });

  it('puts back a requirement that Relay left out', () => {
    const { events } = run({ scenario: 'omitted-clause' });
    expect(of(events, 'reconcile').map((event) => event.outcome)).toEqual(['discrepancy', 'agreed']);
    expect(of(events, 'scope').map((event) => event.clauses.length)).toEqual([2, 3]);
    expect(of(events, 'check').some((check) => check.clause === 'R07')).toBe(true);
  });

  it('keeps late work without selecting it', () => {
    const { dir, events, state } = run({ scenario: 'late-writer' });
    const late = of(events, 'candidate').at(-1);
    expect(late).toMatchObject({ actor: 'forge', epoch: 1 });
    expect(state.revision).not.toBe(late?.revision);
    expect(git(dir, 'cat-file', '-t', late?.revision ?? '')).toBe('commit');
  });

  it('resumes after an interruption at every step', () => {
    const dir = join(root, 'interrupted');
    let result = run({ dir, scenario: 'recovery', stopAfter: 1 });
    for (let guard = 0; result.state.recordedVerdict.verdict === 'open' && guard < 60; guard += 1)
      result = run({ dir, resume: true, stopAfter: 1 });
    expect(result.state.recordedVerdict.verdict).toBe('released');
    expect(result.events.map((event) => event.seq)).toEqual(result.events.map((_, index) => index + 1));
  });

  it('recovers work that was committed but not yet recorded', () => {
    const dir = join(root, 'unrecorded');
    const before = run({ dir, scenario: 'clean', stopAfter: 9 });
    const lost = before.events.at(-1);
    expect(lost).toMatchObject({ kind: 'candidate', phase: 'submitted' });
    // The commit exists, but the crash happened before the event reached the log.
    const log = join(dir, 'events.jsonl');
    writeFileSync(log, `${readFileSync(log, 'utf8').trimEnd().split('\n').slice(0, -1).join('\n')}\n`);
    const after = run({ dir, resume: true });
    expect(of(after.events, 'candidate')[0]?.revision).toBe((lost as { revision: string }).revision);
    expect(after.state.recordedVerdict.verdict).toBe('released');
  });

  it('drops an event that a crash cut short, and says so', () => {
    const dir = join(root, 'torn');
    run({ dir, scenario: 'clean', stopAfter: 4 });
    appendFileSync(join(dir, 'events.jsonl'), '{"v":1,"run":"pra');
    const warnings: string[] = [];
    const { state } = run({ dir, resume: true, warn: (message) => warnings.push(message) });
    expect(warnings).toHaveLength(1);
    expect(state.recordedVerdict.verdict).toBe('released');
  });

  it('refuses to overwrite a run or resume something else', () => {
    const { dir } = run({ scenario: 'clean', stopAfter: 1 });
    expect(() => runFactory({ dir, scenario: 'clean' })).toThrow(/already exists/);
    expect(() => runFactory({ dir: root, resume: true })).toThrow(/does not hold/);
    expect(() => runFactory({ dir: join(root, 'nope'), scenario: 'magic' })).toThrow(/Unknown scenario/);
    expect(existsSync(join(root, 'nope'))).toBe(false);
  });
});

describe('writer commands', () => {
  const script = (name: string, body: string) => {
    const path = join(root, name);
    writeFileSync(path, body);
    return `"${process.execPath}" "${path}"`;
  };
  const working = fileURLToPath(new URL('../../factory/tasks/garden/builds/working.mjs', import.meta.url));

  it('gives the whole handoff to the command and judges what it wrote', () => {
    const forge = script(
      'writer.mjs',
      `import { readFileSync, writeFileSync } from 'node:fs';
       const brief = readFileSync(0, 'utf8');
       if (!brief.includes('(R07)') || !brief.includes('Assignment 1')) process.exit(9);
       writeFileSync('garden.mjs', readFileSync(${JSON.stringify(working)}, 'utf8'));`,
    );
    const { state, dir } = run({ scenario: 'clean', commands: { forge } });
    expect(state.recordedVerdict.verdict).toBe('released');
    expect(JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')).meta.originNote).toContain('external command');
  });

  it('turns a failing or idle command into a blocker, and never into a pass', () => {
    const broken = script('broken.mjs', 'console.error("no credentials"); process.exit(3);');
    const idle = script('idle.mjs', '');
    const { state, events } = run({ scenario: 'clean', commands: { forge: broken, revive: idle } });
    expect(of(events, 'blocker').map((event) => event.reason)).toEqual([
      'The writer command ended with exit code 3. no credentials',
      'The writer finished without changing anything.',
    ]);
    expect(state.recordedVerdict.verdict).toBe('blocked');
    expect(of(events, 'check')).toHaveLength(0);
  });
});
