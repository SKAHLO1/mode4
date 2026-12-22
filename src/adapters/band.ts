/**
 * Reads a full-session room download from BAND.
 *
 * The outer shape comes from a real download of an unscored practice room (December 2026)
 * and from the buildathon's published checker. The meaning comes only from what a seat
 * stated outright: a `RECORD:` line, and the lists and tables in the same message. Prose
 * is never interpreted. A message without a record is counted and left out. A record that
 * cannot be read becomes an `unread` event, which holds the decision, because it could
 * have been a failure.
 */
import { RecordingError, REQUIRED_SUITES, SEATS, SEAT_NAMES, parseRecording } from '../domain/schema.ts';
import type { Recording, Seat } from '../domain/schema.ts';

const DOWNLOAD_KEYS = ['exportedAt', 'filters', 'messages', 'room', 'scope'];
const MESSAGE_KEYS = ['content', 'id', 'insertedAt', 'messageType', 'senderId', 'senderName', 'senderType'];
const EXCERPT = 1200;

type Json = Record<string, unknown>;
type Fields = Map<string, string>;
type Draft = Json & { kind: string };

interface Message {
  id: string;
  at: number;
  stamp: string;
  text: string;
  /** Null for people, and for agents that are not one of the four seats. */
  seat: Seat | null;
}

/** What earlier records established for one scope of one stage. */
interface ScopeMemory {
  name: string;
  stage: number;
  specId: string | null;
  suites: string[];
  /** The last register, so that sending the same one again is not taken for a change. */
  register: string | null;
  expected: Map<string, string>;
  checkpoints: { id: string; messageId: string; revision: string | null }[];
  /** Failed and passed checks, so a reconciliation can name the ones it settles. */
  checks: { id: string; messageId: string; target: string }[];
}

