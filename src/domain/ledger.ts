/**
 * Folds ordered events into a ledger of authority: scope, handoffs, ownership, revisions
 * and the checks that observed them. It never reads simulation state.
 */
import type { Reason } from './decision.ts';
import type {
  AckEvent,
  AssignmentEvent,
  BlockerEvent,
  CheckEvent,
  CheckpointEvent,
  ExpectationEvent,
  Mode4Event,
  ReconcileEvent,
  ScopeEvent,
  Seat,
  StopEvent,
  TransferEvent,
} from './schema.ts';
import { SEAT_NAMES } from './schema.ts';

/** One integration of one revision. Checks attach to the integration they observed. */
export interface Integration {
  eventId: string;
  seq: number;
  revision: string;
  scope: string;
  epoch: number;
  authors: Seat[];
  clauses: string[];
  checks: CheckEvent[];
}

export interface ScopeLedger {
  name: string;
  spec: ScopeEvent | null;
  epoch: number;
  owner: Seat | null;
  /** The specification the current handoff carried. Null until one is sent. */
  specId: string | null;
  partCount: number;
  assignedClauses: string[];
  /** Parts each recipient has been sent in this epoch. */
  sent: Map<Seat, Set<number>>;
  /** The latest acknowledgment from each recipient in this epoch. */
  acks: Map<Seat, AckEvent>;
  assignments: AssignmentEvent[];
  checkpoints: CheckpointEvent[];
  blocker: BlockerEvent | null;
  transfers: TransferEvent[];
  submissions: { eventId: string; revision: string; epoch: number }[];
  integration: Integration | null;
}

export interface Ledger {
  scopes: Map<string, ScopeLedger>;
  integrations: Integration[];
  expectations: ExpectationEvent[];
  reconciliations: ReconcileEvent[];
  stop: StopEvent | null;
  /** Facts that make the recording unreliable. These always hold the decision. */
  integrity: Reason[];
  /** Events kept in history that deserve an explanation, such as late work. */
  notes: { eventId: string; message: string }[];
}

/** The first failure reports the defect. The next two are failed repairs. */
export const FAILURES_BEFORE_TRANSFER = 3;
export const MAX_TRANSFERS = 1;

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null)
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
};

/** Source order, with identical duplicates removed and conflicts reported. */
export function orderEvents(events: readonly Mode4Event[]): { events: Mode4Event[]; integrity: Reason[] } {
  const integrity: Reason[] = [];
  const hold = (code: Reason['code'], message: string, action: string, eventId: string) =>
    integrity.push({ code, level: 'hold', message, who: 'relay', action, eventId });
  const byId = new Map<string, Mode4Event>();
  const bySeq = new Map<number, string>();
  const kept: Mode4Event[] = [];
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    const twin = byId.get(event.id);
    if (twin) {
      if (canonical(twin) !== canonical(event))
        hold(
          'conflicting-duplicate',
          `Two different events share the ID ${event.id}`,
          'Restore the original export so each event has one version',
          event.id,
        );
      continue;
    }
    const other = bySeq.get(event.seq);
    if (other !== undefined)
      hold(
        'ambiguous-order',
        `${other} and ${event.id} share position ${event.seq}, so their order is unknown`,
        'Supply a recording with one event at each position',
        event.id,
      );
    byId.set(event.id, event);
    bySeq.set(event.seq, event.id);
    kept.push(event);
  }
  const first = kept[0];
  const stray = first && kept.find((event) => event.run !== first.run || event.stage !== first.stage);
  if (stray)
    hold('mixed-runs', 'Events from more than one run or stage were combined', 'Evaluate each run and stage separately', stray.id);
  return { events: kept, integrity };
}

export const missingParts = (scope: ScopeLedger, seat: Seat): number[] => {
  const sent = scope.sent.get(seat);
  return Array.from({ length: scope.partCount }, (_, index) => index + 1).filter((part) => !sent?.has(part));
};

/** A seat may start only after it received every part and acknowledged all of them. */
export const hasValidAck = (scope: ScopeLedger, seat: Seat): boolean => {
  const ack = scope.acks.get(seat);
  return (
    ack !== undefined &&
    missingParts(scope, seat).length === 0 &&
    ack.specId === scope.specId &&
    ack.partCount === scope.partCount &&
    new Set(ack.parts).size === scope.partCount &&
    scope.assignedClauses.every((clause) => ack.clauses.includes(clause))
  );
};

/** The clause or suite a check observed. */
export const targetOf = (check: CheckEvent): string => check.clause ?? check.suite ?? '';
export const targetKey = (check: CheckEvent): string => `${check.clause === undefined ? 'suite' : 'clause'}:${targetOf(check)}`;

/** Observations set aside by an explicit, agreed reconciliation from RedTeam. */
export function settledChecks(ledger: Ledger, excluded: ReadonlySet<string> = new Set()): Map<string, number> {
  const settled = new Map<string, number>();
  for (const item of ledger.reconciliations)
    if (item.subject === 'conflict' && item.outcome === 'agreed' && item.actor === 'redteam' && !excluded.has(item.id))
      for (const id of item.resolves) settled.set(id, item.seq);
  return settled;
}

