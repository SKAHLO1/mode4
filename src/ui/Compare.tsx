import { useMemo, useState } from 'react';
import type { Track } from '../adapters/fixture.ts';
import { explain, runStats } from '../domain/explain.ts';
import { reduce } from '../domain/reduce.ts';
import { formatElapsed } from './parts.tsx';

const UNKNOWN = 'Not recorded';

export function Compare({ tracks, current }: { tracks: readonly Track[]; current: Track }) {
  const [otherId, setOtherId] = useState<string | null>(null);
  const choices = tracks.filter((track) => track.id !== current.id);
  const other = choices.find((track) => track.id === otherId) ?? choices[0];
  const columns = useMemo(
    () =>
      [current, ...(other ? [other] : [])].map((track) => {
        const state = reduce(track.events);
        return { track, label: explain(state).label, stats: runStats(track.events, state, track.meta.spendUsd) };
      }),
    [current, other],
  );
  const longest = Math.max(0, ...columns.map((column) => column.stats.elapsedMs ?? 0));
  const rows: [string, (column: (typeof columns)[number]) => string][] = [
    ['Final result', (c) => c.label],
    ['Time from first to last event', (c) => (c.stats.elapsedMs === null ? UNKNOWN : formatElapsed(c.stats.elapsedMs, longest))],
    ['Model spend', (c) => (c.stats.spendUsd === null ? UNKNOWN : `$${c.stats.spendUsd.toFixed(2)}`)],
    ['Checks run', (c) => String(c.stats.checks)],
    ['Checks repeated', (c) => String(c.stats.repeatedChecks)],
    ['Defects caught', (c) => String(c.stats.defects)],
    ['Verified recoveries', (c) => String(c.stats.recoveries)],
  ];
  if (!other) return null;
  return (
    <section className="panel compare" id="compare" aria-labelledby="compare-title">
      <div className="panel-head">
        <h2 id="compare-title">Compare two runs</h2>
        <label>
          <span>Compare with</span>
          <select value={other.id} onChange={(event) => setOtherId(event.target.value)}>
            {choices.map((track) => (
              <option key={track.id} value={track.id}>
                {track.meta.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="table-scroll">
        <table className="comparison">
          <thead>
            <tr>
              <td />
              {columns.map(({ track }) => (
                <th scope="col" key={track.id}>
                  {track.meta.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, read]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {columns.map((column) => {
                  const value = read(column);
                  return (
                    <td key={column.track.id} className={value === UNKNOWN ? 'unknown' : ''}>
                      {value}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
