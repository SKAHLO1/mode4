import { shortRevision } from './decision.ts';
import type { Reason } from './decision.ts';
import { orderEvents, targetKey } from './ledger.ts';
import type { State } from './reduce.ts';
import type { CheckEvent, Mode4Event, Seat } from './schema.ts';
import { SEAT_NAMES } from './schema.ts';

export interface Explanation {
  label: 'Ready' | 'Hold' | 'Blocked';
  summary: string;
  first: Reason | null;
  remaining: Reason[];
  /** True when Relay released a revision that this evidence does not support. */
  unsupportedRelease: boolean;
}

const LABELS = { ready: 'Ready', hold: 'Hold', blocked: 'Blocked' } as const;

export function explain(state: State): Explanation {
  const [first = null, ...remaining] = state.reasons;
  const { verdict, revision } = state.recordedVerdict;
  return {
    label: LABELS[state.eligibility],
    summary: first ? first.message : `All ${state.clauseResults.length} checks passed on ${shortRevision(state.revision)}`,
    first,
    remaining,
    unsupportedRelease: verdict === 'released' && (state.eligibility !== 'ready' || revision !== state.revision),
  };
}

const KIND_TITLES: Record<Mode4Event['kind'], string> = {
  scope: 'Scope recorded',
  assignment: 'Handoff sent',
  ack: 'Handoff acknowledged',
  expectation: 'Expectation recorded',
  reconcile: 'Review recorded',
  checkpoint: 'Checkpoint saved',
  blocker: 'Blocker reported',
  transfer: 'Ownership transferred',
  candidate: 'Build submitted',
  check: 'Check recorded',
  close: 'Release recorded',
  stop: 'Run stopped',
  unread: 'Record not readable',
};

export const titleOf = (event: Mode4Event): string => event.title ?? KIND_TITLES[event.kind];

/** The one revision an event is about, if it has one. */
export const revisionOf = (event: Mode4Event): string | null =>
  'revision' in event ? event.revision : 'baseRevision' in event ? event.baseRevision : null;

export function clausesOf(event: Mode4Event): string[] {
  switch (event.kind) {
    case 'scope':
      return event.clauses.map((clause) => clause.id);
    case 'expectation':
      return event.expectations.map((entry) => entry.clause);
    case 'check':
      return [event.clause ?? event.suite ?? ''];
    case 'assignment':
    case 'ack':
    case 'reconcile':
    case 'candidate':
      return event.clauses;
    default:
      return [];
  }
}

const names = (seats: readonly Seat[]) => seats.map((seat) => SEAT_NAMES[seat]).join(', ');

/** The source excerpt, or a plain sentence built from the payload when there is none. */
export function describe(event: Mode4Event): string {
  if (event.excerpt) return event.excerpt;
  switch (event.kind) {
    case 'scope':
      return `${event.clauses.length} binding clauses mapped from ${event.sections.length} sections.`;
    case 'assignment':
      return `Part ${event.parts.join(', ')} of ${event.partCount} sent to ${names(event.recipients)}.`;
    case 'ack':
      return `Part ${event.parts.join(', ') || 'none'} of ${event.partCount} received.`;
    case 'expectation':
      return event.interpretation;
    case 'reconcile':
      return event.detail;
    case 'checkpoint':
    case 'blocker':
    case 'transfer':
    case 'unread':
      return event.reason;
    case 'candidate':
      return event.phase === 'integrated'
        ? `Relay integrated work by ${names(event.authors)}.`
        : `${names(event.authors)} submitted this revision for integration.`;
    case 'check':
      return event.method;
    case 'close':
      return `Relay cited ${event.supports.length} supporting events.`;
    case 'stop':
      return event.outstanding.join('. ') || 'No outstanding work was listed.';
  }
}

export interface RunStats {
  /** Null means the recording does not say. It is never shown as zero. */
  elapsedMs: number | null;
  spendUsd: number | null;
  checks: number;
  /** Checks of the same clause or suite after its first one. */
  repeatedChecks: number;
  /** Distinct clauses or suites that failed on an integrated revision. */
  defects: number;
  /** Takeovers whose replacement was independently verified. */
  recoveries: number;
}

export function runStats(source: readonly Mode4Event[], state: State, spendUsd: number | undefined): RunStats {
  const { events } = orderEvents(source);
  const times = events.flatMap((event) => event.atMs ?? []);
  const checks = events.filter((event): event is CheckEvent => event.kind === 'check');
  const distinct = (items: CheckEvent[]) => new Set(items.map((check) => `${check.scope}/${targetKey(check)}`)).size;
  const failed = state.ledger.integrations.flatMap((item) => item.checks.filter((check) => check.result === 'fail'));
  const transfers = [...state.ledger.scopes.values()].reduce((total, scope) => total + scope.transfers.length, 0);
  const start = times.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY);
  const end = times.reduce((a, b) => Math.max(a, b), 0);
  return {
    elapsedMs: times.length > 0 && times.length === events.length ? end - start : null,
    spendUsd: spendUsd ?? null,
    checks: checks.length,
    repeatedChecks: checks.length - distinct(checks),
    defects: distinct(failed),
    recoveries: state.eligibility === 'ready' ? transfers : 0,
  };
}
