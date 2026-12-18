/**
 * The four-seat practice factory.
 *
 * There is no script of outcomes. After every event the decision engine is asked what is
 * still unmet, and the seat responsible for the first unmet condition acts. A seat only
 * records what it read, built or observed, and the loop ends when Relay can close the
 * run or has to stop it.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { shipped } from '../src/paths.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authorsUnderReview, shortRevision } from '../src/domain/decision.ts';
import type { Reason } from '../src/domain/decision.ts';
import { targetOf } from '../src/domain/ledger.ts';
import type { ScopeLedger } from '../src/domain/ledger.ts';
import { reduce } from '../src/domain/reduce.ts';
import type { State } from '../src/domain/reduce.ts';
import { SEAT_NAMES } from '../src/domain/schema.ts';
import type { CheckEvent, Mode4Event, RecordingMeta, Seat } from '../src/domain/schema.ts';
import { Workspace } from './workspace.ts';
import { commandWriter, scriptedWriter } from './writers.ts';
import type { ScriptedStep, Writer } from './writers.ts';

interface Task {
  title: string;
  question: string;
  scene?: RecordingMeta['scene'];
  scope: string;
  specId: string;
  /** Why a section is not binding. Relay may only leave out sections listed here. */
  exclusions: Record<string, string>;
  start: string[];
  homeVariable: string;
}
interface Probe {
  clause: string;
  method: string;
  steps: string[][];
  expected: string;
}

/** Faults are injected by scenario. Their consequences are not. */
export interface Scenario {
  about: string;
  forge: ScriptedStep[];
  revive: ScriptedStep[];
  losePart?: { seat: Seat; part: number };
  omitClause?: string;
  lateWriter?: boolean;
}

const BLOCK = { block: 'The repair cannot be finished in this workspace. The last agreed baseline is safe to continue from.' };
export const SCENARIOS: Record<string, Scenario> = {
  clean: { about: 'A good build passes first time', forge: [{ build: 'working' }], revive: [] },
  recovery: {
    about: 'Forge is blocked and Revive takes over',
    forge: [{ build: 'forgetful' }, BLOCK],
    revive: [{ build: 'working' }],
  },
  budget: {
    about: 'Two repairs and the replacement all fail',
    forge: [{ build: 'forgetful' }, { build: 'forgetful' }, { build: 'forgetful' }],
    revive: [{ build: 'forgetful' }],
  },
  'lost-part': {
    about: 'One part of the handoff never arrives',
    forge: [{ build: 'working' }],
    revive: [],
    losePart: { seat: 'forge', part: 2 },
  },
  'omitted-clause': {
    about: 'Relay leaves a requirement out of the clause list',
    forge: [{ build: 'working' }],
    revive: [],
    omitClause: 'R07',
  },
  'late-writer': {
    about: 'Forge submits work after losing the assignment',
    forge: [{ build: 'forgetful' }, BLOCK, { build: 'working' }],
    revive: [{ build: 'working' }],
    lateWriter: true,
  },
};

export interface FactoryOptions {
  /** Where the run is kept. */
  dir: string;
  scenario?: string;
  task?: string;
  resume?: boolean;
  /** Replaces a scripted writer with a program of your choice. */
  commands?: Partial<Record<'forge' | 'revive', string>>;
  writerTimeoutMs?: number;
  /** Stops early, as a crash would. The run can be resumed. */
  stopAfter?: number;
  onEvent?: (event: Mode4Event) => void;
  warn?: (message: string) => void;
}

const PARTS = 3;
const TARGET_FILE = 'garden.mjs';
const REVIEWERS: Seat[] = ['forge', 'redteam', 'revive'];
const MAX_EVENTS = 200;

export function runFactory(options: FactoryOptions): { workspace: Workspace; state: State } {
  const task = options.resume ? undefined : (options.task ?? 'garden');
  const scenarioName = options.scenario ?? 'recovery';
  const workspace = options.resume ? Workspace.resume(options.dir, options.warn) : start(options, task as string, scenarioName);
  const factory = new Factory(workspace, options);
  return { workspace, state: factory.run() };
}

