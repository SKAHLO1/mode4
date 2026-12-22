/**
 * Mode4 event contract, version 1.
 *
 * Everything that crosses the trust boundary goes through `parseRecording`. It copies
 * known fields only, so nothing in an imported file can add behaviour to the app.
 */

export const SEATS = ['relay', 'forge', 'redteam', 'revive'] as const;
export type Seat = (typeof SEATS)[number];

export const SEAT_NAMES: Record<Seat, string> = {
  relay: 'Relay',
  forge: 'Forge',
  redteam: 'RedTeam',
  revive: 'Revive',
};

/** Suites every scope must configure. Teams may add more. */
export const REQUIRED_SUITES = ['clean-start', 'cumulative'] as const;

interface Base {
  v: 1;
  run: string;
  stage: number;
  seq: number;
  id: string;
  source: string;
  actor: Seat;
  scope: string;
  /** Elapsed time since the run began. Absent means unknown, never zero. */
  atMs?: number;
  title?: string;
  /** Plain text taken from the source message. */
  excerpt?: string;
}

export interface Clause {
  id: string;
  text: string;
  /** The specification section this clause came from. */
  span: string;
}

export interface ScopeEvent extends Base {
  kind: 'scope';
  specId: string;
  /** Every section of the current specification, so omissions can be detected. */
  sections: string[];
  clauses: Clause[];
  exclusions: { span: string; rationale: string }[];
  requiredChecks: string[];
}

interface Handoff extends Base {
  specId: string;
  epoch: number;
  owner: Seat;
  recipients: Seat[];
  partCount: number;
  parts: number[];
  clauses: string[];
  baseRevision: string;
}
export interface AssignmentEvent extends Handoff {
  kind: 'assignment';
}
export interface AckEvent extends Handoff {
  kind: 'ack';
}

export interface ExpectationEvent extends Base {
  kind: 'expectation';
  specId: string;
  expectations: { clause: string; expected: string }[];
  interpretation: string;
  evidenceRef: string;
}

export interface ReconcileEvent extends Base {
  kind: 'reconcile';
  specId: string;
  /** `coverage` compares clause lists. `conflict` settles disagreeing observations. */
  subject: 'coverage' | 'conflict';
  outcome: 'agreed' | 'discrepancy';
  clauses: string[];
  resolves: string[];
  detail: string;
  evidenceRef: string;
}

interface SavedState extends Base {
  epoch: number;
  /** Last agreed revision. Null means there is no usable baseline. */
  revision: string | null;
  completed: string[];
  remaining: string[];
  reason: string;
}
export interface CheckpointEvent extends SavedState {
  kind: 'checkpoint';
}
export interface BlockerEvent extends SavedState {
  kind: 'blocker';
}

export interface TransferEvent extends Base {
  kind: 'transfer';
  oldOwner: Seat;
  newOwner: Seat;
  revokedEpoch: number;
  nextEpoch: number;
  checkpointRef: string;
  reason: string;
}

export interface CandidateEvent extends Base {
  kind: 'candidate';
  epoch: number;
  /** A writer submits. Only Relay integrates. Only integrated revisions can ship. */
  phase: 'submitted' | 'integrated';
  revision: string;
  authors: Seat[];
  clauses: string[];
}

export interface CheckEvent extends Base {
  kind: 'check';
  epoch: number;
  specId: string;
  /** Exactly one of clause and suite is present. */
  clause?: string;
  suite?: string;
  revision: string;
  method: string;
  expected: string;
  observed: string;
  result: 'pass' | 'fail';
  evidenceRef: string;
}

export interface CloseEvent extends Base {
  kind: 'close';
  revision: string;
  verdict: 'released';
  supports: string[];
  outstanding: string[];
}

export interface StopEvent extends Base {
  kind: 'stop';
  revision: string | null;
  verdict: 'blocked';
  supports: string[];
  outstanding: string[];
}

/** A record that exists but could not be understood. It may have been a failure, so it holds the decision. */
export interface UnreadEvent extends Base {
  kind: 'unread';
  reason: string;
}

export type Mode4Event =
  | ScopeEvent
  | AssignmentEvent
  | AckEvent
  | ExpectationEvent
  | ReconcileEvent
  | CheckpointEvent
  | BlockerEvent
  | TransferEvent
  | CandidateEvent
  | CheckEvent
  | CloseEvent
  | StopEvent
  | UnreadEvent;

