import type { Track } from '../adapters/fixture.ts';
import { shortRevision } from '../domain/decision.ts';
import type { Explanation } from '../domain/explain.ts';
import type { State } from '../domain/reduce.ts';
import type { Mode4Event } from '../domain/schema.ts';
import planter from '../img/planter.webp';
import sprout from '../img/sprout.webp';
import { Portrait, RECORDED, VERDICT, plural, seatName } from './parts.tsx';

const ORIGIN = {
  synthetic: 'Demonstration data',
  'local-run': 'Local practice run',
  'band-room': 'BAND room download',
  unknown: 'Source not stated',
} as const;

interface HeroProps {
  track: Track;
  state: State;
  explanation: Explanation;
  visible: readonly Mode4Event[];
  excludedCount: number;
  playing: boolean;
}

export function Hero({ track, state, explanation, visible, excludedCount, playing }: HeroProps) {
  const { meta } = track;
  const mark = VERDICT[state.eligibility];
  const recorded = state.recordedVerdict;
  const lastLook = meta.scene
    ? visible.findLast((event) => event.kind === 'check' && event.clause === meta.scene?.clause)
    : undefined;
  const empty = lastLook?.kind === 'check' && lastLook.result === 'fail';
  const fromBand = meta.origin === 'band-room';
  const note = track.imported && !fromBand
    ? `This file describes itself as: ${ORIGIN[meta.origin].toLowerCase()}. Mode4 cannot confirm that.`
    : meta.originNote;

  return (
    <section className={`hero ${meta.scene ? 'has-scene' : ''}`} aria-labelledby="run-title">
      {meta.scene && (
        <div className="scene" aria-hidden="true">
          <img src={planter} alt="" />
          <img src={sprout} alt="" className={empty ? 'gone' : ''} data-testid="sprout" />
        </div>
      )}
      <div className="hero-copy">
        <span className={`origin origin-${track.imported ? 'unknown' : meta.origin}`}>
          {track.imported && !fromBand ? 'Imported file' : ORIGIN[meta.origin]}
        </span>
        <h1 id="run-title">{meta.title}</h1>
        {meta.question && <p className="question">{meta.question}</p>}
        {note && <p className="origin-note">{note}</p>}
      </div>
      <div className="verdict" aria-live={playing ? 'off' : 'polite'}>
        <p className="verdict-label">
          {excludedCount > 0 ? `Simulated without ${plural(excludedCount, 'result')}` : 'What the evidence supports'}
        </p>
        <p className={`verdict-word ${mark.tone}`} key={state.eligibility} data-testid="eligibility">
          <span className="verdict-mark" aria-hidden="true">
            {mark.glyph}
          </span>
          {explanation.label}
        </p>
        <p className="verdict-why" data-testid="summary">
          {explanation.summary}
        </p>
        <p className="recorded" data-testid="recorded">
          <span>Relay recorded</span>
          <strong>
            {RECORDED[recorded.verdict]}
            {recorded.revision && <code> {shortRevision(recorded.revision)}</code>}
          </strong>
        </p>
        {explanation.unsupportedRelease && <p className="mismatch">This evidence does not support the recorded release.</p>}
      </div>
    </section>
  );
}

export function Conditions({ state, onOpen }: { state: State; onOpen: (eventId: string) => void }) {
  const { reasons } = state;
  return (
    <section className="panel conditions" aria-labelledby="conditions-title">
      <div className="panel-head">
        <h2 id="conditions-title">What is still open</h2>
        <span className="count">{plural(reasons.length, 'condition')}</span>
      </div>
      {reasons.length === 0 ? (
        <p className="all-clear">
          <span aria-hidden="true">✓</span> Nothing is open. Every requirement has independent evidence on this revision.
        </p>
      ) : (
        <ol>
          {reasons.map((reason, index) => (
            <li key={`${reason.code}-${reason.scope}-${reason.target}-${reason.eventId}`}>
              <Portrait seat={reason.who} size={34} />
              <div>
                <p className="condition-message">
                  {index === 0 && <span className="next-tag">Next</span>}
                  {reason.message}
                </p>
                <p className="condition-action">
                  {seatName(reason.who)}: {reason.action}
                </p>
              </div>
              {reason.eventId && (
                <button type="button" className="quiet" onClick={() => onOpen(reason.eventId as string)}>
                  Open {reason.eventId}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
