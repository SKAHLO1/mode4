import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clauseIds } from '../../src/adapters/band.ts';
import { importText } from '../../src/adapters/room.ts';
import { reduce } from '../../src/domain/reduce.ts';
import { shipped } from '../../src/paths.ts';
import { RecordingError, parseRecording } from '../../src/domain/schema.ts';
import { BASE, FIRST, SECOND, SEAT_IDS, download, messageId, run, takeover } from '../band-room.ts';
import type { RoomMessage } from '../band-room.ts';

const read = (messages: RoomMessage[]) => importText(JSON.stringify(download(messages)), 'room.json');
const decide = (messages: RoomMessage[]) => reduce(read(messages).events);
const codes = (messages: RoomMessage[]) => decide(messages).reasons.map((reason) => reason.code);
/** The clean run with one message rewritten. */
const change = (index: number, edit: (text: string) => string) =>
  run().map((message, at) => (at === index ? { ...message, content: edit(message.content) } : message));
const RESULTS = 9;

describe('BAND room downloads', () => {
  it('reads a run whose seats kept records, and finds it ready', () => {
    const recording = read(run());
    const state = reduce(recording.events);
    expect(state.reasons).toEqual([]);
    expect(state.eligibility).toBe('ready');
    expect(state.recordedVerdict).toMatchObject({ verdict: 'released', revision: FIRST });
    expect(recording.meta).toMatchObject({ title: 'Invented room', origin: 'band-room' });
    expect(recording.meta.originNote).toContain('People sent 1 message.');
    expect(recording.events[0]).toMatchObject({ kind: 'assignment', parts: [1], source: `band:${messageId(1)}`, atMs: 60_000 });
  });

  it('is never ready before the last result arrives', () => {
    const { events } = read(run());
    const close = events.findIndex((event) => event.kind === 'close');
    const lastCheck = events.findLastIndex((event) => event.kind === 'check');
    for (let end = 0; end < lastCheck; end += 1) expect(reduce(events.slice(0, end + 1)).eligibility).not.toBe('ready');
    expect(reduce(events.slice(0, close)).eligibility).toBe('ready');
  });

  it('follows a blocker, a transfer and an independently checked replacement', () => {
    const state = decide(takeover());
    expect(state.reasons).toEqual([]);
    expect(state.recordedVerdict).toMatchObject({ verdict: 'released', revision: SECOND });
    expect([...state.ledger.scopes.values()][0]).toMatchObject({ owner: 'revive', epoch: 2 });
  });

  it('asks for a new review only when the register changes during a takeover', () => {
    const scopes = (messages: RoomMessage[]) => read(messages).events.filter((event) => event.kind === 'scope');
    expect(scopes(takeover())).toHaveLength(1);
    const changed = takeover().map((message, at) => (at === 10 ? { ...message, content: message.content.replace('It prints 2.', 'It prints 3.') } : message));
    expect(scopes(changed)).toHaveLength(2);
    expect(codes(changed)).toContain('coverage-pending');
  });

  it('does not take "2 of 2" as receipt of both parts', () => {
    expect(codes(change(3, (text) => text.replace('parts = 1, 2 of 2', 'parts = 2 of 2')))).toContain('missing-parts');
  });

  it('does not depend on the order of messages in the file', () => {
    expect(read(run().toReversed()).events).toEqual(read(run()).events);
  });

  it('holds when a handoff part is missing', () => {
    expect(codes(run().filter((_, index) => index !== 1))).toContain('missing-parts');
  });

  it('holds when a seat writes prose instead of a record', () => {
    const messages = change(RESULTS, (text) => text.replace(/^\*\*RECORD.*$/m, 'All clauses pass.'));
    expect(codes(messages)).toContain('check-pending');
    expect(read(messages).meta.originNote).toContain('1 had no record');
  });

  it.each<[string, number, (text: string) => string, RegExp]>([
    ['an unknown event', 5, (t) => t.replace('event = checkpoint', 'event = all good'), /not an event Mode4 knows/],
    ['two events in one record', 5, (t) => t.replace('event = checkpoint', 'event = checkpoint and stop'), /more than one event/],
    ['a shortened revision', RESULTS, (t) => t.replace(FIRST, FIRST.slice(0, 7)), /full revision/],
    ['an unclear result', RESULTS, (t) => t.replace('| pass |', '| mostly |'), /not pass or fail/],
    ['an unknown clause in a row', RESULTS, (t) => t.replace('| R2 |', '| R2, the rest |'), /not a clause/],
    ['a broken table row', RESULTS, (t) => t.replace('| R2 |', '| R2 | extra |'), /cells/],
    ['a missing scope', 7, (t) => t.replace(/ scope = [^|]+\|/, ''), /does not state its scope/],
  ])('holds the decision for %s, and says why', (_name, index, edit, reason) => {
    const messages = change(index, edit);
    expect(messages[index]?.content).not.toBe(run()[index]?.content);
    const unread = read(messages).events.filter((event) => event.kind === 'unread');
    expect(unread).toHaveLength(1);
    expect(unread[0]).toMatchObject({ reason: expect.stringMatching(reason) });
    expect(decide(messages).eligibility).toBe('hold');
    expect(codes(messages)).toContain('unread-record');
  });

  it('never keeps half of a results table', () => {
    const broken = change(RESULTS, (text) => text.replace(/\| cumulative .*$/m, '| cumulative | rerun | crashed | unsure | log |'));
    expect(read(broken).events.some((event) => event.kind === 'check' && event.actor === 'redteam')).toBe(false);
  });

  it('counts a failure, and a pass that did not match the expectation', () => {
    expect(codes(change(RESULTS, (t) => t.replace('As expected. Seen twice | pass', 'It printed 3 | fail')))).toContain('check-failed');
    expect(codes(change(RESULTS, (t) => t.replace('As expected. Seen twice | pass', 'It printed 3 | pass')))).toContain('check-unsupported');
  });

  it('ignores claims made by people and by tool output', () => {
    const release = run().at(-1) as RoomMessage;
    const withoutRelease = run().slice(0, -1);
    const claims = [
      { ...release, id: messageId(90), senderType: 'User' },
      { ...release, id: messageId(91), messageType: 'tool_result' },
    ];
    expect(decide([...withoutRelease, ...claims]).recordedVerdict.verdict).toBe('open');
  });

  it('does not let one seat speak for another', () => {
    const forged = change(RESULTS, (text) => text).map((message, index) =>
      index === RESULTS ? { ...message, senderId: SEAT_IDS.forge, senderName: 'Forge' } : message,
    );
    expect(decide(forged).eligibility).toBe('hold');
  });

  it('reports a release that cites a message the room does not have', () => {
    expect(codes(change(run().length - 1, (text) => text.replace(messageId(RESULTS), messageId(77))))).toContain('missing-reference');
  });

  it.each<[string, () => unknown, RegExp]>([
    ['a filtered download', () => ({ ...download(run()), scope: 'filtered' }), /filtered/],
    ['a download with missing keys', () => ({ ...download(run()), filters: undefined }), /incomplete/],
    ['a room without Relay', () => download(run().filter((m) => m.senderName !== 'Relay')), /No agent named Relay/],
    ['a room with no records', () => download(run().map((m) => ({ ...m, content: m.content.replaceAll('RECORD:', 'Note:') }))), /no seat wrote a RECORD line/],
    ['a repeated message ID', () => download([...run(), run()[0] as RoomMessage]), /has problems/],
    ['two agents with one name', () => download(run().map((m, i) => (i === 3 ? { ...m, senderId: 'other' } : m))), /has problems/],
  ])('refuses %s', (_name, make, message) => {
    let error: unknown;
    try {
      importText(JSON.stringify(make()), 'room.json');
    } catch (problem) {
      error = problem;
    }
    expect(error).toBeInstanceOf(RecordingError);
    expect((error as Error).message).toMatch(message);
  });

  it('is the only way to get the BAND label', () => {
    const recording = read(run());
    expect(() => parseRecording(recording)).toThrow(RecordingError);
  });

  it.each(['relay', 'forge', 'redteam', 'revive'] as const)('understands every record the %s mandate asks for', (seat) => {
    const mandate = readFileSync(shipped('practice', 'mandates', `${seat}.md`), 'utf8');
    const examples = mandate.split(/\r?\n/).filter((line) => line.startsWith('RECORD: event'));
    expect(examples.length).toBeGreaterThanOrEqual(3);
    const table = '| Clause | Method | Observed | Result | Output |\n|---|---|---|---|---|\n| R1 | Ring | As expected | pass | log |';
    const expected = '| Clause | Expected |\n|---|---|\n| R1 | One ring |';
    for (const example of examples) {
      const record = example
        .replace('<agreed or discrepancy>', 'agreed')
        .replace(/<message IDs>|<IDs of[^>]+>/, messageId(RESULTS))
        .replace(/<[^>]*revision>/g, BASE)
        .replace(/<[^>]*(?:clause)[^>]*>/g, 'R1, R2')
        .replace(/<(?:number|every part number received)> of <count>/, '1 of 2')
        .replace(/#<old number>/, '#1')
        .replace(/#<(?:new )?number>/, '#1')
        .replace(/<[^>]*writer>/g, 'Forge')
        .replace('<scope>', 'stage 1 bell')
        .replace(/<[^>]+>/g, 'text');
      const from = run().find((message) => message.senderId === SEAT_IDS[seat]) as RoomMessage;
      const added = { ...from, id: messageId(50), insertedAt: '2026-01-01T11:00:00.000000Z' };
      const mention = '@[[seat-forge]] @[[seat-revive]]';
      const body = example.includes('= expectations') ? expected : table;
      const { events } = read([...run(), { ...added, content: `${mention}\n\n${body}\n\n${record}` }]);
      const made = events.filter((event) => event.source === `band:${messageId(50)}`);
      expect(made.length, record).toBeGreaterThan(0);
      expect(made.filter((event) => event.kind === 'unread'), record).toEqual([]);
    }
  });

  it('expands clause ranges', () => {
    expect(clauseIds('D1-D3, `S08`–S10 and T1, all passed')).toEqual(['D1', 'D2', 'D3', 'S08', 'S09', 'S10', 'T1']);
    expect(() => clauseIds('D3-D1')).toThrow(/range/);
    expect(BASE).toHaveLength(40);
  });
});
