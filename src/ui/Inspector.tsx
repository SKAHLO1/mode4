import { useEffect, useState } from 'react';
import { clausesOf, describe, revisionOf, titleOf } from '../domain/explain.ts';
import type { State } from '../domain/reduce.ts';
import type { Mode4Event } from '../domain/schema.ts';
import { Portrait, formatElapsed, seatName } from './parts.tsx';

/** The stripes encode the event ID and revision, so two tickets only match if they are the same. */
function Barcode({ text }: { text: string }) {
  let hash = 2166136261;
  const bars: { x: number; width: number }[] = [];
  let x = 0;
  for (let index = 0; x < 240; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index % text.length) ^ index, 16777619) >>> 0;
    const width = 1 + (hash % 4);
    bars.push({ x, width });
    x += width + 1 + ((hash >>> 5) % 4);
  }
  return (
    <svg className="barcode" viewBox="0 0 240 30" preserveAspectRatio="none" aria-hidden="true">
      {bars.map((bar) => (
        <rect key={bar.x} x={bar.x} width={bar.width} height="30" />
      ))}
    </svg>
  );
}

function CopyRevision({ revision }: { revision: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (status === 'idle') return;
    const timer = setTimeout(() => setStatus('idle'), 1800);
    return () => clearTimeout(timer);
  }, [status]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(revision);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  };
  return (
    <button type="button" className="copy" onClick={copy} aria-label="Copy the full revision">
      <span role="status">{status === 'copied' ? 'Copied' : status === 'failed' ? 'Select the text to copy it' : 'Copy'}</span>
    </button>
  );
}

const details = (event: Mode4Event): [string, string][] => {
  switch (event.kind) {
    case 'assignment':
      return [['Sent to', event.recipients.map(seatName).join(', ')], ['Parts', `${event.parts.join(', ')} of ${event.partCount}`]];
    case 'ack':
      return [['Parts received', `${event.parts.join(', ') || 'None'} of ${event.partCount}`], ['Assignment', String(event.epoch)]];
    case 'scope':
      return [['Required checks', event.requiredChecks.join(', ') || 'None']];
    case 'expectation':
      return event.expectations.map((entry) => [entry.clause, entry.expected]);
    case 'checkpoint':
    case 'blocker':
      return [['Finished', event.completed.join(', ') || 'Nothing yet'], ['Remaining', event.remaining.join(', ') || 'Nothing']];
    case 'transfer':
      return [
        ['From', `${seatName(event.oldOwner)}, assignment ${event.revokedEpoch}`],
        ['To', `${seatName(event.newOwner)}, assignment ${event.nextEpoch}`],
        ['Checkpoint', event.checkpointRef],
      ];
    case 'candidate':
      return [['Written by', event.authors.map(seatName).join(', ')], ['Assignment', String(event.epoch)]];
    case 'close':
    case 'stop':
      return event.outstanding.length > 0 ? [['Unresolved', event.outstanding.join('. ')]] : [];
    default:
      return [];
  }
};

interface InspectorProps {
  event: Mode4Event;
  position: number;
  state: State;
  excluded: boolean;
  longest: number;
}

export function Inspector({ event, position, state, excluded, longest }: InspectorProps) {
  const revision = revisionOf(event);
  const notes = state.ledger.notes.filter((note) => note.eventId === event.id);
  const concern = clausesOf(event).filter(Boolean);
  const number = String(position + 1).padStart(2, '0');
  const reference = 'evidenceRef' in event ? event.evidenceRef : null;
  return (
    <aside className={`ticket ${excluded ? 'is-excluded' : ''}`} aria-labelledby="ticket-title">
      <div className="ticket-body" key={event.id}>
        <div className="ticket-top">
          <span className="ticket-kind">Evidence</span>
          {concern.length > 0 && (
            <span className="stamp">{concern.length > 3 ? `${concern.length} requirements` : concern.join(' ')}</span>
          )}
        </div>
        <div className="speaker">
          <Portrait seat={event.actor} size={42} />
          <div>
            <strong>{seatName(event.actor)}</strong>
            <time>{formatElapsed(event.atMs, longest)}</time>
          </div>
        </div>
        <h2 id="ticket-title">{titleOf(event)}</h2>
        {excluded && <p className="excluded-note">Excluded from this simulation. The recording is unchanged.</p>}
        <p className="excerpt">{describe(event)}</p>
        {notes.map((note) => (
          <p className="event-note" key={note.message}>
            {note.message}.
          </p>
        ))}
        {event.kind === 'check' ? (
          <>
            {event.excerpt && event.excerpt !== event.method && (
              <p className="method">
                <span>Method</span> {event.method}
              </p>
            )}
            <dl className="facts">
              <div>
                <dt>Expected</dt>
                <dd>{event.expected}</dd>
              </div>
              <div>
                <dt>Observed</dt>
                <dd className={event.result === 'pass' ? 'good' : 'bad'} data-testid="observed">
                  {event.observed}
                </dd>
              </div>
            </dl>
          </>
        ) : (
          details(event).length > 0 && (
            <dl className="rows">
              {details(event).map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )
        )}
      </div>
      <div className="stub">
        {revision && (
          <div className="revision">
            <span>Revision</span>
            <code>{revision}</code>
            <CopyRevision key={revision} revision={revision} />
          </div>
        )}
        <p className="source">
          <span>Source</span> {event.source}
          {reference && (
            <>
              <br />
              <span>Output</span> {reference}
            </>
          )}
        </p>
        <Barcode text={`${event.id}${revision ?? ''}`} />
        <p className="ticket-number">Event {number}</p>
      </div>
    </aside>
  );
}
