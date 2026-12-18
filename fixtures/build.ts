/**
 * Illustrative recordings. Every one is labelled synthetic. They describe events only:
 * no expected verdict is stored, so the engine has to work each outcome out.
 */
import type { CheckEvent, Clause, Mode4Event, Recording, Seat } from '../src/domain/schema.ts';

const SCOPE = 'garden';
const SPEC = 's1';
const EVERYONE: Seat[] = ['forge', 'redteam', 'revive'];
const REVISIONS = {
  base: '51c7e0a9d2f84b36a1509cde7723f4b8065d9e12',
  a: '8bd210e47c5f90a3b6d81e2f4057c9ab13d6e870',
  b: '3a904fe01234567890abcdef01234567890abcde',
  c: 'c61f7d02ab9e45830d7f1c2be94a6508d3f7102b',
  late: 'f02e9b8d61c74a53908ebd172f6a3c4d5e0918b7',
};

const CLAUSES: Clause[] = [
  { id: 'R05', text: 'Planting a sprout shows its name in the pot.', span: 'Planting' },
  { id: 'R06', text: 'Watering a sprout adds one to its water count.', span: 'Watering' },
  { id: 'R07', text: 'A saved sprout is still in its pot after a restart.', span: 'Saving' },
];
const EXPECTED: Record<string, string> = { R05: 'Pip', R06: '1', R07: 'Pip' };
const METHODS: Record<string, string> = {
  R05: 'Plant a sprout called Pip, then read the name on the pot',
  R06: 'Water Pip once, then read the water count',
  R07: 'Restart Pocket Garden and check the saved plant name',
  'clean-start': 'Clone the revision into an empty folder and start the game',
  cumulative: 'Run every earlier check again on this revision',
};
const TITLES: Record<string, [pass: string, fail: string]> = {
  R05: ['The name appears', 'The name is missing'],
  R06: ['Watering is counted', 'Watering is not counted'],
  R07: ['Pip is back', 'An empty pot'],
  'clean-start': ['It starts cleanly', 'It does not start'],
  cumulative: ['Earlier work still holds', 'Earlier work broke'],
};

type Payload = Mode4Event extends infer E ? (E extends Mode4Event ? Omit<E, 'v' | 'run' | 'stage' | 'seq' | 'id' | 'source' | 'scope' | 'atMs'> : never) : never;

class Run {
  readonly events: Mode4Event[] = [];
  epoch = 1;
  clauses = CLAUSES;
  private seconds = 0;
  private readonly name: string;
  constructor(name: string) {
    this.name = name;
  }

  add(gap: number, payload: Payload): string {
    const seq = this.events.length + 1;
    const id = `ev${String(seq).padStart(2, '0')}`;
    this.seconds += gap;
    this.events.push({
      v: 1,
      run: this.name,
      stage: 1,
      seq,
      id,
      source: `fixture:${this.name}/${seq}`,
      scope: SCOPE,
      atMs: this.seconds * 1000,
      ...payload,
    } as Mode4Event);
    return id;
  }

  scope(clauses = CLAUSES, excerpt = 'Every section of the specification is mapped to a clause, or has a reason for leaving it out.') {
    this.clauses = clauses;
    return this.add(0, {
      kind: 'scope',
      actor: 'relay',
      specId: SPEC,
      sections: ['Background', 'Planting', 'Watering', 'Saving'],
      clauses,
      exclusions: [
        { span: 'Background', rationale: 'It sets the scene and asks for nothing' },
        ...CLAUSES.filter((clause) => !clauses.includes(clause)).map((clause) => ({
          span: clause.span,
          rationale: 'Read as background by Relay',
        })),
      ],
      requiredChecks: ['clean-start', 'cumulative'],
      title: 'Scope recorded',
      excerpt,
    });
  }

  private handoff(owner: Seat, parts: number[], partCount: number) {
    return {
      specId: SPEC,
      epoch: this.epoch,
      owner,
      recipients: EVERYONE,
      partCount,
      parts,
      clauses: this.clauses.map((clause) => clause.id),
      baseRevision: REVISIONS.base,
    };
  }

  assign(owner: Seat, recipients = EVERYONE, parts = [1, 2, 3], title = 'Handoff sent', excerpt?: string) {
    return this.add(4, {
      kind: 'assignment',
      actor: 'relay',
      ...this.handoff(owner, parts, 3),
      recipients,
      title,
      excerpt: excerpt ?? 'The complete task and specification went to every seat in three numbered parts.',
    });
  }

