import budget from '../../fixtures/budget.json';
import clean from '../../fixtures/clean.json';
import conflict from '../../fixtures/conflict.json';
import lateWriter from '../../fixtures/late-writer.json';
import localRecovery from '../../fixtures/local-recovery.json';
import missingPart from '../../fixtures/missing-part.json';
import omittedClause from '../../fixtures/omitted-clause.json';
import recovery from '../../fixtures/recovery.json';
import selfReview from '../../fixtures/self-review.json';
import stalePass from '../../fixtures/stale-pass.json';
import { parseRecording, partition } from '../domain/schema.ts';
import type { Mode4Event, Recording, RecordingMeta } from '../domain/schema.ts';

/** One run and stage, ready to replay. */
export interface Track {
  id: string;
  meta: RecordingMeta;
  stage: number;
  run: string;
  events: Mode4Event[];
  imported: boolean;
}

export const toTracks = (recording: Recording, prefix: string, imported: boolean): Track[] =>
  partition(recording.events).map((group, index) => ({
    id: `${prefix}-${index}`,
    meta: recording.meta,
    stage: group.stage,
    run: group.run,
    events: group.events,
    imported,
  }));

/** Bundled recordings pass the same validation as imported ones. */
export const bundledTracks: Track[] = Object.entries({
  recovery,
  'local-recovery': localRecovery,
  clean,
  'missing-part': missingPart,
  'omitted-clause': omittedClause,
  'stale-pass': stalePass,
  'self-review': selfReview,
  'late-writer': lateWriter,
  conflict,
  budget,
}).flatMap(([name, file]) => toTracks(parseRecording(file), name, false));
