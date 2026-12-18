import { describe, expect, it } from 'vitest';
import clean from '../../fixtures/clean.json';
import { bundledTracks, toTracks } from '../../src/adapters/fixture.ts';
import { MAX_IMPORT_BYTES, importFile, importText } from '../../src/adapters/room.ts';
import { reduce } from '../../src/domain/reduce.ts';
import { RecordingError, parseRecording } from '../../src/domain/schema.ts';

type Loose = Record<string, unknown>;
const copy = () => structuredClone(clean) as unknown as { meta: Loose; events: Loose[] };
const failure = (value: unknown): RecordingError => {
  try {
    parseRecording(value);
  } catch (error) {
    return error as RecordingError;
  }
  throw new Error('expected the recording to be rejected');
};

describe('import validation', () => {
  it.each<[string, (event: Loose) => unknown, string]>([
    ['missing order', (e) => delete e.seq, 'events[0].seq'],
    ['an unknown kind', (e) => (e.kind = 'approve'), 'events[0].kind'],
    ['an unknown version', (e) => (e.v = 2), 'events[0].v'],
    ['an unknown seat', (e) => (e.actor = 'human'), 'events[0].actor'],
    ['a negative stage', (e) => (e.stage = -1), 'events[0].stage'],
    ['a fractional position', (e) => (e.seq = 1.5), 'events[0].seq'],
    ['a time written as text', (e) => (e.atMs = 'soon'), 'events[0].atMs'],
  ])('rejects %s and says where', (_name, change, path) => {
    const value = copy();
    change(value.events[0] as Loose);
    expect(failure(value).issues.map((issue) => issue.path)).toContain(path);
  });

  it('rejects a shortened revision and a check without one clear target', () => {
    const value = copy();
    const check = value.events.find((event) => event.kind === 'check') as Loose;
    Object.assign(check, { revision: '3a904fe', clause: 'R05', suite: 'clean-start' });
    expect(failure(value).issues).toHaveLength(2);
  });

  it('rejects empty lists, other objects and other versions', () => {
    const others = [[], {}, null, 'text', { format: 'mode4-recording', v: 1, events: [] }, { format: 'mode4-recording', v: 9 }];
    for (const value of others) expect(failure(value)).toBeInstanceOf(RecordingError);
  });

  it('loads an empty scope but never calls it ready', () => {
    const value = copy();
    (value.events[0] as Loose).clauses = [];
    expect(reduce(parseRecording(value).events).eligibility).toBe('hold');
  });

  it('accepts a bare list and does not guess where it came from', () => {
    expect(parseRecording(copy().events, 'run').meta).toEqual({ title: 'run', origin: 'unknown' });
  });

  it('copies known fields only', () => {
    const text = JSON.stringify(copy()).replace('"v":1,"run"', '"__proto__":{"polluted":true},"extra":1,"v":1,"run"');
    const event = parseRecording(JSON.parse(text)).events[0] as unknown as Loose;
    expect(event.extra).toBeUndefined();
    expect(event.polluted).toBeUndefined();
  });

  it('explains broken JSON and BAND downloads', () => {
    expect(() => importText('{"a":', 'x.json')).toThrow(/not valid JSON/);
    const band = JSON.stringify({ exportedAt: '', filters: {}, messages: [], room: {}, scope: 'full' });
    expect(() => importText(band, 'room.json')).toThrow(/BAND room download/);
  });

  it('enforces the size limit and rejects empty and binary files', async () => {
    await expect(importFile(new File([new Uint8Array(MAX_IMPORT_BYTES + 1)], 'big.json'))).rejects.toThrow(/limit is 10 MB/);
    await expect(importFile(new File([], 'none.json'))).rejects.toThrow(/empty/);
    await expect(importFile(new File([new Uint8Array([255, 254, 0, 1])], 'bin.json'))).rejects.toThrow(/as text/);
  });

  it('separates stages, each with its own revisions', () => {
    const value = copy();
    const second = value.events.map((event) => ({ ...event, stage: 2 }));
    const tracks = toTracks(parseRecording([...second, ...value.events]), 'x', true);
    expect(tracks.map((track) => track.stage)).toEqual([1, 2]);
    expect(tracks.every((track) => reduce(track.events).eligibility === 'ready')).toBe(true);
  });
});

it('labels every bundled recording', () => {
  const local = bundledTracks.filter((track) => track.meta.origin === 'local-run').map((track) => track.id);
  expect(local).toEqual(['local-recovery-0']);
  expect(bundledTracks.every((track) => track.meta.origin !== 'unknown' && track.meta.originNote)).toBe(true);
});