class Unreadable extends Error {}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const plain = (text: string) => squash(text.replace(/[*`]/g, ''));
const seatNamed = (text: string): Seat | undefined => SEATS.find((seat) => seat === slug(text));
const suiteId = (text: string) => plain(text).toLowerCase().replace(/[.\s-]+$/, '').replace(/[\s-]+/g, '-');

export const looksLikeBandDownload = (value: unknown): value is Json =>
  isObject(value) && ['exportedAt', 'messages', 'room', 'scope'].every((key) => Object.hasOwn(value, key));

/** Expands "D1-D3, S1" to D1, D2, D3, S1. Other words are left out, or refused when `strict`. */
export function clauseIds(text: string, strict = false): string[] {
  const ids = plain(text)
    .split(/[,;]|\band\b/)
    .flatMap((token) => {
      const item = token.trim();
      if (/^[A-Za-z]{1,12}\d{1,4}$/.test(item)) return [item];
      const range = /^([A-Za-z]{1,12})(\d{1,4})\s*(?:-|–|to)\s*([A-Za-z]{0,12})(\d{1,4})$/.exec(item);
      if (!range) {
        if (strict && item !== '') throw new Unreadable(`"${item}" is not a clause or a required check`);
        return [];
      }
      const [, prefix = '', from = '', again = '', to = ''] = range;
      const count = Number(to) - Number(from) + 1;
      if ((again !== '' && again !== prefix) || count < 1 || count > 500) throw new Unreadable(`"${item}" is not a clause range`);
      return Array.from({ length: count }, (_, index) => prefix + String(Number(from) + index).padStart(from.length, '0'));
    });
  return [...new Set(ids)];
}

function readRecords(text: string): Fields[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const found = /^[\s*_`]*RECORD[\s*_`]*:[\s*_`]*(.+?)[\s*_`]*$/.exec(line);
    if (!found?.[1]) return [];
    const fields: Fields = new Map();
    for (const part of found[1].split('|')) {
      const at = part.indexOf('=');
      if (at > 0) fields.set(plain(part.slice(0, at)).toLowerCase(), squash(part.slice(at + 1)));
    }
    return [fields];
  });
}

/** Every Markdown table, as rows keyed by lower-case column name. */
function readTables(text: string): { columns: string[]; rows: { cells: Fields; line: string }[] }[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const split = (line: string) =>
    line
      .replace(/^\||\|$/g, '')
      .split(/(?<!\\)\|/)
      .map((cell) => squash(cell.replaceAll('\\|', '|')));
  const tables = [];
  for (let i = 0; i + 1 < lines.length; i += 1) {
    if (!lines[i]?.startsWith('|') || !/^\|(?:\s*:?-+:?\s*\|)+$/.test(lines[i + 1] ?? '')) continue;
    const columns = split(lines[i] as string).map((name) => plain(name).toLowerCase());
    const rows = [];
    for (i += 2; lines[i]?.startsWith('|'); i += 1) {
      const cells = split(lines[i] as string);
      if (cells.length !== columns.length) throw new Unreadable(`a table row has ${cells.length} cells where ${columns.length} were due`);
      rows.push({ cells: new Map(columns.map((name, at) => [name, cells[at] as string])), line: lines[i] as string });
    }
    tables.push({ columns, rows });
  }
  return tables;
}

/** Relay's clause register: headed groups of "- ID wording" and "- Not binding: reason". */
function readRegister(text: string) {
  const sections: string[] = [];
  const clauses: { id: string; text: string; span: string }[] = [];
  const exclusions: { span: string; rationale: string }[] = [];
  const suites: string[] = [];
  let heading = 'Specification';
  const listed = () => {
    if (!sections.includes(heading)) sections.push(heading);
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const required = /^[-*\s]*\**required checks\**\s*:\**\s*(.+)$/i.exec(line);
    const clause = /^[-*]\s+[*`]*([A-Za-z]{1,12}\d{1,4})[*`]*\s*:?[*`]*\s+(.+)$/.exec(line);
    const excluded = /^[-*]\s+[*`]*(not binding\b.*)$/i.exec(line);
    if (line === '') continue;
    if (required?.[1]) suites.push(...required[1].split(',').map(suiteId).filter(Boolean));
    else if (clause?.[1] && clause[2]) {
      listed();
      clauses.push({ id: clause[1], text: squash(clause[2]), span: heading });
    } else if (excluded?.[1]) {
      listed();
      exclusions.push({ span: heading, rationale: squash(excluded[1]) });
    } else if (!/^[-*]\s/.test(line)) {
      const named = /^[#*\s]*section\s*:\s*(.+?)[*\s]*$/i.exec(line);
      heading = plain(named?.[1] ?? line.replace(/^#+\s*/, '')).slice(0, 120) || heading;
      // A section that is named and then left empty has to show up as an omission.
      if (named) listed();
    }
  }
  return { sections, clauses, exclusions, suites: [...new Set(suites)] };
}

function readMessages(raw: Json): { messages: Message[]; people: number; names: Map<string, string> } {
  const missing = DOWNLOAD_KEYS.filter((key) => !Object.hasOwn(raw, key));
  if (missing.length > 0 || !Array.isArray(raw.messages))
    throw new RecordingError(`This BAND download is incomplete. It has no ${missing.join(', ') || 'message list'}. Download the full session again.`);
  if (raw.scope !== 'full')
    throw new RecordingError('This is a filtered BAND download, so messages may be missing. Choose Download full session and open that file.');

  const issues: { path: string; message: string }[] = [];
  const names = new Map<string, string>();
  const seatIds = new Map<Seat, string>();
  const messages: Message[] = [];
  const seen = new Set<string>();
  let people = 0;
  raw.messages.forEach((item: unknown, index) => {
    const path = `messages[${index}]`;
    const broken = isObject(item) ? MESSAGE_KEYS.filter((key) => typeof item[key] !== 'string') : ['all fields'];
    if (!isObject(item) || broken.length > 0) return void issues.push({ path, message: `cannot be read (${broken.join(', ')})` });
    const at = Date.parse(item.insertedAt as string);
    const id = item.id as string;
    if (Number.isNaN(at)) return void issues.push({ path: `${path}.insertedAt`, message: 'is not a date' });
    if (seen.has(id)) return void issues.push({ path: `${path}.id`, message: 'is used by another message' });
    seen.add(id);
    names.set(item.senderId as string, item.senderName as string);
    const agent = item.senderType === 'Agent';
    const seat = agent ? (seatNamed(item.senderName as string) ?? null) : null;
    if (seat) {
      const known = seatIds.get(seat) ?? (item.senderId as string);
      if (known !== item.senderId) issues.push({ path, message: `is from a second agent named ${item.senderName as string}` });
      seatIds.set(seat, known);
    }
    // Tool calls, thoughts and status updates are not something a seat said to another.
    if (item.messageType !== 'text') return;
    if (!agent) people += 1;
    messages.push({ id, at, stamp: item.insertedAt as string, text: item.content as string, seat });
  });
  if (issues.length > 0) throw new RecordingError('This BAND download has problems. Nothing was loaded.', issues);
  if (!seatIds.has('relay'))
    throw new RecordingError('No agent named Relay spoke in this room. Mode4 reads rooms run by Relay, Forge, RedTeam and Revive.');
  messages.sort((a, b) => a.at - b.at || (a.stamp < b.stamp ? -1 : a.stamp > b.stamp ? 1 : a.id < b.id ? -1 : 1));
  return { messages, people, names };
}

const EVENTS: Record<string, string> = {
  handoff: 'handoff',
  acknowledgment: 'ack',
  acknowledgement: 'ack',
  coverage: 'coverage',
  expectations: 'expectations',
  checkpoint: 'checkpoint',
  submission: 'submission',
  integration: 'integration',
  results: 'results',
  conflict: 'conflict',
  blocker: 'blocker',
  transfer: 'transfer',
  release: 'release',
  stop: 'stop',
};

export function readBandRoom(raw: Json, fallbackTitle: string): Recording {
  const { messages, people, names } = readMessages(raw);
  const room = isObject(raw.room) ? raw.room : {};
  const run = typeof room.id === 'string' && room.id ? room.id : 'band-room';
  const start = messages[0]?.at ?? 0;
  const known = new Set(messages.map((message) => message.id));
  const events: Json[] = [];
  const eventsFrom = new Map<string, string[]>();
  const scopes = new Map<string, ScopeMemory>();
  /** Handoff parts sent before the record that describes them. */
  let pending: { message: Message; order: number; part: number; count: number }[] = [];
  let latest = null as ScopeMemory | null;
  let spoken = 0;
  let unrecorded = 0;
  const silent = new Set<Seat>();
  const heard = new Set<Seat>();

  const readable = (text: string) => text.replace(/@\[\[([^\]]+)\]\]/g, (_, id: string) => `@${names.get(id) ?? 'unknown'}`);
  const partOf = (text: string) => {
    const found = /^[\s#*]*PART\s+(\d{1,3})\s+OF\s+(\d{1,3})\b/im.exec(text);
    return found ? { part: Number(found[1]), count: Number(found[2]) } : null;
  };

  messages.forEach((message, order) => {
    const { seat } = message;
    if (!seat) return;
    spoken += 1;
    const push = (draft: Draft, memory: ScopeMemory | null, from = message, at = order, excerpt = readable(from.text)) => {
      const siblings = eventsFrom.get(from.id) ?? [];
      const id = siblings.length === 0 ? from.id : `${from.id}/${siblings.length + 1}`;
      eventsFrom.set(from.id, [...siblings, id]);
      events.push({
        v: 1,
        run,
        stage: memory?.stage ?? latest?.stage ?? 1,
        seq: at * 10_000 + siblings.length,
        id,
        source: `band:${from.id}`,
        actor: from.seat,
        scope: memory?.name ?? latest?.name ?? 'Not stated',
        atMs: from.at - start,
        excerpt: excerpt.length > EXCERPT ? `${excerpt.slice(0, EXCERPT)}…` : excerpt,
        ...draft,
      });
      return id;
    };

    const records = readRecords(message.text);
    for (const fields of records) {
      try {
        readRecord(message, order, fields, push);
      } catch (problem) {
        if (!(problem instanceof Unreadable)) throw problem;
        push({ kind: 'unread', reason: problem.message }, null);
      }
    }
    if (records.length > 0) heard.add(seat);
    else {
      const part = seat === 'relay' ? partOf(message.text) : null;
      if (part) pending.push({ message, order, ...part });
      else {
        unrecorded += 1;
        silent.add(seat);
      }
    }
  });
  unrecorded += pending.length;

  if (events.length === 0)
    throw new RecordingError(
      'This BAND room was read, but no seat wrote a RECORD line, so there is nothing to replay. Use the current Mode4 mandates, which ask every seat for one.',
    );

  function readRecord(
    message: Message,
    order: number,
    fields: Fields,
    push: (draft: Draft, memory: ScopeMemory | null, from?: Message, at?: number, excerpt?: string) => string,
  ) {
    const optional = (name: string) => {
      const value = fields.get(name);
      return value && !/^(none|n\/a|-)$/i.test(plain(value)) ? value : undefined;
    };
    const need = (name: string) => {
      const value = optional(name);
      if (value === undefined) throw new Unreadable(`the record does not state its ${name}`);
      return value;
    };
    const revisionIn = (text: string) => {
      const found = text.match(/\b(?:[0-9a-f]{64}|[0-9a-f]{40})\b/g) ?? [];
      if (found.length !== 1) throw new Unreadable(found.length > 1 ? 'it names more than one full revision' : 'it does not give a full revision');
      return found[0] as string;
    };
    const assignment = (name = 'assignment') => {
      const value = need(name);
      const number = /#?(\d{1,4})\b/.exec(value);
      if (!number) throw new Unreadable(`"${value}" does not give an assignment number`);
      const owner = value.split(/[,\s]+/).map(seatNamed).find((item) => item !== undefined);
      return { epoch: Number(number[1]), owner };
    };
    const ownerOf = (item: { owner: Seat | undefined }) => {
      if (!item.owner) throw new Unreadable('the assignment does not name its writer');
      return item.owner;
    };
    const clauses = () => {
      const ids = clauseIds(need('clauses'));
      if (ids.length === 0) throw new Unreadable('it lists no clause IDs');
      return ids;
    };
    const words = (name: string) => {
      const value = optional(name);
      if (!value) return [];
      const ids = clauseIds(value);
      return ids.length > 0 ? ids : [plain(value)];
    };
    const cited = (): string[] => (fields.get('supporting messages') ?? '').match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ?? [];
    /** An ID that is not in the room stays, so the engine reports it as missing. */
    const supports = () => cited().flatMap((id) => eventsFrom.get(id) ?? (known.has(id) ? [] : [id]));

    const phrases = plain(need('event')).toLowerCase().split(/,|\band\b/).map((phrase) => phrase.trim());
    const kinds = [...new Set(phrases.flatMap((phrase) => (Object.hasOwn(EVENTS, phrase) ? [EVENTS[phrase] as string] : [])))];
    if (kinds.length !== 1)
      throw new Unreadable(kinds.length > 1 ? 'one record describes more than one event' : `"${need('event')}" is not an event Mode4 knows`);
    const [kind] = kinds;

    const scopeName = plain(need('scope'));
    const statedStage = /\d{1,2}/.exec(fields.get('stage') ?? '')?.[0];
    const inferred = /\bstage[\s-]*(\d{1,2})\b/i.exec(`${scopeName} ${fields.get('specification') ?? ''}`)?.[1];
    const same = [...scopes.values()].findLast((item) => slug(item.name) === slug(scopeName));
    const stage = Number(statedStage ?? inferred ?? same?.stage ?? 1);
    if (stage < 1) throw new Unreadable('the stage must be 1 or greater');
    const key = `${stage}:${slug(scopeName)}`;
    const memory: ScopeMemory = scopes.get(key) ?? {
      name: scopeName,
      stage,
      specId: null,
      suites: [...REQUIRED_SUITES],
      register: null,
      expected: new Map(),
      checkpoints: [],
      checks: [],
    };
    const specId = () => {
      const value = optional('specification') ?? memory.specId;
      if (!value) throw new Unreadable('the record does not state its specification');
      return plain(value);
    };
    const remember = () => {
      scopes.set(key, memory);
      latest = memory;
    };

    switch (kind) {
      case 'handoff': {
        const stated = optional('parts');
        const header = partOf(message.text);
        const count = Number(/\bof\s+(\d{1,3})\b/i.exec(stated ?? '')?.[1] ?? header?.count ?? 1);
        const listed = stated ? (stated.replace(/\bof\s+\d+.*$/i, '').match(/\d{1,3}/g) ?? []).map(Number) : [];
        // The heading says what this message carries. The field can describe the whole set.
        const own = header ? [header.part] : listed.length > 0 ? listed : count === 1 ? [1] : [];
        if (own.length === 0 || own.some((part) => part < 1 || part > count)) throw new Unreadable('it does not say which parts it carries');
        const recipientsOf = (from: Message) => {
          const ids = [...from.text.matchAll(/@\[\[([^\]]+)\]\]/g)].map((found) => seatNamed(names.get(found[1] as string) ?? ''));
          return [...new Set(ids.filter((item) => item !== undefined && item !== from.seat))];
        };
        if (recipientsOf(message).length === 0) throw new Unreadable('the handoff mentions no seat');
        const { epoch, ...rest } = assignment();
        const common = {
          kind: 'assignment',
          specId: specId(),
          epoch,
          owner: ownerOf(rest),
          partCount: count,
          clauses: clauses(),
          baseRevision: revisionIn(optional('base') ?? need('revision')),
        };
        memory.specId = common.specId;
        remember();
        const earlier = message.seat === 'relay' ? pending.filter((item) => item.count === count) : [];
        pending = pending.filter((item) => !earlier.includes(item));
        for (const item of earlier) {
          const recipients = recipientsOf(item.message);
          if (recipients.length > 0) push({ ...common, recipients, parts: [item.part] }, memory, item.message, item.order);
        }
        const register = readRegister(message.text);
        if (register.clauses.length > 0) pushScope(register, common.specId);
        push({ ...common, recipients: recipientsOf(message), parts: own }, memory);
        return;
      }
      case 'ack': {
        const parts = need('parts');
        const count = Number(/\bof\s+(\d{1,3})\b/i.exec(parts)?.[1]);
        const received = (parts.replace(/\bof\s+\d+.*$/i, '').match(/\d{1,3}/g) ?? []).map(Number);
        if (!count) throw new Unreadable('it does not say how many parts there were');
        const { epoch, ...rest } = assignment();
        push(
          {
            kind: 'ack',
            specId: specId(),
            epoch,
            owner: ownerOf(rest),
            recipients: [message.seat],
            partCount: count,
            parts: received,
            clauses: clauses(),
            baseRevision: revisionIn(optional('base') ?? need('revision')),
          },
          memory,
        );
        break;
      }
      case 'coverage':
      case 'conflict': {
        const outcome = plain(need('outcome')).toLowerCase();
        if (outcome !== 'agreed' && outcome !== 'discrepancy') throw new Unreadable('the outcome must be agreed or discrepancy');
        const targets = [...clauseIds(need('clauses')), ...memory.suites.filter((suite) => need('clauses').split(',').map(suiteId).includes(suite))];
        const sources = cited();
        const resolves =
          kind === 'conflict'
            ? memory.checks.filter((check) => targets.includes(check.target) && sources.includes(check.messageId)).map((check) => check.id)
            : [];
        if (kind === 'conflict' && resolves.length === 0) throw new Unreadable('it does not cite the results it settles');
        push(
          {
            kind: 'reconcile',
            specId: specId(),
            subject: kind,
            outcome,
            clauses: targets,
            resolves,
            detail: plain(optional('reason') ?? 'No reason stated'),
            evidenceRef: message.id,
          },
          memory,
        );
        break;
      }
      case 'expectations': {
        const table = readTables(message.text).find((item) => item.columns.includes('clause') && item.columns.includes('expected'));
        const pairs = table
          ? table.rows.flatMap((row) => clauseIds(row.cells.get('clause') ?? '', true).map((clause) => ({ clause, expected: row.cells.get('expected') ?? '' })))
          : readRegister(message.text).clauses.map((item) => ({ clause: item.id, expected: item.text }));
        if (pairs.length === 0) throw new Unreadable('it has no list or table of expected results');
        if (pairs.some((pair) => pair.expected === '')) throw new Unreadable('a clause has no expected result');
        push(
          { kind: 'expectation', specId: specId(), expectations: pairs, interpretation: 'Written by the reviewer in this message', evidenceRef: message.id },
          memory,
        );
        if (message.seat === 'redteam') for (const pair of pairs) memory.expected.set(pair.clause, pair.expected);
        break;
      }
      case 'checkpoint':
      case 'blocker': {
        const { epoch } = assignment();
        const stated = optional('revision');
        const revision = stated ? revisionIn(stated) : null;
        const id = push(
          {
            kind,
            epoch,
            revision,
            completed: words('completed'),
            remaining: words('remaining'),
            reason: plain(kind === 'blocker' ? need('reason') : (optional('reason') ?? 'Checkpoint recorded')),
          },
          memory,
        );
        if (kind === 'checkpoint') memory.checkpoints.push({ id, messageId: message.id, revision });
        break;
      }
      case 'transfer': {
        const next = assignment();
        const old = assignment('revoked');
        const where = need('checkpoint');
        const checkpoint = memory.checkpoints.findLast((item) => where.includes(item.messageId) || (item.revision && where.includes(item.revision)));
        if (!checkpoint) throw new Unreadable('it does not name a recorded checkpoint');
        push(
          {
            kind: 'transfer',
            oldOwner: ownerOf(old),
            newOwner: ownerOf(next),
            revokedEpoch: old.epoch,
            nextEpoch: next.epoch,
            checkpointRef: checkpoint.id,
            reason: plain(need('reason')),
          },
          memory,
        );
        break;
      }
      case 'submission':
      case 'integration': {
        const { epoch, ...rest } = assignment();
        push(
          {
            kind: 'candidate',
            ...(kind === 'integration' ? { title: 'Build integrated' } : {}),
            epoch,
            phase: kind === 'submission' ? 'submitted' : 'integrated',
            revision: revisionIn(need('revision')),
            authors: [ownerOf(rest)],
            clauses: clauses(),
          },
          memory,
        );
        break;
      }
      case 'results': {
        const { epoch } = assignment();
        const revision = revisionIn(need('revision'));
        const table = readTables(message.text).find((item) => ['clause', 'method', 'observed', 'result'].every((name) => item.columns.includes(name)));
        if (!table || table.rows.length === 0) throw new Unreadable('it has no table with Clause, Method, Observed and Result columns');
        // Read every row first, so a broken row cannot leave half a set of results behind.
        const checks = table.rows.flatMap(({ cells, line }) => {
          const cell = (name: string) => cells.get(name) ?? '';
          const verdict = /^(pass|fail)(?:ed)?$/i.exec(plain(cell('result')))?.[1]?.toLowerCase();
          const suite = suiteId(cell('clause'));
          const isSuite = memory.suites.includes(suite);
          const targets = isSuite ? [suite] : clauseIds(cell('clause'), true);
          if (targets.length === 0) throw new Unreadable('a results row names no clause');
          if (!verdict) throw new Unreadable(`the result for ${targets.join(', ')} is not pass or fail`);
          if (cell('method') === '' || cell('observed') === '') throw new Unreadable(`the row for ${targets.join(', ')} is incomplete`);
          return targets.map((target) => {
            const expected = cell('expected') || (isSuite ? 'The check passes' : memory.expected.get(target));
            if (!expected) throw new Unreadable(`${target} has a result, but no expected result was recorded`);
            const matched = verdict === 'pass' && /^as expected\b/i.test(plain(cell('observed')));
            return {
              target,
              line,
              draft: {
                kind: 'check',
                title: `${target} ${verdict === 'pass' ? 'passed' : 'failed'}`,
                epoch,
                specId: specId(),
                ...(isSuite ? { suite: target } : { clause: target }),
                revision,
                method: cell('method'),
                expected,
                observed: matched ? expected : cell('observed'),
                result: verdict,
                evidenceRef: cell('output') || message.id,
              },
            };
          });
        });
        for (const check of checks) {
          const id = push(check.draft, memory, message, order, readable(check.line));
          memory.checks.push({ id, messageId: message.id, target: check.target });
        }
        break;
      }
      case 'release':
      case 'stop': {
        const stated = optional('revision');
        const revision = kind === 'release' || stated ? revisionIn(need('revision')) : null;
        const outstanding = optional('outstanding') ?? (kind === 'stop' ? need('reason') : undefined);
        push(
          {
            kind: kind === 'release' ? 'close' : 'stop',
            verdict: kind === 'release' ? 'released' : 'blocked',
            revision,
            supports: supports(),
            outstanding: outstanding ? [plain(outstanding)] : [],
          },
          memory,
        );
        break;
      }
    }
    remember();

    function pushScope(register: ReturnType<typeof readRegister>, spec: string) {
      const content = JSON.stringify([spec, register]);
      if (memory.register === content) return;
      memory.register = content;
      if (register.suites.length > 0) memory.suites = [...new Set([...REQUIRED_SUITES, ...register.suites])];
      push(
        {
          kind: 'scope',
          specId: spec,
          sections: register.sections,
          clauses: register.clauses,
          exclusions: register.exclusions,
          requiredChecks: register.suites,
        },
        memory,
      );
    }
  }

  const without = SEATS.filter((seat) => silent.has(seat) && !heard.has(seat)).map((seat) => SEAT_NAMES[seat]);
  const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? '' : 's'}`;
  const note = [
    `Read from a BAND room with ${count(spoken, 'seat message')}.`,
    unrecorded > 0 ? `${unrecorded} had no record, so ${unrecorded === 1 ? 'it is' : 'they are'} not shown.` : '',
    without.length > 0 ? `${without.join(', ')} wrote no records.` : '',
    `People sent ${count(people, 'message')}.`,
  ];
  const recording = parseRecording({ format: 'mode4-recording', v: 1, meta: { title: fallbackTitle, origin: 'unknown' }, events });
  const title = typeof room.title === 'string' && room.title.trim() ? room.title.trim().slice(0, 80) : fallbackTitle;
  return { ...recording, meta: { title, origin: 'band-room', originNote: note.filter(Boolean).join(' ') } };
}
