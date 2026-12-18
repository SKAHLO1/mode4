import { decide } from './decision.ts';
import type { Decision } from './decision.ts';
import { buildLedger, orderEvents } from './ledger.ts';
import type { Ledger } from './ledger.ts';
import type { CloseEvent, Mode4Event, Seat, StopEvent } from './schema.ts';

export interface State extends Decision {
  ledger: Ledger;
  /** What Relay recorded, whether or not the evidence supports it. */
  recordedVerdict: { verdict: 'released' | 'blocked' | 'open'; eventId: string | null; revision: string | null };
  activeOwners: { scope: string; owner: Seat; epoch: number }[];
  /** The integrated revision under review, or null when none is active. */
  revision: string | null;
  /** Supporting event ID to its source reference. */
  sourceRefs: Record<string, string>;
}

/** Only observations can be excluded. Authority and verdicts are part of the record. */
export const isExcludable = (event: Mode4Event): boolean =>
  event.kind === 'check' || event.kind === 'expectation' || event.kind === 'reconcile';

/**
 * Pure. `cursor` is the last source position to include. `excludedIds` affects
 * eligibility only, and never the ledger or the recorded verdict.
 */
export function reduce(
  source: readonly Mode4Event[],
  cursor: number = Number.POSITIVE_INFINITY,
  excludedIds: Iterable<string> = [],
): State {
  const { events, integrity } = orderEvents(source.filter((event) => event.seq <= cursor));
  const ledger = buildLedger(events);
  ledger.integrity.unshift(...integrity);

  const byId = new Map(events.map((event) => [event.id, event]));
  const excluded = new Set(
    [...excludedIds].filter((id) => {
      const event = byId.get(id);
      return event !== undefined && isExcludable(event);
    }),
  );
  const decision = decide(ledger, excluded);

  const verdict = events.findLast(
    (event): event is CloseEvent | StopEvent =>
      (event.kind === 'close' || event.kind === 'stop') && event.actor === 'relay',
  );
  const scopes = [...ledger.scopes.values()];
  const active = scopes.length > 0 && scopes.every((scope) => scope.integration !== null);
  return {
    ...decision,
    ledger,
    recordedVerdict: verdict
      ? { verdict: verdict.verdict, eventId: verdict.id, revision: verdict.revision }
      : { verdict: 'open', eventId: null, revision: null },
    activeOwners: scopes.flatMap((scope) =>
      scope.owner ? [{ scope: scope.name, owner: scope.owner, epoch: scope.epoch }] : [],
    ),
    revision: active ? (ledger.integrations.at(-1)?.revision ?? null) : null,
    sourceRefs: Object.fromEntries(decision.supportingIds.map((id) => [id, byId.get(id)?.source ?? 'unknown'])),
  };
}
