import { describe, expect, it } from 'vitest';
import { buildFixtures } from '../../fixtures/build.ts';
import { explain, runStats } from '../../src/domain/explain.ts';
import { reduce } from '../../src/domain/reduce.ts';
import { parseRecording } from '../../src/domain/schema.ts';
import type { Mode4Event } from '../../src/domain/schema.ts';

const fixtures = buildFixtures();
const eventsOf = (name: string): Mode4Event[] => structuredClone(fixtures[name]?.events ?? []);
const codes = (events: Mode4Event[], cursor?: number, excluded?: string[]) =>
  reduce(events, cursor, excluded).reasons.map((reason) => reason.code);
const last = (events: Mode4Event[], kind: Mode4Event['kind']) => events.findLast((event) => event.kind === kind) as Mode4Event;
/** Every position at which the engine says Ready. */
const readyAt = (events: Mode4Event[]) =>
  events.filter((event) => reduce(events, event.seq).eligibility === 'ready').map((event) => event.seq);
const edit = <K extends Mode4Event['kind']>(
  events: Mode4Event[],
  kind: K,
  change: Partial<Extract<Mode4Event, { kind: K }>>,
) => events.map((event) => (event.kind === kind ? ({ ...event, ...change } as Mode4Event) : event));

describe('clean run', () => {
  const events = eventsOf('clean');
  it('becomes ready only when the last required check arrives', () => {
    expect(readyAt(events)).toEqual([last(events, 'check').seq, last(events, 'close').seq]);
  });
  it('has no transfer and no invented failure', () => {
    const state = reduce(events);
    expect(events.some((event) => event.kind === 'transfer' || event.kind === 'blocker')).toBe(false);
    expect(runStats(events, state, undefined)).toMatchObject({ defects: 0, recoveries: 0, spendUsd: null });
  });
  it('needs every one of its evidence events', () => {
    for (const event of events.filter((item) => item.kind === 'check' || item.kind === 'expectation' || item.kind === 'reconcile'))
      expect(reduce(events, undefined, [event.id]).eligibility, event.id).toBe('hold');
  });
});

describe('missing part', () => {
  const events = eventsOf('missing-part');
  it('holds while part 2 is missing and unlocks after it is sent and acknowledged', () => {
    const partial = events.find((event) => event.kind === 'ack') as Mode4Event;
    expect(codes(events, partial.seq)).toContain('missing-parts');
    const resent = partial.seq + 1;
    expect(codes(events, resent)).not.toContain('missing-parts');
    expect(codes(events, resent)).toContain('missing-ack');
    expect(codes(events, resent + 3)).not.toContain('missing-ack');
    expect(reduce(events).eligibility).toBe('ready');
  });
  it('does not select a build that arrives before the acknowledgment', () => {
    const early = events.filter((event) => !(event.kind === 'ack' && event.actor === 'forge' && event.parts.length === 3));
    const state = reduce(early);
    expect(state.revision).toBeNull();
    expect(state.eligibility).toBe('hold');
  });
  it('does not accept an acknowledgment of a part that was never sent', () => {
    const invented = events.filter((event) => !(event.kind === 'assignment' && event.parts.length === 1));
    expect(codes(invented)).toContain('missing-parts');
    expect(reduce(invented).ledger.notes.some((note) => note.message.includes('never sent'))).toBe(true);
  });
});

describe('omitted clause', () => {
  it('holds when RedTeam finds an obligation Relay left out', () => {
    const state = reduce(eventsOf('omitted-clause'));
    expect(state.eligibility).toBe('hold');
    expect(state.reasons.find((reason) => reason.code === 'coverage-discrepancy')?.target).toBe('R07');
    expect(explain(state).unsupportedRelease).toBe(true);
  });
  it('holds when a section has neither a clause nor a reason', () => {
    const events = edit(eventsOf('clean'), 'scope', { exclusions: [] });
    expect(codes(events)).toContain('unmapped-section');
  });
  it('holds when the clause list changes after the handoff', () => {
    const events = eventsOf('clean');
    const scope = events[0] as Extract<Mode4Event, { kind: 'scope' }>;
    const widened: Mode4Event = {
      ...scope,
      seq: 500,
      id: 'late-scope',
      clauses: [...scope.clauses, { id: 'R08', text: 'New', span: 'Saving' }],
    };
    expect(codes([...events, widened])).toEqual(expect.arrayContaining(['coverage-pending', 'stale-assignment', 'missing-expectation']));
  });
});