export type Kind = Mode4Event['kind'];

/**
 * synthetic  illustrative events, written by hand or generated
 * local-run  written by the practice factory from real commits and real checks
 * band-room  read from a BAND download by this app. A recording file cannot claim it
 * unknown    nothing was declared
 */
export type Origin = 'synthetic' | 'local-run' | 'band-room' | 'unknown';

export interface RecordingMeta {
  title: string;
  question?: string;
  origin: Origin;
  originNote?: string;
  /** Optional illustration. The only one shipped is Pocket Garden. */
  scene?: { kind: 'pocket-garden'; clause: string };
  /** Total model spend. Absent means unavailable, never zero. */
  spendUsd?: number;
}

export interface Recording {
  format: 'mode4-recording';
  v: 1;
  meta: RecordingMeta;
  events: Mode4Event[];
}

export interface Issue {
  path: string;
  message: string;
}

export class RecordingError extends Error {
  readonly issues: Issue[];
  constructor(message: string, issues: Issue[] = []) {
    super(message);
    this.name = 'RecordingError';
    this.issues = issues;
  }
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const FULL_REVISION = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** Reads typed fields from one untrusted object and collects every problem found. */
class Reader {
  private readonly raw: Json;
  private readonly path: string;
  private readonly issues: Issue[];
  constructor(raw: Json, path: string, issues: Issue[]) {
    this.raw = raw;
    this.path = path;
    this.issues = issues;
  }

