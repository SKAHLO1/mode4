import type { State } from '../domain/reduce.ts';
import { SEAT_NAMES } from '../domain/schema.ts';
import type { Mode4Event, Seat } from '../domain/schema.ts';
import type { TargetResult } from '../domain/decision.ts';
import forge from '../img/forge.webp';
import redteam from '../img/redteam.webp';
import relay from '../img/relay.webp';
import revive from '../img/revive.webp';

const PORTRAITS: Record<Seat, string> = { relay, forge, redteam, revive };

/** Decorative. The seat's name always appears beside it. */
export const Portrait = ({ seat, size = 40 }: { seat: Seat; size?: number }) => (
  <img className={`portrait seat-${seat}`} src={PORTRAITS[seat]} alt="" width={size} height={size} />
);

export const STATUS: Record<TargetResult['status'], { glyph: string; label: string; tone: string }> = {
  passed: { glyph: '✓', label: 'Passed', tone: 'good' },
  failed: { glyph: '✕', label: 'Failed', tone: 'bad' },
  conflict: { glyph: '≠', label: 'Results disagree', tone: 'bad' },
  unsupported: { glyph: '!', label: 'Pass does not count', tone: 'bad' },
  pending: { glyph: '○', label: 'Not checked', tone: 'idle' },
};

export const VERDICT = {
  ready: { glyph: '✓', tone: 'good' },
  hold: { glyph: '||', tone: 'bad' },
  blocked: { glyph: '■', tone: 'bad' },
} as const;

export const RECORDED: Record<State['recordedVerdict']['verdict'], string> = {
  released: 'Released',
  blocked: 'Blocked',
  open: 'No verdict yet',
};

/** Short runs need tenths of a second. Long runs read better as a clock. */
export function formatElapsed(ms: number | null | undefined, longestMs: number): string {
  if (ms === null || ms === undefined) return 'Time not recorded';
  if (longestMs < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const clock = `${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return hours > 0 ? `${hours}:${clock}` : clock;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export const toneOf = (event: Mode4Event): 'good' | 'bad' | 'neutral' => {
  if (event.kind === 'check') return event.result === 'pass' ? 'good' : 'bad';
  if (event.kind === 'close') return 'good';
  if (event.kind === 'stop' || event.kind === 'unread' || event.kind === 'blocker') return 'bad';
  if (event.kind === 'reconcile') return event.outcome === 'agreed' ? 'neutral' : 'bad';
  return 'neutral';
};

export const seatName = (seat: Seat) => SEAT_NAMES[seat];
