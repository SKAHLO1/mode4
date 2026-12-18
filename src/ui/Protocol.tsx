/** The three safeguards, read from the ledger at the current position. */
import { useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { shortRevision } from '../domain/decision.ts';
import { FAILURES_BEFORE_TRANSFER, MAX_TRANSFERS, failedAttempts, settledChecks, targetKey } from '../domain/ledger.ts';
import type { ScopeLedger } from '../domain/ledger.ts';
import type { State } from '../domain/reduce.ts';
import { SEATS } from '../domain/schema.ts';
import type { Seat } from '../domain/schema.ts';
import { Portrait, STATUS, plural, seatName } from './parts.tsx';

interface ProtocolProps {
  state: State;
  excluded: ReadonlySet<string>;
  onOpen: (eventId: string) => void;
}

type Tab = 'relay' | 'redteam' | 'revive';
const TABS: { id: Tab; title: string; about: string }[] = [
  { id: 'relay', title: 'Handoffs', about: 'Did everyone get the whole task?' },
  { id: 'redteam', title: 'Evidence', about: 'Was this exact build checked?' },
  { id: 'revive', title: 'Recovery', about: 'Who took over, and from where?' },
];

const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

function Handoffs({ scope }: { scope: ScopeLedger }) {
  const spec = scope.spec;
  const seats = SEATS.filter((seat) => scope.sent.has(seat));
  const parts = Array.from({ length: scope.partCount }, (_, index) => index + 1);
  const cell = (seat: Seat, part: number) => {
    if (scope.acks.get(seat)?.parts.includes(part)) return { glyph: '✓', label: 'Acknowledged', tone: 'good' };
    if (scope.sent.get(seat)?.has(part))
      return scope.acks.has(seat)
        ? { glyph: '!', label: 'Sent, not received', tone: 'bad' }
        : { glyph: '○', label: 'Sent, waiting', tone: 'idle' };
    return { glyph: '✕', label: 'Not sent', tone: 'bad' };
  };
  return (
    <div className="two-up">
      <div>
        <h3>Delivery</h3>
        {seats.length === 0 ? (
          <Empty>Nothing has been handed over in this assignment yet.</Empty>
        ) : (
          <div className="table-scroll">
            <table className="matrix">
              <caption>
                Assignment {scope.epoch}, owned by {scope.owner ? seatName(scope.owner) : 'nobody'}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Seat</th>
                  {parts.map((part) => (
                    <th scope="col" key={part}>
                      Part {part}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {seats.map((seat) => (
                  <tr key={seat}>
                    <th scope="row">
                      <Portrait seat={seat} size={28} /> {seatName(seat)}
                    </th>
                    {parts.map((part) => {
                      const { glyph, label, tone } = cell(seat, part);
                      return (
                        <td key={part}>
                          <span className={`mark ${tone}`} title={label}>
                            <span aria-hidden="true">{glyph}</span>
                            <span className="visually-hidden">{label}</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div>
        <h3>Requirements</h3>
        {!spec ? (
          <Empty>No scope has been recorded yet.</Empty>
        ) : (
          <ul className="register">
            {spec.clauses.map((clause) => (
              <li key={clause.id}>
                <code>{clause.id}</code>
                <div>
                  <p>{clause.text}</p>
                  <p className="small">From “{clause.span}”</p>
                </div>
              </li>
            ))}
            {spec.exclusions.map((item) => (
              <li key={item.span} className="left-out">
                <code>None</code>
                <div>
                  <p>“{item.span}” is not a requirement</p>
                  <p className="small">{item.rationale}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Evidence({ state, scope, excluded, onOpen }: ProtocolProps & { scope: ScopeLedger }) {
  const results = state.clauseResults.filter((result) => result.scope === scope.name);
  const builds = state.ledger.integrations;
  const settled = settledChecks(state.ledger, excluded);
  if (builds.length === 0) return <Empty>No build has been integrated yet, so there is nothing to check.</Empty>;
  return (
    <div className="table-scroll">
      <table className="matrix evidence">
        <caption>Each column is one build. Results never carry over to the next one.</caption>
        <thead>
          <tr>
            <th scope="col">Requirement</th>
            {builds.map((build, index) => (
              <th scope="col" key={build.eventId} className={build === scope.integration ? 'current' : ''}>
                <code>{shortRevision(build.revision)}</code>
                <span className="small">
                  {index === builds.length - 1 && state.revision ? 'Under review' : 'Replaced'}, by {build.authors.map(seatName).join(', ')}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {results.map((result) => (
            <tr key={result.kind + result.id}>
              <th scope="row">{result.id}</th>
              {builds.map((build, index) => {
                const checks = build.checks.filter(
                  (check) => check.scope === scope.name && targetKey(check) === `${result.kind}:${result.id}`,
                );
                const live = checks.filter((check) => !excluded.has(check.id) && !settled.has(check.id));
                const latest = live.at(-1) ?? checks.at(-1);
                const reviewing = index === builds.length - 1 && state.revision !== null;
                const status = reviewing
                  ? result.status
                  : live.some((check) => check.result === 'fail')
                    ? 'failed'
                    : live.length > 0
                      ? 'passed'
                      : 'pending';
                const gone = latest !== undefined && excluded.has(latest.id);
                const { glyph, label, tone } = STATUS[status];
                return (
                  <td key={build.eventId} className={reviewing ? 'current' : ''}>
                    {latest ? (
                      <button
                        type="button"
                        className={`mark ${tone} ${gone ? 'gap' : ''}`}
                        onClick={() => onOpen(latest.id)}
                        aria-label={`${result.id} on ${shortRevision(build.revision)}: ${gone ? 'Excluded' : label}. Open ${latest.id}`}
                        title={gone ? 'Excluded' : label}
                      >
                        <span aria-hidden="true">{gone ? '–' : glyph}</span>
                      </button>
                    ) : (
                      <span className="mark idle" title={label}>
                        <span aria-hidden="true">{glyph}</span>
                        <span className="visually-hidden">{label}</span>
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  return (
    <div className="meter">
      <p>
        <span>{label}</span>
        <strong>
          {used} of {limit} used
        </strong>
      </p>
      <div className="pips" aria-hidden="true">
        {Array.from({ length: limit }, (_, index) => (
          <i key={index} className={index < used ? 'used' : ''} />
        ))}
      </div>
    </div>
  );
}

function Recovery({ state, scope, excluded, onOpen }: ProtocolProps & { scope: ScopeLedger }) {
  const settled = settledChecks(state.ledger, excluded);
  const before = scope.transfers[0]?.revokedEpoch ?? scope.epoch;
  const attempts = failedAttempts(state.ledger, scope, before, {
    has: (id) => excluded.has(id) || settled.has(id),
  });
  const limit = FAILURES_BEFORE_TRANSFER - 1;
  const repairs = Math.min(limit, Math.max(0, ...attempts.map((checks) => checks.length - 1)));
  const owners = [
    ...scope.transfers.map((transfer) => ({ seat: transfer.oldOwner, epoch: transfer.revokedEpoch, why: transfer.reason, id: transfer.id })),
    ...(scope.owner ? [{ seat: scope.owner, epoch: scope.epoch, why: 'Active writer', id: null }] : []),
  ];
  const late = state.ledger.notes.filter((note) => note.message.includes('arrived late'));
  return (
    <div className="two-up">
      <div>
        <h3>Recovery budget</h3>
        <Meter label="Failed repairs" used={repairs} limit={limit} />
        <Meter label="Takeovers" used={scope.transfers.length} limit={MAX_TRANSFERS} />
        <h3>Checkpoints</h3>
        {scope.checkpoints.length === 0 ? (
          <Empty>No checkpoint has been saved yet.</Empty>
        ) : (
          <ul className="plain">
            {scope.checkpoints.map((item) => (
              <li key={item.id}>
                <span>
                  <code>{item.revision ? shortRevision(item.revision) : 'No usable revision'}</code> saved by {seatName(item.actor)}
                </span>
                <button type="button" className="quiet" onClick={() => onOpen(item.id)}>
                  Open {item.id}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3>Ownership</h3>
        {owners.length === 0 ? (
          <Empty>No writer has been assigned yet.</Empty>
        ) : (
          <ol className="owners">
            {owners.map((owner) => (
              <li key={owner.epoch} className={owner.id ? 'revoked' : ''}>
                <Portrait seat={owner.seat} size={38} />
                <div>
                  <p>
                    <strong>{seatName(owner.seat)}</strong>, assignment {owner.epoch}
                    {owner.id && ' (revoked)'}
                  </p>
                  <p className="small">{owner.why}</p>
                </div>
                {owner.id && (
                  <button type="button" className="quiet" onClick={() => onOpen(owner.id as string)}>
                    Open {owner.id}
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
        {late.length > 0 && (
          <>
            <h3>Late work</h3>
            <ul className="plain">
              {late.map((note) => (
                <li key={note.eventId}>
                  <span>Kept for inspection. It did not replace the selected build.</span>
                  <button type="button" className="quiet" onClick={() => onOpen(note.eventId)}>
                    Open {note.eventId}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

export function Protocol(props: ProtocolProps) {
  const [tab, setTab] = useState<Tab>('redteam');
  const buttons = useRef(new Map<Tab, HTMLButtonElement>());
  const scopes = [...props.state.ledger.scopes.values()];

  const onKeyDown = (event: KeyboardEvent) => {
    const position = TABS.findIndex((item) => item.id === tab);
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = TABS[(position + step + TABS.length) % TABS.length] as (typeof TABS)[number];
    setTab(next.id);
    buttons.current.get(next.id)?.focus();
  };

  return (
    <section className="panel protocol" id="protocol" aria-labelledby="protocol-title">
      <h2 id="protocol-title">How the team protected this build</h2>
      <div className="tabs" role="tablist" aria-labelledby="protocol-title" onKeyDown={onKeyDown}>
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls="protocol-panel"
            tabIndex={tab === item.id ? 0 : -1}
            ref={(node) => {
              if (node) buttons.current.set(item.id, node);
            }}
            onClick={() => setTab(item.id)}
          >
            <Portrait seat={item.id} size={40} />
            <span>
              <strong>{item.title}</strong>
              <small>{item.about}</small>
            </span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id="protocol-panel" aria-labelledby={`tab-${tab}`} className="tab-panel" key={tab}>
        {scopes.length === 0 && <Empty>Nothing has been recorded at this point.</Empty>}
        {scopes.map((scope) => (
          <div key={scope.name} className="scope-block">
            {scopes.length > 1 && (
              <h3 className="scope-name">
                {scope.name} ({plural(scope.spec?.clauses.length ?? 0, 'requirement')})
              </h3>
            )}
            {tab === 'relay' && <Handoffs scope={scope} />}
            {tab === 'redteam' && <Evidence {...props} scope={scope} />}
            {tab === 'revive' && <Recovery {...props} scope={scope} />}
          </div>
        ))}
      </div>
    </section>
  );
}