/** For each clause or suite, the first failure on each integration made during one epoch. */
export function failedAttempts(
  ledger: Ledger,
  scope: ScopeLedger,
  epoch: number,
  ignored: { has(id: string): boolean },
): CheckEvent[][] {
  const failures = new Map<string, CheckEvent[]>();
  for (const integration of ledger.integrations) {
    const seen = new Set<string>();
    for (const check of integration.checks) {
      const key = targetKey(check);
      if (check.scope !== scope.name || check.epoch !== epoch || check.result !== 'fail') continue;
      if (ignored.has(check.id) || seen.has(key)) continue;
      seen.add(key);
      failures.set(key, [...(failures.get(key) ?? []), check]);
    }
  }
  return [...failures.values()];
}

const newScope = (name: string): ScopeLedger => ({
  name,
  spec: null,
  epoch: 0,
  owner: null,
  specId: null,
  partCount: 0,
  assignedClauses: [],
  sent: new Map(),
  acks: new Map(),
  assignments: [],
  checkpoints: [],
  blocker: null,
  transfers: [],
  submissions: [],
  integration: null,
});

const RELAY_ONLY: readonly Mode4Event['kind'][] = ['scope', 'assignment', 'transfer', 'close', 'stop'];

export function buildLedger(events: readonly Mode4Event[]): Ledger {
  const ledger: Ledger = {
    scopes: new Map(),
    integrations: [],
    expectations: [],
    reconciliations: [],
    stop: null,
    integrity: [],
    notes: [],
  };
  const seen = new Set<string>();

  for (const event of events) {
    apply(ledger, event, seen);
    seen.add(event.id);
  }
  return ledger;
}

