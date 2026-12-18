import { useState } from 'react';
import { clausesOf, titleOf } from '../domain/explain.ts';
import type { Explanation } from '../domain/explain.ts';
import { isExcludable } from '../domain/reduce.ts';
import type { State } from '../domain/reduce.ts';
import type { Mode4Event } from '../domain/schema.ts';
import { RECORDED, VERDICT, plural, seatName } from './parts.tsx';

interface SimulationProps {
  visible: readonly Mode4Event[];
  excluded: ReadonlySet<string>;
  original: State;
  simulated: State;
  originalExplanation: Explanation;
  explanation: Explanation;
  onExclude: (id: string) => void;
  onRestore: (id: string | null) => void;
}

export function Simulation(props: SimulationProps) {
  const { visible, excluded, original, originalExplanation, explanation, simulated, onExclude, onRestore } = props;
  const options = visible.filter((event) => isExcludable(event) && !excluded.has(event.id));
  const active = visible.filter((event) => excluded.has(event.id));
  const [picked, setPicked] = useState<string | null>(null);
  const choice = options.find((event) => event.id === picked) ?? options.findLast((event) => event.kind === 'check') ?? options.at(-1);
  const number = (event: Mode4Event) => visible.indexOf(event) + 1;
  const name = (event: Mode4Event) => {
    const about = event.kind === 'check' ? `${clausesOf(event)[0]}, ` : '';
    return `Event ${number(event)}: ${about}${titleOf(event)}`;
  };

  return (
    <section className={`simulation ${active.length > 0 ? 'on' : ''}`} id="simulation" aria-labelledby="simulation-title">
      <h2 id="simulation-title">{active.length > 0 ? 'The same run with less proof' : 'Would it ship without this result?'}</h2>
      <p className="lede">Leave out one result and see whether the decision still stands. The recording never changes.</p>
      <div className="simulation-form">
        <label>
          <span>Result to leave out</span>
          <select value={choice?.id ?? ''} disabled={!choice} onChange={(event) => setPicked(event.target.value)}>
            {choice ? (
              options.map((event) => (
                <option key={event.id} value={event.id}>
                  {name(event)} ({seatName(event.actor)})
                </option>
              ))
            ) : (
              <option value="">{active.length > 0 ? 'Every result is excluded' : 'No results yet at this point'}</option>
            )}
          </select>
        </label>
        <button type="button" className="primary" disabled={!choice} onClick={() => choice && onExclude(choice.id)}>
          Exclude result
        </button>
      </div>
      {active.length > 0 && (
        <div className="outcome">
          <dl className="side-by-side">
            <div>
              <dt>Recorded run</dt>
              <dd className={VERDICT[original.eligibility].tone} data-testid="original">
                {originalExplanation.label}
              </dd>
              <dd className="small">{RECORDED[original.recordedVerdict.verdict]}</dd>
            </div>
            <div>
              <dt>Simulation</dt>
              <dd className={VERDICT[simulated.eligibility].tone} data-testid="simulated">
                {explanation.label}
              </dd>
              <dd className="small">{explanation.summary}</dd>
            </div>
          </dl>
          <ul className="excluded-list">
            {active.map((event) => (
              <li key={event.id}>
                <span>{name(event)}</span>
                <button type="button" className="quiet" onClick={() => onRestore(event.id)} aria-label={`Restore event ${number(event)}`}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
          {active.length > 1 && (
            <button type="button" className="quiet" onClick={() => onRestore(null)}>
              Restore all {plural(active.length, 'result')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