  ack(owner: Seat, seat: Seat, parts = [1, 2, 3]) {
    return this.add(3, {
      kind: 'ack',
      actor: seat,
      ...this.handoff(owner, parts, 3),
      recipients: ['relay'],
      title: parts.length === 3 ? 'Handoff acknowledged' : 'Handoff incomplete',
      excerpt:
        parts.length === 3
          ? `Received parts 1, 2 and 3. Assigned clauses: ${this.clauses.map((clause) => clause.id).join(', ')}.`
          : `Received parts ${parts.join(' and ')} of 3. Part 2 never arrived, so work has not started.`,
    });
  }

  confirmScope() {
    return this.add(5, {
      kind: 'reconcile',
      actor: 'redteam',
      specId: SPEC,
      subject: 'coverage',
      outcome: 'agreed',
      clauses: this.clauses.map((clause) => clause.id),
      resolves: [],
      detail: 'RedTeam read the original specification and found the same clauses.',
      evidenceRef: 'fixture:coverage-review',
      title: 'Clause list confirmed',
    });
  }

  expect(clauses = this.clauses) {
    return this.add(4, {
      kind: 'expectation',
      actor: 'redteam',
      specId: SPEC,
      expectations: clauses.map((clause) => ({ clause: clause.id, expected: EXPECTED[clause.id] as string })),
      interpretation:
        'Plant Pip, water once, save and restart. The pot should still hold Pip. This was written before any build was read.',
      evidenceRef: 'fixture:expectations',
      title: 'Expectation recorded',
    });
  }

  checkpoint() {
    return this.add(2, {
      kind: 'checkpoint',
      actor: 'relay',
      epoch: this.epoch,
      revision: REVISIONS.base,
      completed: ['Project starts', 'Handoff acknowledged'],
      remaining: this.clauses.map((clause) => clause.id),
      reason: 'Everyone agreed this baseline before work began.',
      title: 'Checkpoint saved',
    });
  }

  /** Scope, complete handoff, independent review and an agreed baseline. */
  begin(owner: Seat = 'forge') {
    this.scope();
    this.assign(owner);
    EVERYONE.forEach((seat) => this.ack(owner, seat));
    this.confirmScope();
    this.expect();
    return this.checkpoint();
  }

  build(writer: Seat, revision: string, excerpt: string, epoch = this.epoch) {
    const payload = { epoch, revision, authors: [writer], clauses: this.clauses.map((clause) => clause.id) };
    this.add(45, { kind: 'candidate', phase: 'submitted', actor: writer, ...payload, title: 'Build submitted', excerpt });
    return this.add(6, {
      kind: 'candidate',
      phase: 'integrated',
      actor: 'relay',
      ...payload,
      title: 'Build integrated',
      excerpt: 'Relay integrated the active writer’s revision. Earlier results do not carry over to it.',
    });
  }

  check(actor: Seat, target: string, revision: string, change: Partial<Pick<CheckEvent, 'observed' | 'result' | 'excerpt' | 'title'>> = {}) {
    const suite = !target.startsWith('R');
    const expected = suite ? 'exit 0' : (EXPECTED[target] as string);
    const result = change.result ?? 'pass';
    return this.add(8, {
      kind: 'check',
      actor,
      epoch: this.epoch,
      specId: SPEC,
      ...(suite ? { suite: target } : { clause: target }),
      revision,
      method: METHODS[target] as string,
      expected,
      observed: expected,
      result,
      evidenceRef: `fixture:${this.name}/${target}/${revision.slice(0, 7)}`,
      title: TITLES[target]?.[result === 'pass' ? 0 : 1] ?? target,
      ...change,
    });
  }

  /** Every check except the last one listed is independent of the writer. */
  checks(revision: string, writer: Seat, targets = ['clean-start', 'R05', 'R06', 'cumulative', 'R07']) {
    return targets.map((target) =>
      this.check(target === 'clean-start' && writer !== 'revive' ? 'revive' : 'redteam', target, revision),
    );
  }

  fail(target: string, revision: string, observed = 'Empty') {
    return this.check('redteam', target, revision, {
      observed,
      result: 'fail',
      excerpt: 'Plant Pip, save, then restart. The pot loads without Pip.',
    });
  }

