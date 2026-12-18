import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { writeMandates } from '../../src/band/mandates.ts';
import { preflight } from '../../src/band/preflight.ts';

const SEATS = { a: 'Relay', b: 'Forge', c: 'RedTeam', d: 'Revive' };
const message = (id: string, from: keyof typeof SEATS, content: string, messageType = 'text') => ({
  content,
  id,
  insertedAt: '2026-12-01T10:00:00Z',
  messageType,
  metadata: {},
  senderId: from,
  senderName: SEATS[from],
  senderType: 'Agent',
  threadId: null,
});
const room = (messages = [message('1', 'a', 'Over to you @[[b]]'), message('2', 'b', 'Done, @[[a]]'), message('3', 'c', 'ok'), message('4', 'd', 'ok')]) => ({
  exportedAt: '2026-12-01T12:00:00Z',
  filters: {},
  messages,
  room: { name: 'Practice' },
  scope: 'full',
});

let repo = '';
const write = (path: string, text: string | object) => {
  mkdirSync(join(repo, path, '..'), { recursive: true });
  writeFileSync(join(repo, path), typeof text === 'string' ? text : JSON.stringify(text));
};
const fresh = () => {
  repo = mkdtempSync(join(tmpdir(), 'mode4-preflight-'));
  write('README.md', '# Team');
  write('FACTORY.md', '# Factory');
  write('usage.json', '{}');
  write('stage-1/Dockerfile', 'FROM scratch');
  write('stage-1/RUN.md', 'docker build .');
  write('room.json', room());
  writeMandates(repo, { harness: 'Claude Code', model: 'claude-sonnet-5-5' });
};
afterEach(() => rmSync(repo, { recursive: true, force: true }));

it('passes a complete repository', () => {
  fresh();
  expect(preflight(repo)).toEqual({ problems: [], warnings: [] });
});

it.each<[string, () => void, RegExp]>([
  ['a missing FACTORY.md', () => rmSync(join(repo, 'FACTORY.md')), /FACTORY\.md is missing/],
  ['a missing RUN.md', () => rmSync(join(repo, 'stage-1/RUN.md')), /stage-1\/RUN\.md is missing/],
  ['a stage folder that is its own repository', () => write('stage-2/.git/HEAD', 'x'), /stage-2\/ is a Git repository/],
  ['a misnamed stage folder', () => write('stage_2/a.txt', 'x'), /stage_2\/ is not a stage folder/],
  ['an unset model', () => write('mandates/forge.md', 'Harness: X\nModel: UNSET\n'), /Model is still "UNSET"/],
  ['a missing harness line', () => write('mandates/forge.md', 'Model: X\n'), /no Harness: line/],
  ['an edited room', () => write('room.json', { messages: [] }), /not an unchanged Band download/],
  ['a filtered room', () => write('room.json', { ...room(), scope: 'filtered' }), /filtered download/],
  ['no reply in the other direction', () => write('room.json', room([message('1', 'a', '@[[b]]'), message('2', 'b', 'hi'), message('3', 'c', ''), message('4', 'd', '')])), /reply in each direction/],
  ['a mention that only appears in tool output', () => write('room.json', room([message('1', 'a', '@[[b]]'), message('2', 'b', '@[[a]]', 'tool_result'), message('3', 'c', ''), message('4', 'd', '')])), /reply in each direction/],
  ['a seat with no mandate', () => rmSync(join(repo, 'mandates/revive.md')), /no mandate file for Revive/],
  ['a credential', () => write('stage-1/app.py', 'token = "ghp_abcdefghijklmnopqrstuvwxyz0123"'), /stage-1\/app\.py looks like it holds a credential \(github-token\)/],
  ['both kinds of room file', () => write('room-1.json', room()), /both present/],
])('reports %s', (_name, change, expected) => {
  fresh();
  change();
  expect(preflight(repo).problems.join('\n')).toMatch(expected);
});

it('treats NAME=value as a credential only in configuration files', () => {
  fresh();
  write('stage-1/app.py', 'API_KEY = os.environ["API_KEY"]');
  expect(preflight(repo).problems).toEqual([]);
  write('stage-1/.env', 'API_KEY=abc123');
  expect(preflight(repo).problems.join()).toMatch(/env-assignment/);
});

it('warns about identifiers it cannot judge and a missing usage report', () => {
  fresh();
  rmSync(join(repo, 'usage.json'));
  write('mandates/forge.md', 'Harness: A\nModel: B\nRun the order_total check.\n');
  const { problems, warnings } = preflight(repo);
  expect(problems).toEqual([]);
  expect(warnings).toEqual([expect.stringMatching(/usage\.json/), expect.stringMatching(/forge\.md:3 contains "order_total"/)]);
});