const taskFile = (task: string, name: string) => readFileSync(shipped('factory', 'tasks', task, name), 'utf8');

function start(options: FactoryOptions, taskName: string, scenario: string): Workspace {
  const about = SCENARIOS[scenario];
  if (!about) throw new Error(`Unknown scenario "${scenario}". Choose from ${Object.keys(SCENARIOS).join(', ')}`);
  const task = JSON.parse(taskFile(taskName, 'task.json')) as Task;
  const external = Object.keys(options.commands ?? {}).map((seat) => SEAT_NAMES[seat as Seat]);
  const startedAt = Date.now();
  return Workspace.create(
    options.dir,
    {
      name: `practice-${scenario}-${new Date(startedAt).toISOString().replace(/\D/g, '').slice(0, 14)}`,
      scope: task.scope,
      task: taskName,
      scenario,
      startedAt,
      meta: {
        title: task.title,
        question: task.question,
        origin: 'local-run',
        originNote:
          external.length > 0
            ? `Recorded by the local practice factory. ${external.join(' and ')} used an external command. Commits and checks are real. BAND was not involved.`
            : 'Recorded by the local practice factory. The writers are scripted. Commits and checks are real. No model or BAND room was involved.',
        ...(task.scene ? { scene: task.scene } : {}),
      },
    },
    { 'SPEC.md': taskFile(taskName, 'spec.md') },
  );
}

class Factory {
  private readonly w: Workspace;
  private readonly options: FactoryOptions;
  private readonly scenario: Scenario;
  private readonly task: Task;
  private readonly spec: string;
  private readonly review: { interpretation: string; probes: Probe[] };
  private readonly writers: Record<'forge' | 'revive', Writer>;

  constructor(workspace: Workspace, options: FactoryOptions) {
    this.w = workspace;
    this.options = options;
    const { task, scenario } = workspace.info;
    this.scenario = SCENARIOS[scenario] as Scenario;
    this.task = JSON.parse(taskFile(task, 'task.json')) as Task;
    this.spec = taskFile(task, 'spec.md');
    this.review = JSON.parse(taskFile(task, 'review.json')) as typeof this.review;
    const writer = (seat: 'forge' | 'revive') => {
      const command = options.commands?.[seat];
      return command
        ? commandWriter(command, options.writerTimeoutMs ?? 15 * 60_000)
        : scriptedWriter(this.scenario[seat], (name) => taskFile(task, `builds/${name}.mjs`), TARGET_FILE);
    };
    this.writers = { forge: writer('forge'), revive: writer('revive') };
  }

  run(): State {
    let state = reduce(this.w.events);
    let acted = 0;
    while (state.recordedVerdict.verdict === 'open' && acted < (this.options.stopAfter ?? Number.POSITIVE_INFINITY)) {
      const before = this.w.events.length;
      if (before >= MAX_EVENTS) throw new Error('The run did not settle. This is a fault in the factory, not a result');
      this.step(state);
      this.w.events.slice(before).forEach((event) => this.options.onEvent?.(event));
      if (this.w.events.length === before) throw new Error(`No seat could act on: ${state.reasons[0]?.message ?? 'nothing'}`);
      acted += 1;
      state = reduce(this.w.events);
    }
    return state;
  }