  block(writer: Seat) {
    return this.add(15, {
      kind: 'blocker',
      actor: writer,
      epoch: this.epoch,
      revision: REVISIONS.base,
      completed: ['R05', 'R06'],
      remaining: ['R07'],
      reason: 'The repair cannot be finished in this workspace. The baseline and the steps to reproduce the failure are attached.',
      title: 'Writer reports a blocker',
    });
  }

  transfer(checkpointRef: string, reason = 'Forge reported a blocker. Revive continues from the agreed checkpoint.') {
    const id = this.add(15, {
      kind: 'transfer',
      actor: 'relay',
      oldOwner: 'forge',
      newOwner: 'revive',
      revokedEpoch: this.epoch,
      nextEpoch: this.epoch + 1,
      checkpointRef,
      reason,
      title: 'Ownership transferred',
    });
    this.epoch += 1;
    this.assign('revive', EVERYONE, [1, 2, 3], 'Handoff sent again', 'The full task, the specification and the failed check went to every seat.');
    EVERYONE.forEach((seat) => this.ack('revive', seat));
    return id;
  }

  close(revision: string, supports: string[]) {
    return this.add(11, {
      kind: 'close',
      actor: 'relay',
      revision,
      verdict: 'released',
      supports,
      outstanding: [],
      title: 'Release recorded',
      excerpt: 'Relay accepted this build and cited the independent results on this exact revision.',
    });
  }

  stop(revision: string | null, outstanding: string[]) {
    return this.add(10, {
      kind: 'stop',
      actor: 'relay',
      revision,
      verdict: 'blocked',
      supports: [],
      outstanding,
      title: 'Run stopped',
      excerpt: 'The recovery budget is used. Relay recorded the unresolved evidence and stopped.',
    });
  }
}

const record = (run: Run, title: string, question: string): Recording => ({
  format: 'mode4-recording',
  v: 1,
  meta: {
    title,
    question,
    origin: 'synthetic',
    originNote: 'Illustrative events written for this demonstration. No agents ran.',
    scene: { kind: 'pocket-garden', clause: 'R07' },
  },
  events: run.events,
});

const FIRST_BUILD = 'Forge planted Pip, counted the water and saved the garden. A restart has not been tested.';
const REPAIR = 'Revive restored the checkpoint in its own workspace and corrected how the garden is saved.';
const { a, b, c, late, base } = REVISIONS;

function recovery() {
  const run = new Run('garden-07');
  const checkpoint = run.begin();
  run.build('forge', a, FIRST_BUILD);
  run.checks(a, 'forge', ['clean-start', 'R05', 'R06']);
  run.fail('R07', a);
  run.block('forge');
  run.transfer(checkpoint);
  run.build('revive', b, REPAIR);
  run.close(b, run.checks(b, 'revive'));
  return record(run, 'Pocket Garden', 'Will Pip the sprout still be here after a restart?');
}

function clean() {
  const run = new Run('garden-08');
  run.begin();
  run.build('forge', b, 'Forge finished planting, watering and saving in one pass.');
  run.close(b, run.checks(b, 'forge'));
  return record(run, 'A clean run', 'Can a good build ship without any drama?');
}

function missingPart() {
  const run = new Run('garden-09');
  run.scope();
  run.assign('forge', EVERYONE, [1, 3], 'Handoff sent', 'Parts 1 and 3 were delivered. Part 2 was lost.');
  run.ack('forge', 'forge', [1, 3]);
  run.assign('forge', EVERYONE, [2], 'Part 2 sent again', 'Relay noticed the gap and sent part 2 to every seat.');
  EVERYONE.forEach((seat) => run.ack('forge', seat));
  run.confirmScope();
  run.expect();
  run.checkpoint();
  run.build('forge', b, 'Forge started only after the complete handoff arrived.');
  run.close(b, run.checks(b, 'forge'));
  return record(run, 'A lost handoff part', 'What happens when part of the task never arrives?');
}

