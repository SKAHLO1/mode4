/**
 * An unofficial, offline preview of the buildathon's own `harness check`.
 *
 * It follows the published checker (harness/check.py, read 17 December 2026): layout,
 * mandates, the room download, a mandate per seat, and credentials. It cannot see the
 * track vocabulary, so identifier-shaped words in mandates are warnings here. The
 * official check is the one that counts.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { identifiersIn } from './mandates.ts';

export interface Preflight {
  problems: string[];
  warnings: string[];
}

const EXPORT_KEYS = ['exportedAt', 'filters', 'messages', 'room', 'scope'];
const MESSAGE_KEYS = ['content', 'id', 'insertedAt', 'messageType', 'metadata', 'senderId', 'senderName', 'senderType', 'threadId'];
const SENDER_TYPES = ['Agent', 'User'];
const STAGE_ROOM = /^room-([1-4])\.json$/;
const STAGE_FOLDER = /^stage-[1-4]$/;
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'target', 'dist']);
const TEXT_SUFFIXES = new Set(['.md', '.py', '.txt', '.json', '.jsonl', '.yml', '.yaml', '.toml', '.env', '.cfg', '.ini', '.js', '.ts', '.sh', '.go', '.rb', '.rs', '.java']);
const TEXT_NAMES = new Set(['Dockerfile', '.env', '.envrc', 'Makefile']);
const CONFIG_SUFFIXES = new Set(['.env', '.yml', '.yaml', '.toml', '.cfg', '.ini']);
const SECRETS: [name: string, pattern: RegExp, configOnly: boolean][] = [
  ['bearer-token', /\bbearer\s+(?=[A-Za-z0-9._-]*\d)[A-Za-z0-9._-]{20,}/i, false],
  ['api-key', /\bsk-[A-Za-z0-9._-]{16,}/, false],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/, false],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/, false],
  ['env-assignment', /\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)\s*=\s*\S+/i, true],
  ['url-credentials', /(?<=:\/\/)[^/\s:@"'\\]+:(?!\[redacted\]@)[^/\s@"'\\]+(?=@)/, false],
];

type Json = Record<string, unknown>;
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

function* textFiles(root: string, folder = root): Generator<string> {
  for (const name of readdirSync(folder).sort()) {
    const path = join(folder, name);
    if (isDir(path)) {
      if (!SKIP_DIRS.has(name)) yield* textFiles(root, path);
    } else if (TEXT_SUFFIXES.has(extname(name).toLowerCase()) || TEXT_NAMES.has(name)) yield path;
  }
}

function roomFiles(root: string): string[] {
  if (isFile(join(root, 'room.json'))) return [join(root, 'room.json')];
  return readdirSync(root)
    .filter((name) => STAGE_ROOM.test(name))
    .sort()
    .map((name) => join(root, name));
}

export function preflight(root: string): Preflight {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (!isDir(root)) return { problems: [`${root} is not a folder`], warnings };

  // Layout
  for (const name of ['README.md', 'FACTORY.md'])
    if (!isFile(join(root, name))) problems.push(`${name} is missing. It is where the factory is described`);
  if (!isDir(join(root, 'stage-1'))) problems.push('stage-1/ is missing. Every entry needs one complete stage 1');
  for (const name of readdirSync(root).sort()) {
    const path = join(root, name);
    if (!isDir(path) || SKIP_DIRS.has(name)) continue;
    if (/^stage[-_]/.test(name) && !STAGE_FOLDER.test(name)) {
      problems.push(`${name}/ is not a stage folder the harness will find. Name it stage-1 to stage-4`);
      continue;
    }
    if (!STAGE_FOLDER.test(name)) continue;
    if (existsSync(join(path, '.git')))
      problems.push(`${name}/ is a Git repository of its own, so a clone gets it empty. Delete ${name}/.git and commit the files`);
    if (name === 'stage-1')
      for (const required of ['Dockerfile', 'RUN.md'])
        if (!isFile(join(path, required))) problems.push(`stage-1/${required} is missing. Gate 3 builds stage-1 from it`);
  }
  if (!isFile(join(root, 'usage.json')))
    warnings.push('usage.json is missing. Create it with: python -m harness usage <workspace> --out <repository>/usage.json');

  // Mandates
  const mandateFolder = join(root, 'mandates');
  const mandates = isDir(mandateFolder) ? readdirSync(mandateFolder).filter((name) => name.endsWith('.md')).sort() : [];
  if (!isDir(mandateFolder)) problems.push('gate 1: mandates/ is missing. Every seat needs a mandate file');
  else if (mandates.length < 3) problems.push(`gate 1: ${mandates.length} mandate file(s). Three or more seats are required`);
  for (const name of mandates) {
    const lines = readFileSync(join(mandateFolder, name), 'utf8').split(/\r?\n/);
    for (const field of ['Harness', 'Model']) {
      const line = lines.find((item) => new RegExp(`^[-*_ \\t]*${field}[*_ \\t]*:`, 'i').test(item));
      const value = line?.replace(/^[^:]*:/, '').trim().replace(/^[*_]+|[*_]+$/g, '') ?? '';
      if (!line || value === '') problems.push(`gate 1: mandates/${name} has no ${field}: line. Say which ${field.toLowerCase()} this seat runs`);
      else if (/^(?:UNSET|TODO|TBD|<.*>)$/i.test(value))
        problems.push(`mandates/${name}: ${field} is still "${value}". Write what this seat actually runs`);
    }
    lines.forEach((line, index) => {
      if (/^[-*_ \t]*(Harness|Model|Effort|Provider)[*_ \t]*:/i.test(line)) return;
      for (const term of new Set(identifiersIn(line)))
        warnings.push(`mandates/${name}:${index + 1} contains "${term}". The official check fails it if the track's vocabulary lists it`);
    });
  }

  // Room
  const rooms = roomFiles(root);
  const seats = new Map<string, string>();
  const messages: Json[] = [];
  if (rooms.length === 0)
    problems.push('room.json is missing. In the Band console choose Download, then Download full session, and save it unchanged as room.json');
  else if (rooms[0]?.endsWith('room.json') && readdirSync(root).some((name) => STAGE_ROOM.test(name)))
    problems.push('room.json and room-N.json are both present. Commit one or the other');
  else if (!rooms[0]?.endsWith('room.json'))
    for (const name of readdirSync(root).filter((item) => STAGE_FOLDER.test(item)).sort()) {
      const room = `room-${name.slice(-1)}.json`;
      if (!isFile(join(root, room))) problems.push(`${name}/ has no ${room}. With one room per stage, download each one`);
    }
  for (const path of rooms) {
    const name = relative(root, path);
    let room: unknown;
    try {
      room = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      problems.push(`${name} could not be read (${error instanceof Error ? error.message : 'unknown error'})`);
      continue;
    }
    const list = (room as Json | null)?.messages;
    if (typeof room !== 'object' || room === null || !Array.isArray(list) || !list.every((m) => typeof m === 'object' && m !== null)) {
      problems.push(`${name} could not be read (expected an object whose messages is a list of message objects)`);
      continue;
    }
    const data = room as Json;
    const missing = [
      ...EXPORT_KEYS.filter((key) => !(key in data)),
      ...[...new Set((list as Json[]).flatMap((m) => MESSAGE_KEYS.filter((key) => !(key in m))))].sort(),
    ];
    const senders = [...new Set((list as Json[]).map((m) => String(m.senderType)))].filter((type) => !SENDER_TYPES.includes(type)).sort();
    const shape = [...missing.map((key) => `missing ${key}`), ...senders.map((type) => `senderType ${type}`)];
    if (shape.length > 0) problems.push(`gate 2: ${name} is not an unchanged Band download (${shape.join('; ')})`);
    if ((data.scope ?? 'full') !== 'full') problems.push(`${name} is a filtered download. Use Download full session`);
    for (const message of list as Json[]) {
      if (message.senderId && String(message.senderType ?? '').toLowerCase() === 'agent')
        seats.set(String(message.senderId), String(message.senderName || message.senderId));
      messages.push(message);
    }
  }
  if (rooms.length > 0 && problems.every((problem) => !problem.includes('could not be read'))) {
    if (seats.size < 3) problems.push(`gate 1: the room holds ${seats.size} agent seat(s). Three or more are required`);
    const said = messages.filter((m) => String(m.senderType ?? '').toLowerCase() === 'agent' && m.messageType === 'text');
    const edges = new Set<string>();
    for (const message of said)
      for (const seat of seats.keys())
        if (seat !== message.senderId && String(message.content ?? '').includes(`@[[${seat}]]`))
          edges.add(JSON.stringify([message.senderId, seat]));
    const reciprocal = [...edges].some((edge) => {
      const [from, to] = JSON.parse(edge) as [string, string];
      return edges.has(JSON.stringify([to, from]));
    });
    if (!reciprocal) problems.push("gate 2: two seats must address each other's @handles, with a reply in each direction");
    if (isDir(mandateFolder)) {
      const files = new Set(mandates.map((name) => slug(name.replace(/\.md$/, ''))));
      const unmatched = [...new Set(seats.values())].filter((seat) => !files.has(slug(seat))).sort();
      if (unmatched.length > 0)
        problems.push(`gate 1: no mandate file for ${unmatched.join(', ')}. Name each one after its seat, such as mandates/${slug(unmatched[0] as string) || 'seat'}.md`);
    }
  }

  // Credentials
  for (const path of textFiles(root)) {
    const name = relative(root, path).replaceAll('\\', '/');
    const isRoom = name === 'room.json' || STAGE_ROOM.test(name);
    const config = (CONFIG_SUFFIXES.has(extname(path).toLowerCase()) || TEXT_NAMES.has(name.split('/').at(-1) as string)) && !isRoom;
    const text = readFileSync(path, 'utf8');
    const found = SECRETS.find(([, pattern, configOnly]) => (!configOnly || config) && pattern.test(text));
    if (found)
      problems.push(`${name} looks like it holds a credential (${found[0]}). Remove it, rotate the credential, and rewrite the history that carried it`);
  }

  return { problems, warnings };
}