  private step(state: State): void {
    const reason = state.reasons[0];
    if (!reason) return this.close(state);
    if (reason.level === 'blocked') return this.stop(state);
    const scope = state.ledger.scopes.get(this.task.scope);
    if (reason.code === 'no-scope') return this.recordScope(this.scenario.omitClause ? [this.scenario.omitClause] : []);
    if (!scope) throw new Error('The scope is missing from the ledger');

    switch (reason.code) {
      case 'no-assignment':
      case 'stale-assignment':
        return this.handOff(scope, state, reason.code === 'no-assignment');
      case 'missing-parts':
        return this.sendAgain(scope, reason);
      case 'missing-ack':
        return this.acknowledge(scope, reason.target as Seat);
      case 'coverage-pending':
        return this.reviewCoverage();
      case 'coverage-discrepancy':
        return this.recordScope([]);
      case 'missing-expectation':
        return this.recordExpectations();
      case 'transfer-due':
        return this.transfer(scope, reason);
      case 'no-baseline':
        return this.stopWith(state, [reason.message]);
      case 'no-candidate':
        if (!scope.checkpoints.some((item) => item.epoch === scope.epoch) && scope.transfers.length === 0) return this.checkpoint(scope);
        return this.write(scope, state);
      case 'check-failed': {
        // A newer submission may already be waiting for Relay.
        const waiting = scope.submissions.findLast((item) => item.epoch === scope.epoch);
        const integrated = scope.integration?.seq ?? 0;
        const submitted = this.w.events.find((event) => event.id === waiting?.eventId);
        if (submitted && submitted.seq > integrated) return this.integrate(scope);
        return this.write(scope, state);
      }
      case 'not-integrated':
        return this.integrate(scope);
      case 'check-pending':
        if (this.scenario.lateWriter && scope.transfers.length > 0 && !this.hasLateWork(scope)) return this.submitLate(scope);
        return this.check(scope, state, reason);
      default:
        // Anything else means the record itself is unsound, so stop and say why.
        return this.stopWith(state, state.reasons.map((item) => item.message));
    }
  }

  // Relay ---------------------------------------------------------------------------

