/**
 * An invented BAND room. Its keys, message types and mention format match a real
 * full-session download. Its words follow the record format in practice/mandates.
 */
export interface RoomMessage {
  content: string;
  id: string;
  insertedAt: string;
  messageType: string;
  metadata: object;
  senderId: string;
  senderName: string;
  senderType: string;
  threadId: null;
}
type Name = 'Relay' | 'Forge' | 'RedTeam' | 'Revive' | 'Owner';

const hex = (n: number) => n.toString(16).padStart(12, '0');
export const messageId = (n: number) => `00000000-0000-4000-8000-${hex(n)}`;
export const SEAT_IDS = { relay: 'seat-relay', forge: 'seat-forge', redteam: 'seat-redteam', revive: 'seat-revive' };
export const BASE = 'a'.repeat(40);
export const FIRST = 'b'.repeat(40);
export const SECOND = 'c'.repeat(40);

const at = (...names: Exclude<Name, 'Owner'>[]) => names.map((name) => `@[[seat-${name.toLowerCase()}]]`).join(' ');
const ALL = at('Forge', 'RedTeam', 'Revive');
const RELAY = at('Relay');
const scope = 'scope = stage 1 bell';

const number = (messages: [Name, string][]): RoomMessage[] =>
  messages.map(([name, content], index) => ({
    content,
    id: messageId(index),
    insertedAt: new Date(Date.UTC(2026, 0, 1, 10, index)).toISOString().replace('Z', '000Z'),
    messageType: 'text',
    metadata: {},
    senderId: name === 'Owner' ? 'person' : `seat-${name.toLowerCase()}`,
    senderName: name,
    senderType: name === 'Owner' ? 'User' : 'Agent',
    threadId: null,
  }));

export const download = (messages: RoomMessage[]) => ({
  exportedAt: '2026-01-01T12:00:00.000Z',
  filters: { participants: [], types: ['text', 'error', 'system'] },
  messages,
  room: { id: 'invented-room', title: 'Invented room' },
  scope: 'full',
});

const REGISTER = `Section: Behaviour
- R1 "The bell rings once."
- R2 "It prints 2."

Section: Background
- Not binding: it only explains the exercise.

Required checks: clean start, cumulative`;

const handoff = (part: number, assignment: string, base: string) =>
  `RECORD: event = handoff | ${scope} | assignment = ${assignment} | specification = v1 | parts = ${part} of 2 | clauses = R1-R2 | base = ${base}`;
const ack = (assignment: string, base: string) =>
  `${RELAY} I have both parts.\n\nRECORD: event = acknowledgment | ${scope} | assignment = ${assignment} | parts = 1, 2 of 2 | clauses = R1, R2 | base = ${base}`;
const table = (rows: string[]) => ['| Clause | Method | Observed | Result | Output |', '|---|---|---|---|---|', ...rows].join('\n');
const clean = '| clean start | Fresh clone | As expected. Two seconds | pass | start.txt |';
const checks = ['| R1 | Ring it | As expected | pass | ring.txt |', '| R2 | Read `out \\| tail` | As expected. Seen twice | pass | print.txt |', '| cumulative | Run all again | As expected | pass | all.txt |'];
const results = (assignment: string, revision: string, rows: string[]) =>
  `${RELAY} Results.\n\n${table(rows)}\n\n**RECORD:** event = results | ${scope} | assignment = ${assignment} | revision = ${revision}`;
const release = (assignment: string, revision: string, sources: number[]) =>
  `${ALL} Released.\n\nRECORD: event = release | ${scope} | assignment = ${assignment} | revision = ${revision} | supporting messages = ${sources.map(messageId).join(', ')}`;

const opening: [Name, string][] = [
  ['Owner', `${RELAY} Build the bell.`],
  // The first part has no record of its own, as real seats have done.
  ['Relay', `${ALL}\n\nPART 1 OF 2: the task.`],
  ['Relay', `${ALL}\n\nPART 2 OF 2: the register.\n\n${REGISTER}\n\n${handoff(2, '#1, Forge', BASE)}`],
  ['Forge', ack('#1, Forge', BASE)],
  ['Revive', ack('#1, Forge', BASE)],
  ['Relay', `${ALL} Noted.\n\nRECORD: event = checkpoint | ${scope} | assignment = #1, Forge | revision = ${BASE} | completed = none | remaining = R1, R2`],
  [
    'RedTeam',
    `${ack('#1, Forge', BASE)}\nRECORD: event = coverage | ${scope} | assignment = #1, Forge | outcome = agreed | clauses = R1, R2\nRECORD: event = expectations | ${scope} | assignment = #1, Forge\n\n| Clause | Expected |\n|---|---|\n| R1 | One ring |\n| R2 | 2 |`,
  ],
];
const submit = (name: 'Forge' | 'Revive', assignment: string, revision: string): [Name, string][] => [
  [name, `${RELAY} Ready.\n\nRECORD: event = submission | ${scope} | assignment = ${assignment} | clauses = R1, R2 | revision = ${revision}`],
  ['Relay', `${ALL} Check it.\n\nRECORD: event = integration | ${scope} | assignment = ${assignment} | clauses = R1, R2 | revision = ${revision}`],
];

/** Message 9 holds RedTeam's results, 10 Revive's, and 11 the release. */
export const run = (): RoomMessage[] =>
  number([
    ...opening,
    ...submit('Forge', '#1, Forge', FIRST),
    ['RedTeam', results('#1, Forge', FIRST, checks)],
    ['Revive', results('#1, Forge', FIRST, [clean])],
    ['Relay', release('#1, Forge', FIRST, [9, 10])],
  ]);

/** Forge is blocked, and Revive's replacement is checked by RedTeam alone. */
export const takeover = (): RoomMessage[] =>
  number([
    ...opening,
    ['Forge', `${RELAY} I am stuck.\n\nRECORD: event = blocker | ${scope} | assignment = #1, Forge | revision = ${BASE} | completed = none | remaining = R1, R2 | reason = The bell is missing`],
    ['Relay', `${ALL} Moving it.\n\nRECORD: event = transfer | ${scope} | revoked = #1, Forge | assignment = #2, Revive | checkpoint = ${BASE} | reason = Forge is blocked`],
    ['Relay', `${ALL}\n\nPART 1 OF 2: the task.\n\n${handoff(1, '#2, Revive', BASE)}`],
    ['Relay', `${ALL}\n\nPART 2 OF 2: the register, again.\n\n${REGISTER}\n\n${handoff(2, '#2, Revive', BASE)}`],
    ['Forge', ack('#2, Revive', BASE)],
    ['Revive', ack('#2, Revive', BASE)],
    ['RedTeam', ack('#2, Revive', BASE)],
    ...submit('Revive', '#2, Revive', SECOND),
    ['RedTeam', results('#2, Revive', SECOND, [...checks, clean])],
    ['Relay', release('#2, Revive', SECOND, [16])],
  ]);