describe('old pass', () => {
  const events = eventsOf('stale-pass');
  it('was ready on A, then holds on B until B is checked', () => {
    const replacement = last(events, 'candidate').seq;
    expect(reduce(events, replacement - 2).eligibility).toBe('ready');
    const state = reduce(events, replacement);
    expect(state.eligibility).toBe('hold');
    expect(state.clauseResults.every((result) => result.status === 'pending')).toBe(true);
  });
  it('keeps the unsupported release visible', () => {
    const state = reduce(events);
    expect(state.recordedVerdict.verdict).toBe('released');
    expect(explain(state).unsupportedRelease).toBe(true);
  });
  it('needs new checks even when the build returns to an earlier revision', () => {
    const first = events.find((event) => event.kind === 'candidate') as Extract<Mode4Event, { kind: 'candidate' }>;
    const back: Mode4Event = { ...first, seq: 900, id: 'back', actor: 'relay', phase: 'integrated' };
    expect(reduce([...events, back]).eligibility).toBe('hold');
  });
});

describe('self-review', () => {
  it('does not let the author of a replacement approve it', () => {
    const state = reduce(eventsOf('self-review'));
    expect(state.eligibility).toBe('hold');
    expect(state.reasons.map((reason) => [reason.code, reason.target])).toEqual([['check-unsupported', 'R07']]);
  });
  it('does not accept approval from Relay or Forge', () => {
    for (const actor of ['relay', 'forge'] as const) {
      const events = eventsOf('clean');
      const index = events.indexOf(last(events, 'check'));
      events[index] = { ...(events[index] as Mode4Event), actor };
      expect(reduce(events).eligibility, actor).toBe('hold');
    }
  });
});

describe('late writer', () => {
  it('keeps the selected revision when a revoked assignment submits work', () => {
    const events = eventsOf('late-writer');
    const late = last(events, 'candidate');
    const state = reduce(events);
    expect(state.revision).toBe(reduce(events, late.seq - 1).revision);
    expect(state.eligibility).toBe('ready');
    expect(state.ledger.notes.some((note) => note.eventId === late.id)).toBe(true);
  });
  it('does not let Relay integrate a revoked assignment', () => {
    const events = eventsOf('late-writer');
    const late = last(events, 'candidate') as Extract<Mode4Event, { kind: 'candidate' }>;
    const state = reduce([...events, { ...late, id: 'sneak', seq: 900, actor: 'relay', phase: 'integrated' }]);
    expect(state.revision).not.toBe(late.revision);
  });
});

describe('recovery budget', () => {
  const events = eventsOf('budget');
  const transfer = last(events, 'transfer');
  it('requires a transfer only after two failed repairs', () => {
    const failures = events.filter((event) => event.kind === 'check' && event.result === 'fail');
    expect(codes(events, failures[1]?.seq)).not.toContain('transfer-due');
    expect(codes(events, failures[2]?.seq)).toContain('transfer-due');
    expect(codes(events, transfer.seq)).not.toContain('transfer-due');
  });
  it('is blocked as soon as the replacement fails, before Relay stops the run', () => {
    const state = reduce(events, last(events, 'check').seq);
    expect(state.eligibility).toBe('blocked');
    expect(state.reasons[0]?.code).toBe('recovery-exhausted');
    expect(reduce(events).recordedVerdict.verdict).toBe('blocked');
  });
  it('rejects a transfer without cause, with a skipped number, or to the reviewer', () => {
    const good = eventsOf('recovery');
    const cases: [string, Mode4Event[]][] = [
      ['no cause', good.filter((event) => event.kind !== 'blocker')],
      ['skipped number', edit(good, 'transfer', { nextEpoch: 3 })],
      ['reviewer', edit(good, 'transfer', { newOwner: 'redteam' })],
      ['no checkpoint', edit(good, 'checkpoint', { revision: null })],
    ];
    for (const [name, list] of cases) {
      expect(codes(list), name).toContain('invalid-transfer');
      expect(reduce(list).eligibility, name).not.toBe('ready');
    }
  });
  it('stays blocked when a later build passes', () => {
    const recovery = eventsOf('recovery');
    const start = last(events, 'check').seq;
    const replay = recovery
      .filter((event) => event.kind === 'check' && event.epoch === 2)
      .map((event, index) => ({ ...event, run: events[0]?.run ?? '', seq: 700 + index, id: `again-${index}` }) as Mode4Event);
    expect(reduce([...events.filter((event) => event.seq <= start), ...replay]).eligibility).toBe('blocked');
  });
});

