/**
 * Decides whether the recorded evidence supports release. Reasons come back in protocol
 * order, so the first one is always the next thing that has to happen.
 */
import {
  FAILURES_BEFORE_TRANSFER,
  MAX_TRANSFERS,
  failedAttempts,
  hasValidAck,
  missingParts,
  settledChecks,
  targetKey,
  targetOf,
} from './ledger.ts';
import type { Ledger, ScopeLedger } from './ledger.ts';
import type { AckEvent, CheckEvent, ScopeEvent, Seat } from './schema.ts';
import { REQUIRED_SUITES, SEATS, SEAT_NAMES } from './schema.ts';

export type ReasonCode =
  | 'conflicting-duplicate'
  | 'ambiguous-order'
  | 'mixed-runs'
  | 'missing-reference'
  | 'unread-record'
  | 'epoch-jump'
  | 'owner-without-transfer'
  | 'part-count-changed'
  | 'invalid-transfer'
  | 'stopped'
  | 'recovery-exhausted'
  | 'no-scope'
  | 'empty-scope'
  | 'duplicate-clause'
  | 'unmapped-section'
  | 'missing-suite'
  | 'coverage-pending'
  | 'coverage-discrepancy'
  | 'no-assignment'
  | 'stale-assignment'
  | 'missing-parts'
  | 'missing-ack'
  | 'missing-expectation'
  | 'transfer-due'
  | 'no-baseline'
  | 'no-candidate'
  | 'not-integrated'
  | 'incomplete-candidate'
  | 'check-failed'
  | 'check-conflict'
  | 'check-unsupported'
  | 'check-pending';

export interface Reason {
  code: ReasonCode;
  level: 'hold' | 'blocked';
  message: string;
  /** The seat that has to act next. */
  who: Seat;
  action: string;
  scope?: string;
  /** The clause, suite or seat concerned. */
  target?: string;
  eventId?: string;
}

export interface TargetResult {
  scope: string;
  kind: 'clause' | 'suite';
  id: string;
  status: 'passed' | 'failed' | 'conflict' | 'unsupported' | 'pending';
  /** The observation that clears this target. */
  passId: string | null;
}

export interface Decision {
  eligibility: 'ready' | 'hold' | 'blocked';
  reasons: Reason[];
  missingEvidence: string[];
  clauseResults: TargetResult[];
  supportingIds: string[];
}

const list = (items: readonly (string | number)[]) => items.join(', ');
const same = (a: string, b: string) => a.trim() === b.trim();
const partsMissingFrom = (ack: AckEvent, partCount: number) =>
  Array.from({ length: partCount }, (_, index) => index + 1).filter((part) => !ack.parts.includes(part));
const unique = <T>(items: readonly T[]) => [...new Set(items)];
export const shortRevision = (revision: string | null | undefined) => (revision ? revision.slice(0, 7) : 'none');

/** Everyone who contributed to the revision under review, so nobody approves their own work. */
export function authorsUnderReview(ledger: Ledger): Set<Seat> {
  const authors = new Set<Seat>(ledger.integrations.at(-1)?.authors);
  for (const scope of ledger.scopes.values()) {
    scope.integration?.authors.forEach((seat) => authors.add(seat));
    if (scope.owner) authors.add(scope.owner);
  }
  return authors;
}

