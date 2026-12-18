import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bundledTracks, toTracks } from './adapters/fixture.ts';
import type { Track } from './adapters/fixture.ts';
import { explain } from './domain/explain.ts';
import { orderEvents } from './domain/ledger.ts';
import { reduce } from './domain/reduce.ts';
import type { Mode4Event, Recording } from './domain/schema.ts';
import { Compare } from './ui/Compare.tsx';
import { Conditions, Hero } from './ui/Decision.tsx';
import { EventList } from './ui/EventList.tsx';
import { Import } from './ui/Import.tsx';
import { Inspector } from './ui/Inspector.tsx';
import { Protocol } from './ui/Protocol.tsx';
import { Score } from './ui/Score.tsx';
import { Simulation } from './ui/Simulation.tsx';
import { STATUS } from './ui/parts.tsx';

const STEP_MS = 1600;
const NOTHING: ReadonlySet<string> = new Set();

export function App() {
  const [imported, setImported] = useState<Track[]>([]);
  const [trackId, setTrackId] = useState(bundledTracks[0]?.id ?? '');
  const [importing, setImporting] = useState(false);
  const imports = useRef(0);
  const tracks = useMemo(() => [...bundledTracks, ...imported], [imported]);
  const track = tracks.find((item) => item.id === trackId) ?? (tracks[0] as Track);

  const onImport = (recording: Recording) => {
    imports.current += 1;
    const added = toTracks(recording, `import-${imports.current}`, true);
    setImported((before) => [...before, ...added]);
    setTrackId(added[0]?.id ?? trackId);
    setImporting(false);
  };
  const onClear = () => {
    setImported([]);
    if (track.imported) setTrackId(bundledTracks[0]?.id ?? '');
    setImporting(false);
  };
  const label = (item: Track) =>
    item.imported ? `${item.meta.title}, ${item.run}, stage ${item.stage}` : item.meta.title;
  const group = (title: string, items: Track[]) =>
    items.length > 0 && (
      <optgroup label={title}>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {label(item)}
          </option>
        ))}
      </optgroup>
    );

  return (
    <>
      <a className="skip" href="#main">
        Skip to the replay
      </a>
      <header className="top">
        <div className="wrap">
          <span className="logo">
            <i aria-hidden="true" />
            Mode4
          </span>
          <nav aria-label="Sections">
            <a href="#protocol">Safeguards</a>
            <a href="#simulation">Simulation</a>
            <a href="#compare">Compare</a>
            <a href="#history">History</a>
          </nav>
          <div className="run-controls">
            <label>
              <span className="visually-hidden">Run to replay</span>
              <select value={track.id} onChange={(event) => setTrackId(event.target.value)}>
                {group('Demonstration data', tracks.filter((item) => !item.imported && item.meta.origin === 'synthetic'))}
                {group('Local practice run', tracks.filter((item) => !item.imported && item.meta.origin === 'local-run'))}
                {group('Imported', imported)}
              </select>
            </label>
            <button type="button" className="secondary" onClick={() => setImporting(true)}>
              Open recording
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="wrap" tabIndex={-1}>
        {/* A new run starts with no simulation and its own cursor. */}
        <Replay key={track.id} track={track} tracks={tracks} />
      </main>
      <footer className="wrap">
        <p>Mode4 works offline. Nothing you open here leaves this device.</p>
        <p>Robot portraits and garden scenes are AI-generated illustrations.</p>
      </footer>
      <Import
        open={importing}
        importedCount={imported.length}
        onClose={() => setImporting(false)}
        onImport={onImport}
        onClear={onClear}
      />
    </>
  );
}

function Replay({ track, tracks }: { track: Track; tracks: readonly Track[] }) {
  const events = useMemo(() => orderEvents(track.events).events, [track]);
  const longest = useMemo(() => events.reduce((most, event) => Math.max(most, event.atMs ?? 0), 0), [events]);
  const last = events.length - 1;
  const [index, setIndex] = useState(last);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(NOTHING);
  const [focus, setFocus] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  const current = events[index] as Mode4Event;
  // The last position also admits conflicting copies, which share an ID or a place.
  const cursor = index === last ? Number.POSITIVE_INFINITY : current.seq;
  const original = useMemo(() => reduce(track.events, cursor), [track, cursor]);
  const state = useMemo(
    () => (excluded.size > 0 ? reduce(track.events, cursor, excluded) : original),
    [track, cursor, excluded, original],
  );
  const explanation = explain(state);
  const visible = useMemo(() => events.slice(0, index + 1), [events, index]);
  const excludedCount = visible.filter((event) => excluded.has(event.id)).length;

  useEffect(() => {
    if (!playing) return;
    if (index >= last) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setIndex(index + 1), STEP_MS / speed);
    return () => clearTimeout(timer);
  }, [playing, index, last, speed]);

  const seek = useCallback(
    (next: number) => {
      setPlaying(false);
      setIndex(Math.min(last, Math.max(0, next)));
    },
    [last],
  );
  const open = useCallback(
    (id: string) => {
      const position = events.findIndex((event) => event.id === id);
      if (position < 0) return;
      seek(position);
      const gentle = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.getElementById('score')?.scrollIntoView({ behavior: gentle ? 'smooth' : 'auto' });
    },
    [events, seek],
  );
  const play = () => {
    if (!playing && index === last) setIndex(0);
    setPlaying(!playing);
  };
  const toggle = (id: string, out: boolean) => {
    setPlaying(false);
    setExcluded((before) => {
      const next = new Set(before);
      if (out) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const results = state.clauseResults.filter(
    (result, position, all) => all.findIndex((item) => item.id === result.id) === position,
  );

  return (
    <>
      <Hero {...{ track, state, explanation, visible, excludedCount, playing }} />
      <div className="requirements" role="group" aria-label="Filter by requirement">
        <button type="button" aria-pressed={focus === null} onClick={() => setFocus(null)}>
          All
        </button>
        {results.map((result) => (
          <button
            key={result.kind + result.id}
            type="button"
            aria-pressed={focus === result.id}
            onClick={() => setFocus(focus === result.id ? null : result.id)}
          >
            <span className={STATUS[result.status].tone} aria-hidden="true">
              {STATUS[result.status].glyph}
            </span>
            {result.id}
            <span className="visually-hidden">, {STATUS[result.status].label}</span>
          </button>
        ))}
        {focus !== null && !results.some((result) => result.id === focus) && (
          <button type="button" aria-pressed="true" onClick={() => setFocus(null)}>
            {focus}
          </button>
        )}
      </div>
      <div className="stage" id="score">
        <Score
          {...{ events, index, excluded, focus, longest, playing, speed }}
          onSeek={seek}
          onPlay={play}
          onSpeed={setSpeed}
        />
        <Inspector event={current} position={index} state={state} excluded={excluded.has(current.id)} longest={longest} />
      </div>
      <div className="stage even">
        <Conditions state={state} onOpen={open} />
        <Simulation
          {...{ visible, excluded, original, explanation }}
          simulated={state}
          originalExplanation={explain(original)}
          onExclude={(id) => toggle(id, true)}
          onRestore={(id) => (id === null ? setExcluded(NOTHING) : toggle(id, false))}
        />
      </div>
      <Protocol state={state} excluded={excluded} onOpen={open} />
      <Compare tracks={tracks} current={track} />
      <EventList {...{ events, index, excluded, focus, longest }} onSeek={seek} />
    </>
  );
}