  /** Relay reads section headings. A heading that names a clause ID is binding. */
  private recordScope(omit: string[]) {
    const sections = [...this.spec.matchAll(/^## (.+?)(?: \(([A-Z]\d+)\))?\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)].map((match) => ({
      name: match[1] as string,
      id: match[2],
      text: (match[3] as string).trim().replace(/\s+/g, ' '),
    }));
    const binding = sections.filter((item) => item.id !== undefined && !omit.includes(item.id));
    this.w.append({
      kind: 'scope',
      actor: 'relay',
      specId: this.task.specId,
      sections: sections.map((item) => item.name),
      clauses: binding.map((item) => ({ id: item.id as string, text: item.text, span: item.name })),
      exclusions: sections
        .filter((item) => !binding.includes(item))
        .flatMap((item) => {
          const rationale = this.task.exclusions[item.name] ?? (omit.length > 0 ? 'Read as background by Relay' : undefined);
          return rationale ? [{ span: item.name, rationale }] : [];
        }),
      requiredChecks: ['clean-start', 'cumulative'],
    });
  }

  private handoffParts(scope: ScopeLedger, owner: Seat, epoch: number, state: State): string[] {
    const clauses = scope.spec?.clauses.map((clause) => clause.id).join(', ') ?? '';
    const task = [
      `# Assignment ${epoch}`,
      `Owner: ${SEAT_NAMES[owner]}`,
      `Clauses: ${clauses}`,
      `Build the game in ${TARGET_FILE} in your own worktree. Use only Node built-in modules.`,
      ...this.rejections(state).map((check) => this.rejectionText(check)),
    ].join('\n\n');
    const half = this.spec.indexOf('## ', Math.floor(this.spec.length / 2));
    return [task, this.spec.slice(0, half), this.spec.slice(half)];
  }

  private handOff(scope: ScopeLedger, state: State, fresh: boolean) {
    const owner = scope.owner ?? 'forge';
    const epoch = scope.epoch || 1;
    const parts = this.handoffParts(scope, owner, epoch, state);
    const lost = this.scenario.losePart;
    for (const seat of REVIEWERS)
      parts.forEach((text, index) => {
        const isLost = fresh && epoch === 1 && lost?.seat === seat && lost.part === index + 1;
        if (!isLost) this.w.deliver(seat, epoch, index + 1, PARTS, text);
      });
    this.w.append({ kind: 'assignment', actor: 'relay', ...this.envelope(scope, owner, epoch, [1, 2, 3]), recipients: REVIEWERS });
  }

  private sendAgain(scope: ScopeLedger, reason: Reason) {
    const seat = reason.target as Seat;
    const owner = scope.owner as Seat;
    const have = new Set(this.w.received(seat, scope.epoch).map((item) => item.part));
    const missing = [1, 2, 3].filter((part) => !have.has(part));
    const texts = this.handoffParts(scope, owner, scope.epoch, reduce(this.w.events));
    for (const part of missing) this.w.deliver(seat, scope.epoch, part, PARTS, texts[part - 1] as string);
    this.w.append({
      kind: 'assignment',
      actor: 'relay',
      ...this.envelope(scope, owner, scope.epoch, missing),
      recipients: [seat],
      title: `Part ${missing.join(', ')} sent again`,
      excerpt: `${reason.message}. Relay sent it again.`,
    });
  }

  private envelope(scope: ScopeLedger, owner: Seat, epoch: number, parts: number[]) {
    return {
      specId: this.task.specId,
      epoch,
      owner,
      partCount: PARTS,
      parts,
      clauses: scope.spec?.clauses.map((clause) => clause.id) ?? [],
      baseRevision: this.baseline(scope),
    };
  }

  private baseline = (scope: ScopeLedger): string =>
    scope.checkpoints.findLast((item) => item.revision !== null)?.revision ?? this.w.git(this.w.repo, 'rev-parse', 'main');

  private checkpoint(scope: ScopeLedger) {
    this.w.append({
      kind: 'checkpoint',
      actor: 'relay',
      epoch: scope.epoch,
      revision: this.baseline(scope),
      completed: ['Baseline committed', 'Handoff acknowledged'],
      remaining: scope.spec?.clauses.map((clause) => clause.id) ?? [],
      reason: 'Every seat acknowledged the handoff against this baseline.',
    });
  }

  private integrate(scope: ScopeLedger) {
    const submission = scope.submissions.findLast((item) => item.epoch === scope.epoch);
    if (!submission || !scope.owner) throw new Error('There is nothing to integrate');
    const revision = this.w.integrate(
      `integration-${scope.epoch}`,
      this.baseline(scope),
      submission.revision,
      `Integrate ${shortRevision(submission.revision)} from ${SEAT_NAMES[scope.owner]}`,
    );
    this.w.append({
      kind: 'candidate',
      phase: 'integrated',
      actor: 'relay',
      epoch: scope.epoch,
      revision,
      authors: [scope.owner],
      clauses: scope.assignedClauses,
      title: 'Build integrated',
      excerpt: `Relay merged ${shortRevision(submission.revision)}. Earlier results do not carry over to this revision.`,
    });
  }

  private transfer(scope: ScopeLedger, reason: Reason) {
    const checkpoint = scope.checkpoints.findLast((item) => item.revision !== null);
    if (!checkpoint || !scope.owner) throw new Error('A transfer needs an owner and a checkpoint');
    this.w.append({
      kind: 'transfer',
      actor: 'relay',
      oldOwner: scope.owner,
      newOwner: 'revive',
      revokedEpoch: scope.epoch,
      nextEpoch: scope.epoch + 1,
      checkpointRef: checkpoint.id,
      reason: `${reason.message}. Revive continues from ${shortRevision(checkpoint.revision)}.`,
    });
  }

  private close(state: State) {
    this.w.append({
      kind: 'close',
      actor: 'relay',
      revision: state.revision as string,
      verdict: 'released',
      supports: state.supportingIds,
      outstanding: [],
    });
  }

  private stop = (state: State) => this.stopWith(state, state.reasons.filter((r) => r.level === 'blocked').map((r) => r.message));

  private stopWith(state: State, outstanding: string[]) {
    this.w.append({ kind: 'stop', actor: 'relay', revision: state.revision, verdict: 'blocked', supports: [], outstanding });
  }

  // Every recipient -----------------------------------------------------------------

  private acknowledge(scope: ScopeLedger, seat: Seat) {
    const parts = this.w.received(seat, scope.epoch).map((item) => item.part);
    this.w.append({
      kind: 'ack',
      actor: seat,
      ...this.envelope(scope, scope.owner as Seat, scope.epoch, parts),
      recipients: ['relay'],
      title: parts.length === PARTS ? 'Handoff acknowledged' : 'Handoff incomplete',
    });
  }

  // Writers -------------------------------------------------------------------------

  private write(scope: ScopeLedger, state: State) {
    const seat = scope.owner;
    if (seat !== 'forge' && seat !== 'revive') throw new Error('The active owner is not a writer');
    const mine = scope.submissions.filter((item) => item.epoch === scope.epoch);
    const baseline = this.baseline(scope);
    const cwd = this.w.worktree(`${seat}-${scope.epoch}`, baseline);
    const brief = [
      ...this.w.received(seat, scope.epoch).map((item) => item.text),
      ...this.rejections(state).map((check) => this.rejectionText(check)),
    ].join('\n\n');
    const result = this.writers[seat]({ cwd, attempt: mine.length + 1, brief });
    const revision = result.ok ? this.w.commit(cwd, seat, `Build ${mine.length + 1} for assignment ${scope.epoch}`) : null;
    const previous = mine.at(-1)?.revision ?? baseline;
    if (!result.ok || revision === null || revision === previous) {
      this.w.append({
        kind: 'blocker',
        actor: seat,
        epoch: scope.epoch,
        revision: baseline,
        completed: state.clauseResults.filter((item) => item.status === 'passed').map((item) => item.id),
        remaining: state.clauseResults.filter((item) => item.status !== 'passed').map((item) => item.id),
        reason: result.ok ? 'The writer finished without changing anything.' : result.reason,
      });
      return;
    }
    this.w.append({
      kind: 'candidate',
      phase: 'submitted',
      actor: seat,
      epoch: scope.epoch,
      revision,
      authors: [seat],
      clauses: scope.assignedClauses,
      excerpt: result.summary,
    });
  }

  private hasLateWork = (scope: ScopeLedger) =>
    this.w.events.some((event) => event.kind === 'candidate' && event.epoch < scope.epoch && event.seq > (scope.transfers[0]?.seq ?? 0));

  private submitLate(scope: ScopeLedger) {
    const epoch = scope.epoch - 1;
    const cwd = this.w.worktree(`forge-${epoch}`, this.baseline(scope));
    this.writers.forge({ cwd, attempt: 3, brief: '' });
    this.w.append({
      kind: 'candidate',
      phase: 'submitted',
      actor: 'forge',
      epoch,
      revision: this.w.commit(cwd, 'forge', 'Late build from a revoked assignment'),
      authors: ['forge'],
      clauses: scope.assignedClauses,
      title: 'A late build arrives',
    });
  }

  private rejections = (state: State): CheckEvent[] =>
    (state.ledger.integrations.at(-1)?.checks ?? []).filter((check) => check.result === 'fail');

  private rejectionText = (check: CheckEvent) =>
    `## Rejected: ${targetOf(check)}\n\nRevision: ${check.revision}\nReproduce: ${check.method}\nExpected: ${check.expected}\nObserved: ${check.observed}`;

  // Reviewers -----------------------------------------------------------------------

  /** RedTeam reads every clause ID in the full text, not Relay's headings or its list. */
  private reviewCoverage() {
    const text = this.w
      .received('redteam', reduce(this.w.events).activeOwners[0]?.epoch ?? 1)
      .filter((item) => item.part > 1)
      .map((item) => item.text)
      .join('');
    const found = [...new Set(text.match(/\b[A-Z]\d{2}\b/g) ?? [])];
    const listed = this.w.events.findLast((event) => event.kind === 'scope')?.clauses.map((clause) => clause.id) ?? [];
    const missing = found.filter((id) => !listed.includes(id));
    const extra = listed.filter((id) => !found.includes(id));
    const agreed = missing.length + extra.length === 0;
    const detail = agreed
      ? `RedTeam found ${found.join(', ')} in the original text, matching the clause list.`
      : `The original text and the clause list differ. Missing: ${missing.join(', ') || 'none'}. Extra: ${extra.join(', ') || 'none'}.`;
    this.w.append({
      kind: 'reconcile',
      actor: 'redteam',
      specId: this.task.specId,
      subject: 'coverage',
      outcome: agreed ? 'agreed' : 'discrepancy',
      clauses: found,
      resolves: [],
      detail,
      evidenceRef: this.w.evidence(`${detail}\n\n${text}`),
      title: agreed ? 'Clause list confirmed' : 'A clause is missing',
    });
  }

  private recordExpectations() {
    this.w.append({
      kind: 'expectation',
      actor: 'redteam',
      specId: this.task.specId,
      expectations: this.review.probes.map(({ clause, expected }) => ({ clause, expected })),
      interpretation: this.review.interpretation,
      evidenceRef: this.w.evidence(JSON.stringify(this.review, null, 2)),
    });
  }

  private check(scope: ScopeLedger, state: State, reason: Reason) {
    const revision = state.revision as string;
    const target = reason.target as string;
    const probe = this.review.probes.find((item) => item.clause === target);
    const suite = probe === undefined;
    const actor: Seat = suite && !authorsUnderReview(state.ledger).has('revive') ? 'revive' : 'redteam';
    const cwd = this.w.checkout(revision, `${shortRevision(revision)}-${target}`);
    const runs = probe ? [this.probe(cwd, probe)] : target === 'clean-start' ? [this.startUp(cwd)] : this.review.probes.map((p) => this.probe(cwd, p));
    const passed = runs.every((run) => run.passed);
    const expected = probe ? probe.expected : 'exit 0';
    const observed = probe ? (runs[0] as { observed: string }).observed : passed ? 'exit 0' : 'exit 1';
    this.w.append({
      kind: 'check',
      actor,
      epoch: scope.epoch,
      specId: this.task.specId,
      ...(suite ? { suite: target } : { clause: target }),
      revision,
      method:
        probe?.method ??
        (target === 'clean-start' ? 'Clone the revision into an empty folder and start it' : 'Repeat every clause check in one fresh clone'),
      expected,
      observed,
      result: passed ? 'pass' : 'fail',
      evidenceRef: this.w.evidence(`Revision ${revision}\n\n${runs.map((run) => run.log).join('\n')}`),
      title: `${target} ${passed ? 'passed' : 'failed'}`,
    });
  }

  private probe(cwd: string, probe: Probe) {
    const home = mkdtempSync(join(tmpdir(), 'mode4-home-'));
    try {
      const runs = probe.steps.map((step) => this.w.run(cwd, step, { [this.task.homeVariable]: home }));
      const last = runs.at(-1);
      const clean = runs.every((run) => run.exit === 0);
      const output = last?.stdout.trim() || '(no output)';
      const observed = clean ? output : `exit ${runs.find((run) => run.exit !== 0)?.exit ?? 'unknown'}`;
      return { observed, passed: clean && observed === probe.expected, log: runs.map(logOf).join('\n') };
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }

  private startUp(cwd: string) {
    const run = this.w.run(cwd, this.task.start, {});
    return { observed: `exit ${run.exit}`, passed: run.exit === 0, log: logOf(run) };
  }
}

const logOf = (run: { command: string; exit: number | null; stdout: string; stderr: string }) =>
  `$ ${run.command}\nexit ${run.exit}\n${run.stdout}${run.stderr}`;