  private fail(key: string, message: string) {
    this.issues.push({ path: `${this.path}.${key}`, message });
  }
  has(key: string) {
    return Object.hasOwn(this.raw, key) && this.raw[key] !== undefined;
  }
  text(key: string): string {
    const value = this.raw[key];
    if (typeof value === 'string' && value.trim() !== '') return value;
    this.fail(key, this.has(key) ? 'must be text that is not empty' : 'is required');
    return '';
  }
  optionalText(key: string): string | undefined {
    if (!this.has(key)) return undefined;
    const value = this.raw[key];
    if (typeof value === 'string') return value;
    this.fail(key, 'must be text');
    return undefined;
  }
  integer(key: string, min: number): number {
    const value = this.raw[key];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= min) return value;
    this.fail(key, this.has(key) ? `must be a whole number, ${min} or greater` : 'is required');
    return min;
  }
  optionalNumber(key: string): number | undefined {
    if (!this.has(key) || this.raw[key] === null) return undefined;
    const value = this.raw[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
    this.fail(key, 'must be a number, 0 or greater. Leave it out when it is unknown');
    return undefined;
  }
  oneOf<T extends string>(key: string, allowed: readonly T[]): T {
    const value = this.raw[key];
    if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T;
    this.fail(key, this.has(key) ? `must be one of ${allowed.join(', ')}` : 'is required');
    return allowed[0] as T;
  }
  list<T>(key: string, read: (value: unknown, path: string) => T | undefined): T[] {
    const value = this.raw[key];
    if (!Array.isArray(value)) {
      this.fail(key, this.has(key) ? 'must be a list' : 'is required');
      return [];
    }
    return value.flatMap((item, index) => {
      const result = read(item, `${this.path}.${key}[${index}]`);
      return result === undefined ? [] : [result];
    });
  }
  texts(key: string): string[] {
    return this.list(key, (value, path) => {
      if (typeof value === 'string' && value.trim() !== '') return value;
      this.issues.push({ path, message: 'must be text that is not empty' });
      return undefined;
    });
  }
  seats(key: string, atLeastOne = true): Seat[] {
    const seats = this.list(key, (value, path) => {
      if ((SEATS as readonly unknown[]).includes(value)) return value as Seat;
      this.issues.push({ path, message: `must be one of ${SEATS.join(', ')}` });
      return undefined;
    });
    if (atLeastOne && Array.isArray(this.raw[key]) && this.raw[key].length === 0)
      this.fail(key, 'must name at least one seat');
    return seats;
  }
  objects<T>(key: string, read: (reader: Reader) => T): T[] {
    return this.list(key, (value, path) => {
      if (isObject(value)) return read(new Reader(value, path, this.issues));
      this.issues.push({ path, message: 'must be an object' });
      return undefined;
    });
  }
  revision(key: string): string {
    const value = this.raw[key];
    if (typeof value === 'string' && FULL_REVISION.test(value)) return value;
    this.fail(key, this.has(key) ? 'must be a full 40 or 64 character lowercase revision' : 'is required');
    return '';
  }
  revisionOrNull(key: string): string | null {
    if (this.has(key) && this.raw[key] === null) return null;
    return this.revision(key);
  }
}

function parseEvent(raw: unknown, path: string, issues: Issue[]): Mode4Event | undefined {
  if (!isObject(raw)) {
    issues.push({ path, message: 'must be an object' });
    return undefined;
  }
  const r = new Reader(raw, path, issues);
  if (raw.v !== 1) {
    issues.push({ path: `${path}.v`, message: 'unknown contract version. This viewer reads version 1' });
    return undefined;
  }
  const atMs = r.optionalNumber('atMs');
  const title = r.optionalText('title');
  const excerpt = r.optionalText('excerpt');
  const base = {
    v: 1 as const,
    run: r.text('run'),
    stage: r.integer('stage', 1),
    seq: r.integer('seq', 0),
    id: r.text('id'),
    source: r.text('source'),
    actor: r.oneOf('actor', SEATS),
    scope: r.text('scope'),
    ...(atMs === undefined ? {} : { atMs }),
    ...(title === undefined ? {} : { title }),
    ...(excerpt === undefined ? {} : { excerpt }),
  };
  const handoff = () => {
    const partCount = r.integer('partCount', 1);
    const parts = r.list('parts', (value, at) => {
      if (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= partCount)
        return value as number;
      issues.push({ path: at, message: `must be a part number from 1 to ${partCount}` });
      return undefined;
    });
    return {
      specId: r.text('specId'),
      epoch: r.integer('epoch', 1),
      owner: r.oneOf('owner', SEATS),
      recipients: r.seats('recipients'),
      partCount,
      parts,
      clauses: r.texts('clauses'),
      baseRevision: r.revision('baseRevision'),
    };
  };
  const saved = () => ({
    epoch: r.integer('epoch', 1),
    revision: r.revisionOrNull('revision'),
    completed: r.texts('completed'),
    remaining: r.texts('remaining'),
    reason: r.text('reason'),
  });

  switch (raw.kind) {
    case 'scope':
      return {
        ...base,
        kind: 'scope',
        specId: r.text('specId'),
        sections: r.texts('sections'),
        clauses: r.objects('clauses', (c) => ({ id: c.text('id'), text: c.text('text'), span: c.text('span') })),
        exclusions: r.objects('exclusions', (c) => ({ span: c.text('span'), rationale: c.text('rationale') })),
        requiredChecks: r.texts('requiredChecks'),
      };
    case 'assignment':
      return { ...base, kind: 'assignment', ...handoff() };
    case 'ack':
      return { ...base, kind: 'ack', ...handoff() };
    case 'expectation':
      return {
        ...base,
        kind: 'expectation',
        specId: r.text('specId'),
        expectations: r.objects('expectations', (c) => ({ clause: c.text('clause'), expected: c.text('expected') })),
        interpretation: r.text('interpretation'),
        evidenceRef: r.text('evidenceRef'),
      };
    case 'reconcile':
      return {
        ...base,
        kind: 'reconcile',
        specId: r.text('specId'),
        subject: r.oneOf('subject', ['coverage', 'conflict']),
        outcome: r.oneOf('outcome', ['agreed', 'discrepancy']),
        clauses: r.texts('clauses'),
        resolves: r.texts('resolves'),
        detail: r.text('detail'),
        evidenceRef: r.text('evidenceRef'),
      };
    case 'checkpoint':
      return { ...base, kind: 'checkpoint', ...saved() };
    case 'blocker':
      return { ...base, kind: 'blocker', ...saved() };
    case 'transfer':
      return {
        ...base,
        kind: 'transfer',
        oldOwner: r.oneOf('oldOwner', SEATS),
        newOwner: r.oneOf('newOwner', SEATS),
        revokedEpoch: r.integer('revokedEpoch', 1),
        nextEpoch: r.integer('nextEpoch', 1),
        checkpointRef: r.text('checkpointRef'),
        reason: r.text('reason'),
      };
    case 'candidate':
      return {
        ...base,
        kind: 'candidate',
        epoch: r.integer('epoch', 1),
        phase: r.oneOf('phase', ['submitted', 'integrated']),
        revision: r.revision('revision'),
        authors: r.seats('authors'),
        clauses: r.texts('clauses'),
      };
    case 'check': {
      if (r.has('clause') === r.has('suite'))
        issues.push({ path, message: 'a check must name either a clause or a suite, and not both' });
      return {
        ...base,
        kind: 'check',
        epoch: r.integer('epoch', 1),
        specId: r.text('specId'),
        ...(r.has('clause') ? { clause: r.text('clause') } : {}),
        ...(r.has('suite') ? { suite: r.text('suite') } : {}),
        revision: r.revision('revision'),
        method: r.text('method'),
        expected: r.text('expected'),
        observed: r.text('observed'),
        result: r.oneOf('result', ['pass', 'fail']),
        evidenceRef: r.text('evidenceRef'),
      };
    }
    case 'close':
      return {
        ...base,
        kind: 'close',
        revision: r.revision('revision'),
        verdict: r.oneOf('verdict', ['released']),
        supports: r.texts('supports'),
        outstanding: r.texts('outstanding'),
      };
    case 'stop':
      return {
        ...base,
        kind: 'stop',
        revision: r.revisionOrNull('revision'),
        verdict: r.oneOf('verdict', ['blocked']),
        supports: r.texts('supports'),
        outstanding: r.texts('outstanding'),
      };
    case 'unread':
      return { ...base, kind: 'unread', reason: r.text('reason') };
    default:
      issues.push({ path: `${path}.kind`, message: `unknown event kind ${JSON.stringify(raw.kind ?? null).slice(0, 60)}` });
      return undefined;
  }
}

/** Accepts a recording envelope or a bare list of version 1 events. */
export function parseRecording(raw: unknown, fallbackTitle = 'Imported run'): Recording {
  const issues: Issue[] = [];
  let list: unknown;
  let meta: RecordingMeta = { title: fallbackTitle, origin: 'unknown' };

  if (Array.isArray(raw)) {
    list = raw;
  } else if (isObject(raw) && raw.format === 'mode4-recording') {
    if (raw.v !== 1) throw new RecordingError('This recording uses a format version this viewer does not know.');
    list = raw.events;
    if (isObject(raw.meta)) {
      const r = new Reader(raw.meta, 'meta', issues);
      const question = r.optionalText('question');
      const originNote = r.optionalText('originNote');
      const spendUsd = r.optionalNumber('spendUsd');
      const scene = raw.meta.scene;
      meta = {
        title: r.text('title'),
        origin: r.oneOf('origin', ['synthetic', 'local-run', 'unknown']),
        ...(question === undefined ? {} : { question }),
        ...(originNote === undefined ? {} : { originNote }),
        ...(spendUsd === undefined ? {} : { spendUsd }),
        ...(isObject(scene) && scene.kind === 'pocket-garden' && typeof scene.clause === 'string'
          ? { scene: { kind: 'pocket-garden' as const, clause: scene.clause } }
          : {}),
      };
    }
  } else {
    throw new RecordingError('This file is not a Mode4 recording.');
  }

  if (!Array.isArray(list)) throw new RecordingError('This recording has no event list.');
  if (list.length === 0) throw new RecordingError('This recording has no events.');
  const events = list.flatMap((item, index) => {
    const event = parseEvent(item, `events[${index}]`, issues);
    return event ? [event] : [];
  });
  if (issues.length > 0)
    throw new RecordingError(
      `This file has ${issues.length} ${issues.length === 1 ? 'problem' : 'problems'}. Nothing was loaded.`,
      issues,
    );
  return { format: 'mode4-recording', v: 1, meta, events };
}

/** Each run and stage has its own order and its own revisions. */
export function partition(events: readonly Mode4Event[]): { key: string; run: string; stage: number; events: Mode4Event[] }[] {
  const groups = new Map<string, { key: string; run: string; stage: number; events: Mode4Event[] }>();
  for (const event of events) {
    const key = JSON.stringify([event.run, event.stage]);
    const group = groups.get(key) ?? { key, run: event.run, stage: event.stage, events: [] };
    group.events.push(event);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.run.localeCompare(b.run) || a.stage - b.stage);
}
