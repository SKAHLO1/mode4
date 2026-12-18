import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { clausesOf, titleOf } from '../domain/explain.ts';
import { SEATS } from '../domain/schema.ts';
import type { Mode4Event } from '../domain/schema.ts';
import { Portrait, formatElapsed, plural, seatName, toneOf } from './parts.tsx';

/** Keeps very long recordings responsive. */
export const PAGE = 120;
export const pageOf = (index: number) => Math.floor(index / PAGE) * PAGE;

interface ScoreProps {
  events: readonly Mode4Event[];
  index: number;
  excluded: ReadonlySet<string>;
  focus: string | null;
  longest: number;
  playing: boolean;
  speed: number;
  onSeek: (index: number) => void;
  onPlay: () => void;
  onSpeed: (speed: number) => void;
}

export function Score({ events, index, excluded, focus, longest, playing, speed, onSeek, onPlay, onSpeed }: ScoreProps) {
  const start = pageOf(index);
  const page = events.slice(start, start + PAGE);
  const current = events[index] as Mode4Event;
  const scroller = useRef<HTMLDivElement>(null);
  const dots = useRef(new Map<number, HTMLButtonElement>());
  const last = events.length - 1;

  const x = (position: number) => ((position - start + 0.5) / page.length) * 100;
  const y = (event: Mode4Event) => 12.5 + 25 * SEATS.indexOf(event.actor);
  const dimmed = (event: Mode4Event) => focus !== null && clausesOf(event).length > 0 && !clausesOf(event).includes(focus);

  // Keep the cursor in view without moving the page itself.
  useEffect(() => {
    const box = scroller.current;
    const dot = dots.current.get(index);
    if (!box || !dot) return;
    const left = dot.offsetLeft;
    if (left < box.scrollLeft + 40 || left > box.scrollLeft + box.clientWidth - 60)
      box.scrollTo({ left: left - box.clientWidth / 2 });
  }, [index]);

  const onKeyDown = (event: KeyboardEvent) => {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: last,
    };
    const target = moves[event.key];
    if (target === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const next = Math.min(last, Math.max(0, target));
    onSeek(next);
    requestAnimationFrame(() => dots.current.get(next)?.focus({ preventScroll: true }));
  };

  return (
    <section className="score" aria-labelledby="score-title">
      <div className="panel-head">
        <h2 id="score-title">Agent timeline</h2>
        <span className="count" data-testid="position">
          Event {index + 1} of {events.length}
        </span>
      </div>
      <div className="chart">
        <ul className="lanes">
          {SEATS.map((seat) => (
            <li key={seat}>
              <Portrait seat={seat} size={44} />
              <span>{seatName(seat)}</span>
            </li>
          ))}
        </ul>
        <div className="plot-scroll" ref={scroller}>
          <div
            className="plot"
            style={{ '--count': page.length } as React.CSSProperties}
            role="group"
            aria-label="Events in order. Use the arrow keys to move."
            onKeyDown={onKeyDown}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {SEATS.map((seat, lane) => (
                <line key={seat} className="lane" x1="0" x2="100" y1={12.5 + 25 * lane} y2={12.5 + 25 * lane} />
              ))}
              {page.slice(1).map((event, offset) => {
                const position = start + offset + 1;
                const from = events[position - 1] as Mode4Event;
                const [x1, x2, y1, y2] = [x(position - 1), x(position), y(from), y(event)];
                const middle = (x1 + x2) / 2;
                const gap = excluded.has(event.id) || excluded.has(from.id);
                const state = position > index ? 'later' : gap ? 'gap' : toneOf(event);
                return (
                  <path key={event.id} className={`link ${state}`} d={`M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`} />
                );
              })}
            </svg>
            <div className="playhead" style={{ left: `${x(index)}%` }} aria-hidden="true" />
            {page.map((event, offset) => {
              const position = start + offset;
              const later = position > index;
              const gone = excluded.has(event.id) && !later;
              const label = later
                ? `Event ${position + 1}, ${seatName(event.actor)}, not reached yet`
                : `Event ${position + 1}, ${seatName(event.actor)}, ${titleOf(event)}${gone ? ', excluded' : ''}`;
              return (
                <button
                  key={event.id}
                  type="button"
                  ref={(node) => {
                    if (node) dots.current.set(position, node);
                    else dots.current.delete(position);
                  }}
                  className={`dot seat-${event.actor} ${later ? 'later' : toneOf(event)} ${gone ? 'gap' : ''} ${
                    position === index ? 'active' : ''
                  } ${dimmed(event) ? 'dim' : ''}`}
                  style={{ left: `${x(position)}%`, top: `${y(event)}%` }}
                  tabIndex={position === index ? 0 : -1}
                  aria-label={label}
                  aria-current={position === index ? 'step' : undefined}
                  onClick={() => onSeek(position)}
                >
                  {position + 1}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="transport">
        <button type="button" className="play" onClick={onPlay} aria-label={playing ? 'Pause replay' : 'Play replay'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5l11 7-11 7z'} />
          </svg>
        </button>
        <button type="button" className="step" onClick={() => onSeek(index - 1)} disabled={index === 0} aria-label="Previous event">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path className="stroke" d="M14.5 6l-6 6 6 6" />
          </svg>
        </button>
        <button type="button" className="step" onClick={() => onSeek(index + 1)} disabled={index === last} aria-label="Next event">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path className="stroke" d="M9.5 6l6 6-6 6" />
          </svg>
        </button>
        <input
          type="range"
          min={0}
          max={last}
          value={index}
          disabled={last === 0}
          aria-label="Position in the run"
          aria-valuetext={`Event ${index + 1} of ${events.length}, ${titleOf(current)}`}
          style={{ '--filled': `${last === 0 ? 100 : (index / last) * 100}%` } as React.CSSProperties}
          onChange={(event) => onSeek(Number(event.target.value))}
        />
        <time>{formatElapsed(current.atMs, longest)}</time>
        <label className="speed">
          <span className="visually-hidden">Playback speed</span>
          <select value={speed} onChange={(event) => onSpeed(Number(event.target.value))}>
            <option value={1}>1×</option>
            <option value={2}>2×</option>
            <option value={4}>4×</option>
          </select>
        </label>
      </div>
      {events.length > PAGE && (
        <p className="page-note">
          Showing events {start + 1} to {start + page.length} of {plural(events.length, 'event')}. Move the cursor to see others.
        </p>
      )}
    </section>
  );
}