export function decide(ledger: Ledger, excluded: ReadonlySet<string>): Decision {
  const reasons: Reason[] = [...ledger.integrity];
  const missingEvidence: string[] = [];
  const clauseResults: TargetResult[] = [];
  const supporting = new Set<string>();
  const add = (reason: Omit<Reason, 'level'>, level: Reason['level'] = 'hold') => void reasons.push({ ...reason, level });

  const settled = settledChecks(ledger, excluded);
  const ignored = { has: (id: string) => excluded.has(id) || settled.has(id) };
  const authors = authorsUnderReview(ledger);
  const scopes = [...ledger.scopes.values()];

  if (ledger.stop) {
    const [why] = ledger.stop.outstanding;
    add(
      {
        code: 'stopped',
        who: 'relay',
        message: why ? `Relay stopped the run. ${why}` : 'Relay stopped the run',
        action: 'Start a new run to continue',
        eventId: ledger.stop.id,
      },
      'blocked',
    );
  }
  if (scopes.length === 0)
    add({ code: 'no-scope', who: 'relay', message: 'No scope has been recorded', action: 'Map the specification to clauses' });

  for (const scope of scopes) {
    reviewBudget(scope);
    if (scope.spec) {
      reviewScope(scope, scope.spec);
      reviewHandoff(scope, scope.spec);
      reviewCoverage(scope, scope.spec);
      reviewExpectations(scope, scope.spec);
      reviewCandidate(scope, scope.spec);
    } else
      add({
        code: 'no-scope',
        who: 'relay',
        scope: scope.name,
        message: `Work in ${scope.name} has no recorded scope`,
        action: 'Map the specification to clauses',
      });
  }
  for (const scope of scopes) if (scope.spec) reviewChecks(scope, scope.spec);

  // A block outranks pending evidence. Otherwise protocol order is kept.
  const blocked = reasons.filter((reason) => reason.level === 'blocked');
  const ranked = [...blocked, ...reasons.filter((reason) => reason.level === 'hold')];
  return {
    eligibility: blocked.length > 0 ? 'blocked' : ranked.length > 0 ? 'hold' : 'ready',
    reasons: ranked,
    missingEvidence,
    clauseResults,
    supportingIds: [...supporting],
  };

  /** After the one takeover, any further failure ends the run. */
  function reviewBudget(scope: ScopeLedger) {
    const transfer = scope.transfers[0];
    if (!transfer || scope.transfers.length < MAX_TRANSFERS) return;
    const exhausted = (message: string, eventId: string, target?: string) =>
      add(
        {
          code: 'recovery-exhausted',
          who: 'relay',
          scope: scope.name,
          ...(target ? { target } : {}),
          message: `${message}, and the one takeover is already used`,
          action: 'Stop the run and record the unresolved evidence',
          eventId,
        },
        'blocked',
      );
    for (let epoch = transfer.nextEpoch; epoch <= scope.epoch; epoch += 1)
      for (const [check] of failedAttempts(ledger, scope, epoch, ignored))
        if (check) exhausted(`The replacement failed ${targetOf(check)}`, check.id, targetOf(check));
    if (scope.blocker) exhausted(`${SEAT_NAMES[scope.blocker.actor]} is blocked`, scope.blocker.id);
  }

  function reviewScope(scope: ScopeLedger, spec: ScopeEvent) {
    const fix = (code: ReasonCode, message: string, action: string) =>
      add({ code, who: 'relay', scope: scope.name, message, action, eventId: spec.id });
    const ids = spec.clauses.map((clause) => clause.id);
    if (ids.length === 0)
      fix('empty-scope', 'The scope lists no binding clauses, so there is nothing to verify', 'Map the specification to clauses');
    const repeated = unique(ids.filter((id, index) => ids.indexOf(id) !== index));
    if (repeated.length > 0)
      fix('duplicate-clause', `Clause ${list(repeated)} is defined more than once`, 'Give every clause its own ID');
    const mapped = new Set([...spec.clauses, ...spec.exclusions].map((item) => item.span));
    const unmapped = spec.sections.filter((section) => !mapped.has(section));
    if (spec.sections.length === 0)
      fix('unmapped-section', 'The scope does not list the specification sections, so omissions cannot be ruled out', 'List every section');
    else if (unmapped.length > 0)
      fix('unmapped-section', `No clause or reason covers ${list(unmapped)}`, 'Map each section to a clause, or explain why it is not binding');
    const suites = REQUIRED_SUITES.filter((suite) => !spec.requiredChecks.includes(suite));
    if (suites.length > 0)
      fix('missing-suite', `The scope does not require ${list(suites)}`, 'Add the required checks to the scope');
  }

  function reviewCoverage(scope: ScopeLedger, spec: ScopeEvent) {
    const ids = spec.clauses.map((clause) => clause.id);
    const review = ledger.reconciliations.findLast(
      (item) =>
        item.subject === 'coverage' &&
        item.actor === 'redteam' &&
        item.scope === scope.name &&
        item.specId === spec.specId &&
        item.seq > spec.seq &&
        !excluded.has(item.id),
    );
    if (!review) {
      missingEvidence.push(`RedTeam review of the clause list for ${scope.name}`);
      add({
        code: 'coverage-pending',
        who: 'redteam',
        scope: scope.name,
        message: 'RedTeam has not confirmed the clause list',
        action: 'Compare the clause list with the original specification',
      });
      return;
    }
    const disputed = [
      ...review.clauses.filter((id) => !ids.includes(id)),
      ...ids.filter((id) => !review.clauses.includes(id)),
    ];
    if (review.outcome === 'agreed' && disputed.length === 0) {
      supporting.add(review.id);
      return;
    }
    add({
      code: 'coverage-discrepancy',
      who: 'relay',
      scope: scope.name,
      ...(disputed[0] ? { target: disputed[0] } : {}),
      message: disputed.length > 0 ? `RedTeam and Relay disagree about ${list(disputed)}` : 'RedTeam disputes the clause list',
      action: 'Correct the clause list and send it for review again',
      eventId: review.id,
    });
  }

  function reviewHandoff(scope: ScopeLedger, spec: ScopeEvent) {
    if (scope.specId === null) {
      add({
        code: 'no-assignment',
        who: 'relay',
        scope: scope.name,
        message: scope.owner ? `${SEAT_NAMES[scope.owner]} has not been sent the transferred work` : 'No writer has been assigned',
        action: 'Send the complete task and specification',
      });
      return;
    }
    if (scope.specId !== spec.specId || spec.clauses.some((clause) => !scope.assignedClauses.includes(clause.id))) {
      add({
        code: 'stale-assignment',
        who: 'relay',
        scope: scope.name,
        message: 'The scope changed after the work was handed over',
        action: 'Send a fresh handoff that covers the current scope',
      });
      return;
    }
    for (const seat of SEATS.filter((item) => scope.sent.has(item) || item === scope.owner)) {
      const ack = scope.acks.get(seat);
      const lastSent = scope.assignments.findLast((item) => item.epoch === scope.epoch && item.recipients.includes(seat));
      // A part can be lost on the way. The recipient's acknowledgment is what shows it.
      const lost = ack && lastSent && ack.seq > lastSent.seq ? partsMissingFrom(ack, scope.partCount) : [];
      const missing = unique([...missingParts(scope, seat), ...lost]).sort((x, y) => x - y);
      if (missing.length > 0) {
        missingEvidence.push(`Handoff part ${list(missing)} for ${SEAT_NAMES[seat]}`);
        add({
          code: 'missing-parts',
          who: 'relay',
          scope: scope.name,
          target: seat,
          message: `${SEAT_NAMES[seat]} is missing part ${list(missing)} of ${scope.partCount}`,
          action: `Send part ${list(missing)} again`,
        });
      } else if (ack && hasValidAck(scope, seat)) supporting.add(ack.id);
      else {
        missingEvidence.push(`Complete acknowledgment from ${SEAT_NAMES[seat]}`);
        add({
          code: 'missing-ack',
          who: seat,
          scope: scope.name,
          target: seat,
          message: ack
            ? `${SEAT_NAMES[seat]} has not acknowledged the complete handoff`
            : `${SEAT_NAMES[seat]} has not acknowledged the handoff`,
          action: 'Acknowledge every part and every assigned clause',
          ...(ack ? { eventId: ack.id } : {}),
        });
      }
    }
  }

  function reviewExpectations(scope: ScopeLedger, spec: ScopeEvent) {
    const missing = spec.clauses.map((clause) => clause.id).filter((id) => !expectationFor(scope, id));
    if (!missing[0]) return;
    missingEvidence.push(`Independent expectation for ${list(missing)}`);
    add({
      code: 'missing-expectation',
      who: 'redteam',
      scope: scope.name,
      target: missing[0],
      message: `RedTeam has not recorded what to expect for ${list(missing)}`,
      action: 'Write the expected result from the original wording',
    });
  }

  function expectationFor(scope: ScopeLedger, clause: string) {
    if (authors.has('redteam')) return undefined;
    for (const event of ledger.expectations.toReversed()) {
      if (event.actor !== 'redteam' || event.scope !== scope.name || event.specId !== scope.spec?.specId) continue;
      const entry = excluded.has(event.id) ? undefined : event.expectations.find((item) => item.clause === clause);
      if (entry) return { id: event.id, seq: event.seq, expected: entry.expected };
    }
    return undefined;
  }

  function reviewCandidate(scope: ScopeLedger, spec: ScopeEvent) {
    const spent = failedAttempts(ledger, scope, scope.epoch, ignored).find(
      (checks) => checks.length >= FAILURES_BEFORE_TRANSFER,
    );
    const lastFailure = spent?.at(-1);
    if (scope.transfers.length < MAX_TRANSFERS && (scope.blocker || lastFailure)) {
      const usable = scope.checkpoints.some((item) => item.revision !== null);
      const cause = scope.blocker
        ? `${SEAT_NAMES[scope.blocker.actor]} reported a blocker`
        : `Two repairs of ${lastFailure ? targetOf(lastFailure) : 'the same issue'} failed`;
      const eventId = scope.blocker?.id ?? lastFailure?.id;
      add({
        code: usable ? 'transfer-due' : 'no-baseline',
        who: 'relay',
        scope: scope.name,
        message: usable ? `${cause}. The work must be transferred` : `${cause}, and there is no usable checkpoint`,
        action: usable ? 'Transfer the work from the last agreed checkpoint' : 'Record an agreed checkpoint, or stop the run',
        ...(eventId ? { eventId } : {}),
      });
    }
    const submission = scope.submissions.findLast((item) => item.epoch === scope.epoch);
    if (!scope.integration) {
      missingEvidence.push(`Integrated build for ${scope.name}`);
      if (submission)
        add({
          code: 'not-integrated',
          who: 'relay',
          scope: scope.name,
          message: `Build ${shortRevision(submission.revision)} has not been integrated`,
          action: 'Integrate the submitted build',
          eventId: submission.eventId,
        });
      else
        add({
          code: 'no-candidate',
          who: scope.owner ?? 'relay',
          scope: scope.name,
          message: scope.transfers.length > 0 ? 'The replacement build has not arrived' : 'No build has been submitted',
          action: 'Build the assigned clauses and submit a revision',
        });
      return;
    }
    const covered = scope.integration.clauses;
    const uncovered = spec.clauses.map((clause) => clause.id).filter((id) => !covered.includes(id));
    if (uncovered[0])
      add({
        code: 'incomplete-candidate',
        who: scope.owner ?? 'relay',
        scope: scope.name,
        target: uncovered[0],
        message: `The build does not cover ${list(uncovered)}`,
        action: 'Submit a revision that covers every clause',
        eventId: scope.integration.eventId,
      });
    else supporting.add(scope.integration.eventId);
  }

  function reviewChecks(scope: ScopeLedger, spec: ScopeEvent) {
    const integration = ledger.integrations.at(-1);
    const targets = [
      ...unique(spec.clauses.map((clause) => clause.id)).map((id) => ({ kind: 'clause' as const, id })),
      ...unique([...REQUIRED_SUITES, ...spec.requiredChecks]).map((id) => ({ kind: 'suite' as const, id })),
    ];
    for (const { kind, id } of targets) {
      const result: TargetResult = { scope: scope.name, kind, id, status: 'pending', passId: null };
      clauseResults.push(result);
      if (!scope.integration || !integration) continue;
      const revision = shortRevision(integration.revision);
      const concern = { scope: scope.name, target: id };

      const all = integration.checks.filter((check) => check.scope === scope.name && targetKey(check) === `${kind}:${id}`);
      const checks = all.filter((check) => !excluded.has(check.id));
      // A reconciliation sets aside what it settled, and then a fresh pass is needed.
      const settledAt = Math.max(-1, ...checks.map((check) => settled.get(check.id) ?? -1));
      const failure = checks.findLast((check) => check.result === 'fail' && !settled.has(check.id));
      const passes = checks.filter((check) => check.result === 'pass' && check.seq > settledAt);

      if (failure) {
        const conflict = checks.some((check) => check.result === 'pass' && !settled.has(check.id));
        result.status = conflict ? 'conflict' : 'failed';
        add({
          ...concern,
          code: conflict ? 'check-conflict' : 'check-failed',
          who: conflict ? 'redteam' : (scope.owner ?? 'relay'),
          message: conflict ? `Results for ${id} disagree on ${revision}` : `${id} failed on ${revision}`,
          action: conflict ? 'Explain the difference, then check again' : 'Reproduce the failure and submit a repair',
          eventId: failure.id,
        });
        continue;
      }

      const reviewed = passes.map((check) => ({ check, problem: problemWith(check, scope, kind) }));
      const good = reviewed.findLast((item) => item.problem === null)?.check;
      if (good) {
        result.status = 'passed';
        result.passId = good.id;
        supporting.add(good.id);
        const expectation = kind === 'clause' ? expectationFor(scope, id) : undefined;
        if (expectation) supporting.add(expectation.id);
        continue;
      }
      const who: Seat = kind === 'suite' && !authors.has('revive') ? 'revive' : 'redteam';
      const action = 'Run an independent check on this revision';
      const rejected = reviewed.at(-1);
      missingEvidence.push(`Independent pass for ${id} on ${revision}`);
      if (rejected) {
        result.status = 'unsupported';
        const message = `The pass for ${id} does not count. ${rejected.problem}`;
        add({ ...concern, code: 'check-unsupported', who, message, action, eventId: rejected.check.id });
      } else {
        const message =
          all.length > checks.length
            ? `Without the excluded evidence, ${id} is unverified on ${revision}`
            : `${id} needs a fresh check on ${revision}`;
        add({ ...concern, code: 'check-pending', who, message, action });
      }
    }
  }

  function problemWith(check: CheckEvent, scope: ScopeLedger, kind: 'clause' | 'suite'): string | null {
    const name = SEAT_NAMES[check.actor];
    if (authors.has(check.actor)) return `${name} helped write this revision`;
    if (check.actor !== 'redteam' && !(kind === 'suite' && check.actor === 'revive'))
      return `${name} is not an independent reviewer`;
    if (!same(check.expected, check.observed)) return 'The observed result does not match the expected result';
    if (kind === 'suite') return null;
    const expectation = expectationFor(scope, targetOf(check));
    if (!expectation) return 'There is no independent expectation';
    if (expectation.seq > check.seq) return 'The expectation was recorded after the check';
    if (!same(expectation.expected, check.expected)) return 'It tested something other than the recorded expectation';
    return null;
  }
}