function omittedClause() {
  const run = new Run('garden-10');
  const short = CLAUSES.slice(0, 2);
  run.scope(short, 'Relay read the saving section as background and left it out.');
  run.assign('forge');
  EVERYONE.forEach((seat) => run.ack('forge', seat));
  run.add(5, {
    kind: 'reconcile',
    actor: 'redteam',
    specId: SPEC,
    subject: 'coverage',
    outcome: 'discrepancy',
    clauses: CLAUSES.map((clause) => clause.id),
    resolves: [],
    detail: 'The saving section is binding. A sprout must survive a restart, so R07 is missing.',
    evidenceRef: 'fixture:coverage-review',
    title: 'A clause is missing',
  });
  run.build('forge', a, 'Forge built the clauses it was given.');
  run.checks(a, 'forge', ['clean-start', 'cumulative']);
  run.close(a, []);
  return record(run, 'A missing requirement', 'Who notices a requirement that nobody wrote down?');
}

function stalePass() {
  const run = new Run('garden-11');
  run.begin();
  run.build('forge', a, FIRST_BUILD);
  const passes = run.checks(a, 'forge');
  run.build('forge', b, 'Forge tidied the save code after the review. The revision changed.');
  run.close(b, passes);
  return record(run, 'An outdated approval', 'Does an old approval cover a new build?');
}

function selfReview() {
  const run = new Run('garden-12');
  const checkpoint = run.begin();
  run.build('forge', a, FIRST_BUILD);
  run.fail('R07', a);
  run.block('forge');
  run.transfer(checkpoint);
  run.build('revive', b, REPAIR);
  const passes = run.checks(b, 'revive', ['clean-start', 'R05', 'R06', 'cumulative']);
  passes.push(run.check('revive', 'R07', b, { title: 'The writer checks itself', excerpt: 'Revive ran the check on its own repair and saw Pip.' }));
  run.close(b, passes);
  return record(run, 'A writer approves itself', 'Can the author of a repair also approve it?');
}

function lateWriter() {
  const run = new Run('garden-13');
  const checkpoint = run.begin();
  run.build('forge', a, FIRST_BUILD);
  run.fail('R07', a);
  run.block('forge');
  run.transfer(checkpoint);
  run.build('revive', b, REPAIR);
  const passes = run.checks(b, 'revive');
  run.add(5, {
    kind: 'candidate',
    phase: 'submitted',
    actor: 'forge',
    epoch: 1,
    revision: late,
    authors: ['forge'],
    clauses: CLAUSES.map((clause) => clause.id),
    title: 'A late build arrives',
    excerpt: 'Forge found a fix after its assignment was revoked, and submitted it anyway.',
  });
  run.close(b, passes);
  return record(run, 'A late arrival', 'Can a revoked writer replace accepted work?');
}

function budget() {
  const run = new Run('garden-14');
  const checkpoint = run.begin();
  run.build('forge', a, FIRST_BUILD);
  run.fail('R07', a);
  run.build('forge', late, 'First repair. Forge saves the garden when the window closes.');
  run.fail('R07', late);
  run.build('forge', c, 'Second repair. Forge saves the garden every minute.');
  run.fail('R07', c);
  run.transfer(checkpoint, 'Two repairs of R07 failed. Revive continues from the agreed checkpoint.');
  run.build('revive', b, REPAIR);
  run.fail('R07', b);
  run.stop(b, ['R07 still fails after two repairs and one takeover']);
  return record(run, 'Out of attempts', 'When should a team stop trying?');
}

function conflict() {
  const run = new Run('garden-15');
  run.begin();
  run.build('forge', b, 'Forge finished planting, watering and saving in one pass.');
  const passes = run.checks(b, 'forge');
  const failure = run.fail('R07', b);
  run.add(20, {
    kind: 'reconcile',
    actor: 'redteam',
    specId: SPEC,
    subject: 'conflict',
    outcome: 'agreed',
    clauses: ['R07'],
    resolves: [passes.at(-1) as string, failure],
    detail: 'The second check read an old save folder left behind by another test. Both results are set aside.',
    evidenceRef: 'fixture:conflict-review',
    title: 'Conflict explained',
  });
  const fresh = run.check('redteam', 'R07', b, { title: 'Checked again' });
  run.close(b, [...passes.slice(0, -1), fresh]);
  return record(run, 'Two results disagree', 'Which result counts when two checks disagree?');
}

export const buildFixtures = (): Record<string, Recording> => ({
  recovery: recovery(),
  clean: clean(),
  'missing-part': missingPart(),
  'omitted-clause': omittedClause(),
  'stale-pass': stalePass(),
  'self-review': selfReview(),
  'late-writer': lateWriter(),
  budget: budget(),
  conflict: conflict(),
});

export { base as BASE_REVISION };