describe('conflicting evidence', () => {
  const events = eventsOf('conflict');
  it('stays open until it is explained and checked again', () => {
    const explained = events.findLast((event) => event.kind === 'reconcile') as Mode4Event;
    expect(codes(events, explained.seq - 1)).toEqual(['check-conflict']);
    expect(codes(events, explained.seq)).toEqual(['check-pending']);
    expect(reduce(events).eligibility).toBe('ready');
  });
});

describe('missing proof', () => {
  const events = eventsOf('recovery');
  const final = last(events, 'check');
  it('shows the recorded release beside a simulated hold, and restores exactly', () => {
    const before = JSON.stringify(events);
    const original = reduce(events);
    const simulated = reduce(events, undefined, [final.id]);
    expect(original.eligibility).toBe('ready');
    expect(simulated.eligibility).toBe('hold');
    expect(simulated.recordedVerdict).toEqual(original.recordedVerdict);
    expect(simulated.reasons[0]?.message).toContain('excluded');
    expect(reduce(events, undefined, [])).toEqual(original);
    expect(JSON.stringify(events)).toBe(before);
  });
  it('cannot exclude authority or verdicts', () => {
    const others = events.filter((event) => !['check', 'expectation', 'reconcile'].includes(event.kind)).map((event) => event.id);
    expect(reduce(events, undefined, others)).toEqual(reduce(events));
  });
  it('links every supporting event to its source', () => {
    const state = reduce(events);
    expect(Object.keys(state.sourceRefs)).toEqual(state.supportingIds);
    expect(Object.values(state.sourceRefs).every((source) => source.startsWith('fixture:'))).toBe(true);
  });
});

describe('replay', () => {
  it('never uses an event beyond the cursor', () => {
    for (const name of Object.keys(fixtures)) {
      const events = eventsOf(name);
      for (const event of events)
        expect(reduce(events, event.seq), `${name} at ${event.id}`).toEqual(reduce(events.filter((item) => item.seq <= event.seq)));
    }
  });
  it('does not depend on the order of the file', () => {
    const events = eventsOf('recovery');
    expect(reduce(events.toReversed())).toEqual(reduce(events));
  });
  it('holds with no events', () => {
    expect(reduce([]).reasons.map((reason) => reason.code)).toEqual(['no-scope']);
  });
});

