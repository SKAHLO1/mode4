/**
 * The disk side of a practice run: an append-only event log, one Git repository with a
 * separate worktree per writer, a mailbox per seat and an evidence folder.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { SEAT_NAMES, parseRecording } from '../src/domain/schema.ts';
import type { Mode4Event, Recording, RecordingMeta, Seat } from '../src/domain/schema.ts';

type Common = 'v' | 'run' | 'stage' | 'seq' | 'id' | 'source' | 'scope' | 'atMs';
export type Payload = Mode4Event extends infer E ? (E extends Mode4Event ? Omit<E, Common> : never) : never;

export interface RunFile {
  name: string;
  scope: string;
  task: string;
  scenario: string;
  startedAt: number;
  meta: RecordingMeta;
}

export class Workspace {
  readonly dir: string;
  readonly info: RunFile;
  readonly events: Mode4Event[];
  readonly repo: string;

  private constructor(dir: string, info: RunFile, events: Mode4Event[]) {
    this.dir = dir;
    this.info = info;
    this.events = events;
    this.repo = join(dir, 'repo');
  }

  static create(dir: string, info: RunFile, files: Record<string, string>): Workspace {
    if (existsSync(dir)) throw new Error(`${dir} already exists. Choose another name, or use --resume`);
    for (const folder of ['repo', 'mail', 'evidence', 'worktrees', 'review']) mkdirSync(join(dir, folder), { recursive: true });
    const run = new Workspace(dir, info, []);
    run.git(run.repo, 'init', '--quiet', '--initial-branch=main');
    for (const [key, value] of [['core.autocrlf', 'false'], ['commit.gpgsign', 'false'], ['gc.auto', '0']] as const)
      run.git(run.repo, 'config', key, value);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(run.repo, name), text);
    run.commit(run.repo, 'relay', 'Agreed baseline');
    writeFileSync(join(dir, 'events.jsonl'), '');
    // Written last, so an interrupted setup is never mistaken for a run that can resume.
    writeFileSync(join(dir, 'run.json'), JSON.stringify(info, null, 2));
    return run;
  }

  /** Continues from the log on disk. A line cut short by a crash is dropped, and said so. */
  static resume(dir: string, warn: (message: string) => void = () => {}): Workspace {
    const path = join(dir, 'run.json');
    if (!existsSync(path)) throw new Error(`${dir} does not hold a practice run`);
    const info = JSON.parse(readFileSync(path, 'utf8')) as RunFile;
    const log = join(dir, 'events.jsonl');
    const text = readFileSync(log, 'utf8');
    const end = text.lastIndexOf('\n') + 1;
    if (end < text.length) {
      writeFileSync(log, text.slice(0, end));
      warn('The last event was cut short, so it was dropped');
    }
    const lines = text.slice(0, end).split('\n').filter(Boolean);
    const events = lines.length > 0 ? parseRecording(lines.map((line) => JSON.parse(line) as unknown)).events : [];
    return new Workspace(dir, info, events);
  }

  /** Validates against the contract before anything is written. */
  append(payload: Payload): Mode4Event {
    const seq = this.events.length + 1;
    const id = `ev${String(seq).padStart(2, '0')}`;
    const draft = {
      v: 1,
      run: this.info.name,
      stage: 1,
      seq,
      id,
      source: `events.jsonl#${seq}`,
      scope: this.info.scope,
      atMs: Math.max(0, Date.now() - this.info.startedAt),
      ...payload,
    };
    const event = parseRecording([draft]).events[0] as Mode4Event;
    appendFileSync(join(this.dir, 'events.jsonl'), `${JSON.stringify(event)}\n`);
    this.events.push(event);
    const recording: Recording = { format: 'mode4-recording', v: 1, meta: this.info.meta, events: this.events };
    writeFileSync(join(this.dir, 'recording.json'), `${JSON.stringify(recording, null, 2)}\n`);
    return event;
  }

  git(cwd: string, ...args: string[]): string {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  }

  private as(seat: Seat): string[] {
    return ['-c', `user.name=${SEAT_NAMES[seat]} (practice)`, '-c', `user.email=${seat}@practice.invalid`];
  }

  head = (cwd: string): string => this.git(cwd, 'rev-parse', 'HEAD');

  commit(cwd: string, seat: Seat, message: string): string {
    this.git(cwd, 'add', '--all');
    if (this.git(cwd, 'status', '--porcelain') !== '') this.git(cwd, ...this.as(seat), 'commit', '--quiet', '-m', message);
    return this.head(cwd);
  }

  /** A worktree on its own branch. Old branches are never reset, so late work survives. */
  worktree(name: string, from: string): string {
    const path = join(this.dir, 'worktrees', name);
    if (!existsSync(path)) {
      this.git(this.repo, 'worktree', 'prune');
      const exists = this.git(this.repo, 'branch', '--list', name) !== '';
      this.git(this.repo, 'worktree', 'add', '--quiet', ...(exists ? [path, name] : ['-b', name, path, from]));
    }
    return path;
  }

  integrate(branch: string, from: string, revision: string, message: string): string {
    const path = this.worktree(branch, from);
    this.git(path, ...this.as('relay'), 'merge', '--quiet', '--no-ff', '-m', message, revision);
    return this.head(path);
  }

  /** A separate clone, so a check can never read a writer's uncommitted files. */
  checkout(revision: string, label: string): string {
    const path = join(this.dir, 'review', label);
    rmSync(path, { recursive: true, force: true });
    this.git(this.repo, 'clone', '--quiet', '--no-checkout', this.repo, path);
    this.git(path, 'checkout', '--quiet', '--detach', revision);
    return path;
  }

  /** Runs one program as its own process and returns exactly what happened. */
  run(cwd: string, args: string[], env: Record<string, string>) {
    const result = spawnSync(process.execPath, args, {
      cwd,
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout: 20_000,
    });
    return {
      command: `node ${args.join(' ')}`,
      exit: result.status,
      stdout: result.stdout ?? '',
      stderr: (result.stderr ?? '') + (result.error ? `\n${result.error.message}` : ''),
    };
  }

  private nextId = () => `ev${String(this.events.length + 1).padStart(2, '0')}`;

  /** Saves raw output beside the log and returns the reference an event will carry. */
  evidence(text: string): string {
    const path = join(this.dir, 'evidence', `${this.nextId()}.txt`);
    writeFileSync(path, text);
    return relative(this.dir, path).replaceAll('\\', '/');
  }

  private box = (seat: Seat, epoch: number) => join(this.dir, 'mail', seat, `assignment-${epoch}`);

  deliver(seat: Seat, epoch: number, part: number, of: number, text: string): void {
    mkdirSync(this.box(seat, epoch), { recursive: true });
    writeFileSync(join(this.box(seat, epoch), `part-${part}-of-${of}.md`), text);
  }

  /** What a seat can actually read. It never asks Relay what was sent. */
  received(seat: Seat, epoch: number): { part: number; text: string }[] {
    const box = this.box(seat, epoch);
    if (!existsSync(box)) return [];
    return readdirSync(box)
      .flatMap((name) => {
        const part = /^part-(\d+)-of-\d+\.md$/.exec(name)?.[1];
        return part ? [{ part: Number(part), text: readFileSync(join(box, name), 'utf8') }] : [];
      })
      .sort((a, b) => a.part - b.part);
  }
}
