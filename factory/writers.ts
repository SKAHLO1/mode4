/**
 * Writers change files in a worktree. They never decide whether their work is good.
 *
 * scripted  copies a prepared build, so the protocol can be rehearsed without a model
 * command   runs any program you choose, such as a coding agent, inside the worktree
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface WriterJob {
  cwd: string;
  attempt: number;
  /** The complete handoff, plus the rejection when this is a repair. */
  brief: string;
}
export type WriterResult = { ok: true; summary: string } | { ok: false; reason: string };
export type Writer = (job: WriterJob) => WriterResult;

export interface ScriptedStep {
  /** A file in the task's builds folder. */
  build?: string;
  /** Report a blocker in place of a build. */
  block?: string;
}

export const scriptedWriter =
  (steps: readonly ScriptedStep[], readBuild: (name: string) => string, target: string): Writer =>
  ({ cwd, attempt }) => {
    const step = steps[attempt - 1];
    if (!step?.build) return { ok: false, reason: step?.block ?? 'This writer has no further repair to offer' };
    writeFileSync(join(cwd, target), `// Build ${attempt}\n${readBuild(step.build)}`);
    return { ok: true, summary: `Scripted writer applied the prepared "${step.build}" build.` };
  };

export const commandWriter =
  (command: string, timeoutMs: number): Writer =>
  ({ cwd, brief, attempt }) => {
    const result = spawnSync(command, {
      cwd,
      shell: true,
      input: brief,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, MODE4_ATTEMPT: String(attempt) },
    });
    if (result.error) return { ok: false, reason: `The writer command could not finish: ${result.error.message}` };
    if (result.status !== 0) {
      const detail = result.stderr.trim().split('\n').at(-1)?.slice(0, 300);
      return { ok: false, reason: `The writer command ended with exit code ${result.status}.${detail ? ` ${detail}` : ''}` };
    }
    return { ok: true, summary: 'The writer command finished.' };
  };
