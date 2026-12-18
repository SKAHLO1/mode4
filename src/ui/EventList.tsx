import { clausesOf, revisionOf, titleOf } from '../domain/explain.ts';
import { shortRevision } from '../domain/decision.ts';
import type { Mode4Event } from '../domain/schema.ts';
import { PAGE, pageOf } from './Score.tsx';
import { formatElapsed, plural, seatName, toneOf } from './parts.tsx';

interface EventListProps {
  events: readonly Mode4Event[];
  index: number;
  excluded: ReadonlySet<string>;
  focus: string | null;
  longest: number;
  onSeek: (index: number) => void;
}

export function EventList({ events, index, excluded, focus, longest, onSeek }: EventListProps) {
  const start = pageOf(index);
  const rows = events
    .slice(start, Math.min(index + 1, start + PAGE))
    .map((event, offset) => ({ event, position: start + offset }))
    .filter(({ event }) => focus === null || clausesOf(event).includes(focus));
  const later = events.length - index - 1;
  return (
    <section className="history" id="history" aria-labelledby="history-title">
      <div className="panel-head">
        <h2 id="history-title">Event history</h2>
        <span className="count">{later > 0 ? `${plural(later, 'later event')} hidden` : plural(events.length, 'event')}</span>
      </div>
      {start > 0 && <p className="page-note">Events 1 to {start} come before this list. Move the cursor back to see them.</p>}
      {rows.length === 0 ? (
        <p className="empty">No event up to this point mentions {focus}.</p>
      ) : (
        <ol className="events">
          {rows.map(({ event, position }) => {
            const revision = revisionOf(event);
            const tone = toneOf(event);
            return (
              <li key={event.id}>
                <button
                  type="button"
                  className={position === index ? 'selected' : ''}
                  aria-current={position === index ? 'step' : undefined}
                  onClick={() => onSeek(position)}
                >
                  <span className="number">{String(position + 1).padStart(2, '0')}</span>
                  <time>{formatElapsed(event.atMs, longest)}</time>
                  <strong>{seatName(event.actor)}</strong>
                  <span className={`event-title ${tone}`}>
                    {event.kind === 'check' && <span aria-hidden="true">{event.result === 'pass' ? '✓ ' : '✕ '}</span>}
                    {titleOf(event)}
                    {event.kind === 'check' && <em> {clausesOf(event)[0]}</em>}
                    {excluded.has(event.id) && <em className="excluded-tag"> Excluded</em>}
                  </span>
                  <code>{revision ? shortRevision(revision) : ''}</code>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