function apply(ledger: Ledger, event: Mode4Event, seen: ReadonlySet<string>): void {
  const note = (message: string) => void ledger.notes.push({ eventId: event.id, message });
  const violation = (code: Reason['code'], message: string, action: string) =>
    void ledger.integrity.push({ code, level: 'hold', message, who: 'relay', action, eventId: event.id });
  const requireRefs = (ids: string[]) => {
    for (const id of ids)
      if (!seen.has(id))
        violation(
          'missing-reference',
          `${event.id} refers to ${id}, which is not in the recording before it`,
          'Supply the missing source event',
        );
  };

  if (event.kind === 'unread')
    return violation(
      'unread-record',
      `A record from ${SEAT_NAMES[event.actor]} could not be read: ${event.reason}`,
      'Read the original message, then record it again in a new run',
    );
  if (RELAY_ONLY.includes(event.kind) && event.actor !== 'relay')
    return note(`Only Relay can record this. ${SEAT_NAMES[event.actor]} does not have that authority`);
  if (event.kind === 'close') return requireRefs(event.supports);
  if (event.kind === 'stop') {
    ledger.stop = event;
    return requireRefs(event.supports);
  }

  const scope = ledger.scopes.get(event.scope) ?? newScope(event.scope);
  ledger.scopes.set(event.scope, scope);

  switch (event.kind) {
    case 'scope':
      scope.spec = event;
      return;

    case 'assignment': {
      const newSpec = scope.specId !== null && event.specId !== scope.specId;
      const opensHandoff = scope.specId === null || newSpec;
      const expected = scope.epoch === 0 || newSpec ? scope.epoch + 1 : scope.epoch;
      if (event.epoch < expected && event.epoch < scope.epoch)
        return note(`Assignment ${event.epoch} was already replaced`);
      if (event.epoch !== expected)
        return violation(
          'epoch-jump',
          `Assignment ${event.epoch} was recorded where assignment ${expected} was due`,
          'Supply the transfer or handoff that is missing between them',
        );
      if (scope.owner !== null && event.owner !== scope.owner)
        return violation(
          'owner-without-transfer',
          `${SEAT_NAMES[event.owner]} was assigned while ${SEAT_NAMES[scope.owner]} still owned the work`,
          'Record a transfer before assigning another writer',
        );
      if (!opensHandoff && event.partCount !== scope.partCount)
        return violation(
          'part-count-changed',
          `The handoff changed from ${scope.partCount} parts to ${event.partCount}`,
          'Send a complete handoff with one part count',
        );
      if (opensHandoff) {
        scope.sent = new Map();
        scope.acks = new Map();
        scope.integration = null;
      }
      scope.epoch = event.epoch;
      scope.owner = event.owner;
      scope.specId = event.specId;
      scope.partCount = event.partCount;
      scope.assignedClauses = event.clauses;
      scope.assignments.push(event);
      for (const seat of event.recipients)
        scope.sent.set(seat, new Set([...(scope.sent.get(seat) ?? []), ...event.parts]));
      return;
    }

    case 'ack': {
      if (event.epoch !== scope.epoch) return note(`This acknowledges assignment ${event.epoch}, which is not active`);
      scope.acks.set(event.actor, event);
      const unsent = event.parts.filter((part) => !scope.sent.get(event.actor)?.has(part));
      if (unsent.length > 0) note(`It acknowledges part ${unsent.join(', ')}, which was never sent to ${SEAT_NAMES[event.actor]}`);
      else if (!hasValidAck(scope, event.actor)) note('This acknowledgment is incomplete, so work cannot start');
      return;
    }

    case 'expectation':
      ledger.expectations.push(event);
      if (scope.submissions.some((item) => item.epoch === scope.epoch))
        note('Recorded after a build was submitted, so order alone cannot show that it was independent');
      return;

    case 'reconcile':
      ledger.reconciliations.push(event);
      return requireRefs(event.resolves);

    case 'checkpoint':
      if (event.actor !== 'relay' && event.actor !== 'revive')
        return note('Only Relay or Revive can record an agreed checkpoint');
      if (event.epoch !== scope.epoch) return note(`It belongs to assignment ${event.epoch}, which is not active`);
      scope.checkpoints.push(event);
      return;

    case 'blocker':
      if (event.epoch !== scope.epoch || event.actor !== scope.owner)
        return note('Only the active writer can report a blocker that permits a transfer');
      scope.blocker = event;
      return;

    case 'transfer': {
      requireRefs([event.checkpointRef]);
      const usable = scope.checkpoints.findLast((item) => item.revision !== null);
      const exhausted = failedAttempts(ledger, scope, scope.epoch, settledChecks(ledger)).some(
        (checks) => checks.length >= FAILURES_BEFORE_TRANSFER,
      );
      let problem: string | null = null;
      if (event.revokedEpoch !== scope.epoch || event.oldOwner !== scope.owner)
        problem = 'It does not name the active writer and assignment';
      else if (event.nextEpoch !== event.revokedEpoch + 1) problem = 'The assignment number must increase by exactly one';
      else if (scope.transfers.length >= MAX_TRANSFERS) problem = 'One takeover is allowed, and it was already used';
      else if (event.newOwner === event.oldOwner || event.newOwner === 'relay' || event.newOwner === 'redteam')
        problem = `${SEAT_NAMES[event.newOwner]} cannot take over this work`;
      else if (scope.blocker === null && !exhausted)
        problem = 'It needs an explicit blocker or two failed repairs of the same issue';
      else if (!usable) problem = 'There is no usable checkpoint';
      else if (event.checkpointRef !== usable.id) problem = `It must start from the last agreed checkpoint, ${usable.id}`;
      if (problem) return violation('invalid-transfer', `Transfer ${event.id} is not valid. ${problem}`, 'Correct the transfer');

      Object.assign(scope, newScope(scope.name), {
        spec: scope.spec,
        epoch: event.nextEpoch,
        owner: event.newOwner,
        assignments: scope.assignments,
        checkpoints: scope.checkpoints,
        submissions: scope.submissions,
        transfers: [...scope.transfers, event],
      });
      return;
    }

    case 'candidate': {
      if (event.epoch < scope.epoch)
        return note(`It arrived late from assignment ${event.epoch}, which was revoked. It is kept for inspection only`);
      if (event.epoch > scope.epoch) return note(`It names assignment ${event.epoch}, which does not exist yet`);
      if (scope.owner === null || !hasValidAck(scope, scope.owner))
        return note('It arrived before the writer acknowledged the complete handoff, so it was not selected');
      if (event.phase === 'submitted') {
        if (event.actor !== scope.owner) return note(`${SEAT_NAMES[event.actor]} is not the active writer`);
        scope.submissions.push({ eventId: event.id, revision: event.revision, epoch: event.epoch });
        return;
      }
      if (event.actor !== 'relay') return note('Only Relay can integrate a build');
      if (!event.authors.includes(scope.owner))
        return note(`${SEAT_NAMES[scope.owner]} owns this work but is not listed as an author`);
      const current = ledger.integrations.at(-1);
      if (current && current === scope.integration && current.revision === event.revision)
        return note('This revision was already integrated');
      if (!scope.submissions.some((item) => item.epoch === event.epoch))
        note("The recording does not show the writer's submission for this build");
      scope.integration = {
        eventId: event.id,
        seq: event.seq,
        revision: event.revision,
        scope: event.scope,
        epoch: event.epoch,
        authors: event.authors,
        clauses: event.clauses,
        checks: [],
      };
      ledger.integrations.push(scope.integration);
      return;
    }

    case 'check': {
      const current = ledger.integrations.at(-1);
      if (!current || !scope.integration) return note('There was no active build to check');
      if (event.revision !== current.revision) return note('This result belongs to a revision that is not under review');
      if (event.epoch !== scope.epoch) return note(`It names assignment ${event.epoch}, which is not active`);
      if (event.specId !== scope.specId) return note('It used a different specification');
      current.checks.push(event);
      return;
    }
  }
}