describe('no false Ready', () => {
  it('removing any single event from a ready run never leaves it ready, except recorded history', () => {
    // These do not carry release evidence: the verdict itself, the saved baseline that a
    // clean run never uses, and the writer's submission, whose absence is noted instead.
    const history = (event: Mode4Event) =>
      event.kind === 'close' || event.kind === 'checkpoint' || (event.kind === 'candidate' && event.phase === 'submitted');
    const events = eventsOf('clean');
    const tolerated = events.filter((event) => reduce(events.filter((item) => item !== event)).eligibility === 'ready');
    expect(tolerated.every(history)).toBe(true);
  });
  it.each([
    ['observed does not match expected', { observed: 'Something else' }],
    ['expected differs from the recorded expectation', { expected: 'Moss', observed: 'Moss' }],
    ['another specification', { specId: 's0' }],
    ['another assignment', { epoch: 7 }],
    ['another revision', { revision: 'a'.repeat(40) }],
  ])('rejects a pass with %s', (_name, change) => {
    const events = eventsOf('clean');
    const index = events.indexOf(last(events, 'check'));
    events[index] = { ...events[index], ...change } as Mode4Event;
    expect(reduce(events).eligibility).toBe('hold');
  });
  it('rejects an expectation written after the check', () => {
    const events = eventsOf('clean').map((event) => (event.kind === 'expectation' ? { ...event, seq: 800 } : event));
    expect(codes(events)).toContain('check-unsupported');
  });
  it('holds an empty scope, a missing suite and a scope without sections', () => {
    expect(codes(edit(eventsOf('clean'), 'scope', { clauses: [] }))).toContain('empty-scope');
    expect(codes(edit(eventsOf('clean'), 'scope', { requiredChecks: ['cumulative'] }))).toContain('missing-suite');
    expect(codes(edit(eventsOf('clean'), 'scope', { sections: [] }))).toContain('unmapped-section');
  });
  it('holds on conflicting copies, shared positions, missing references and mixed runs', () => {
    const events = eventsOf('clean');
    const check = last(events, 'check') as Extract<Mode4Event, { kind: 'check' }>;
    expect(codes([...events, { ...check, observed: 'Moss' }])).toContain('conflicting-duplicate');
    expect(codes([...events, { ...check, id: 'twin' }])).toContain('ambiguous-order');
    expect(codes(edit(events, 'close', { supports: ['nowhere'] }))).toContain('missing-reference');
    expect(codes([...events, { ...check, id: 'other', seq: 900, stage: 2 }])).toContain('mixed-runs');
  });
  it('treats an identical copy as the same event', () => {
    const events = eventsOf('clean');
    const copy = Object.fromEntries(Object.entries(last(events, 'check')).reverse()) as unknown as Mode4Event;
    expect(reduce([...events, copy])).toEqual(reduce(events));
  });
  it('ignores authority claimed by another seat', () => {
    const events = eventsOf('recovery');
    const forged = events.map((event) => (event.kind === 'transfer' ? { ...event, actor: 'forge' as const } : event));
    expect(reduce(forged).activeOwners[0]?.owner).toBe('forge');
    expect(reduce(forged).eligibility).not.toBe('ready');
    expect(reduce(edit(eventsOf('clean'), 'close', { actor: 'forge' })).recordedVerdict.verdict).toBe('open');
  });
});

describe('several scopes', () => {
  it('needs every scope verified on the integrated revision', () => {
    const garden = eventsOf('clean').filter((event) => event.kind !== 'close');
    const shed = garden.map((event) => ({ ...event, scope: 'shed', seq: event.seq + 100, id: `shed-${event.id}` }) as Mode4Event);
    // The shed integration replaces the garden candidate, so the garden needs checking again.
    const state = reduce([...garden, ...shed]);
    expect(state.eligibility).toBe('hold');
    expect(state.reasons.every((reason) => reason.scope === 'garden' && reason.code === 'check-pending')).toBe(true);
    const again = garden
      .filter((event) => event.kind === 'check')
      .map((event) => ({ ...event, seq: event.seq + 300, id: `again-${event.id}` }) as Mode4Event);
    expect(reduce([...garden, ...shed, ...again]).eligibility).toBe('ready');
  });
});

describe('fixture files', () => {
  it('match the builder and pass import validation', async () => {
    for (const [name, recording] of Object.entries(fixtures)) {
      const file = (await import(`../../fixtures/${name}.json`)).default as unknown;
      expect(file, `${name} is out of date. Run npm run fixtures`).toEqual(recording);
      expect(parseRecording(file)).toEqual(recording);
      expect(recording.meta.origin).toBe('synthetic');
    }
  });
  it('compares runs without turning unknown values into zero', () => {
    const events = eventsOf('recovery');
    const stats = runStats(events, reduce(events), undefined);
    expect(stats).toMatchObject({ defects: 1, recoveries: 1, spendUsd: null });
    const { atMs: _unused, ...untimed } = events[3] as Mode4Event;
    expect(runStats([...events.slice(0, 3), untimed as Mode4Event], reduce([]), 0).elapsedMs).toBeNull();
  });
});
