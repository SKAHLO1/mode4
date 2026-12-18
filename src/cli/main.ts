/** The mode4 command. */
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { SCENARIOS, runFactory } from '../../factory/factory.ts';
import { checkMandates, writeMandates } from '../band/mandates.ts';
import { preflight } from '../band/preflight.ts';
import { explain, revisionOf, titleOf } from '../domain/explain.ts';
import { SEAT_NAMES } from '../domain/schema.ts';
import { shipped, version } from '../paths.ts';
import { serve } from '../server/serve.ts';

class UsageError extends Error {}

const HELP = `mode4 ${version()}

Usage
  mode4 serve [--host <address>] [--port <number>] [--quiet]
      Serve the replay app. Defaults: 127.0.0.1, port 4174, or HOST and PORT.

  mode4 factory [--scenario <name>] [--out <folder>] [--resume <folder>]
                [--stop-after <steps>] [--forge-command "<cmd>"] [--revive-command "<cmd>"]
                [--writer-timeout <seconds>]
      Run the four-seat protocol locally with real Git commits and checks.
      Scenarios: ${Object.keys(SCENARIOS).join(', ')}

  mode4 init <result repository> [--harness <name>] [--model <id>] [--effort <level>] [--force]
      Write the four BAND seat mandates into mandates/.

  mode4 check-mandates [<folder>]
      Find unfilled settings and problem-specific wording in the four mandates.

  mode4 preflight <result repository>
      Preview the buildathon's offline submission check. Unofficial.

  mode4 --version
`;

const positive = (name: string, value: string | undefined): number | undefined => {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new UsageError(`--${name} needs a whole number, 1 or greater`);
  return number;
};

function factory(args: string[]): number {
  const { values } = parseArgs({
    args,
    options: {
      scenario: { type: 'string', default: 'recovery' },
      out: { type: 'string' },
      resume: { type: 'string' },
      'stop-after': { type: 'string' },
      'forge-command': { type: 'string' },
      'revive-command': { type: 'string' },
      'writer-timeout': { type: 'string' },
    },
  });
  if (values.out && values.resume) throw new UsageError('Use --out for a new run or --resume for an old one, not both');
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const dir = resolve(values.resume ?? values.out ?? join('runs', `${values.scenario}-${stamp}`));
  const stopAfter = positive('stop-after', values['stop-after']);
  const timeout = positive('writer-timeout', values['writer-timeout']);
  const { state } = runFactory({
    dir,
    scenario: values.scenario,
    resume: values.resume !== undefined,
    commands: {
      ...(values['forge-command'] ? { forge: values['forge-command'] } : {}),
      ...(values['revive-command'] ? { revive: values['revive-command'] } : {}),
    },
    ...(stopAfter ? { stopAfter } : {}),
    ...(timeout ? { writerTimeoutMs: timeout * 1000 } : {}),
    warn: (message) => console.warn(message),
    onEvent: (event) =>
      console.log(`${event.id}  ${SEAT_NAMES[event.actor].padEnd(8)}${titleOf(event).padEnd(26)}${revisionOf(event)?.slice(0, 7) ?? ''}`),
  });
  const result = explain(state);
  console.log(`\n${result.label}. ${result.summary}`);
  if (state.recordedVerdict.verdict === 'open') console.log(`The run was interrupted. Continue with: mode4 factory --resume "${dir}"`);
  console.log(`Recording: ${join(dir, 'recording.json')}`);
  // A blocked run is a correct outcome, but scripts should be able to tell it apart.
  return state.recordedVerdict.verdict === 'released' ? 0 : 2;
}

async function serveCommand(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: { host: { type: 'string' }, port: { type: 'string' }, quiet: { type: 'boolean', default: false } },
  });
  const portText = values.port ?? process.env.PORT ?? '4174';
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`"${portText}" is not a port number`);
  const host = values.host ?? process.env.HOST ?? '127.0.0.1';
  const quiet = values.quiet;
  const server = await serve({
    file: shipped('dist', 'index.html'),
    host,
    port,
    version: version(),
    ...(quiet ? {} : { log: (line: string) => console.log(`${new Date().toISOString()} ${line}`) }),
  });
  const address = server.address() as AddressInfo;
  const shown = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  console.log(`Mode4 replay at http://${shown}:${address.port}  (health: /healthz, stop: Ctrl+C)`);
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1')
    console.log('Reachable from other computers. The page holds no secrets, and imported files never leave the browser.');
  return -1;
}

function init(args: string[]): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { harness: { type: 'string' }, model: { type: 'string' }, effort: { type: 'string' }, force: { type: 'boolean', default: false } },
  });
  const [repo] = positionals;
  if (!repo || positionals.length > 1) throw new UsageError('Name one result repository folder: mode4 init <folder>');
  if (!existsSync(repo)) throw new UsageError(`${repo} does not exist. Create the result repository first`);
  const written = writeMandates(
    resolve(repo),
    {
      ...(values.harness ? { harness: values.harness } : {}),
      ...(values.model ? { model: values.model } : {}),
      ...(values.effort ? { effort: values.effort } : {}),
    },
    values.force,
  );
  console.log(`Wrote ${written.join(', ')}`);
  const unset = checkMandates(join(resolve(repo), 'mandates')).filter((problem) => problem.kind === 'setting');
  if (unset.length > 0) console.log(`\n${unset.length} settings are still UNSET. Edit them, or run init again with --harness, --model and --effort.`);
  console.log('\nNext: name your BAND seats Relay, Forge, RedTeam and Revive, and write README.md and FACTORY.md yourself.');
  console.log('Keep Mode4 itself, its fixtures and its documents out of the result repository.');
  return 0;
}

function checkMandatesCommand(args: string[]): number {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const folder = resolve(positionals[0] ?? shipped('practice', 'mandates'));
  const problems = checkMandates(folder);
  for (const problem of problems) console.log(`${problem.file}:${problem.line}  ${problem.message}`);
  console.log(problems.length === 0 ? 'All four mandates are ready to use.' : `\n${problems.length} to fix before these mandates are used.`);
  return problems.length === 0 ? 0 : 1;
}

function preflightCommand(args: string[]): number {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const [repo] = positionals;
  if (!repo || positionals.length > 1) throw new UsageError('Name one result repository folder: mode4 preflight <folder>');
  const { problems, warnings } = preflight(resolve(repo));
  for (const problem of problems) console.log(`problem  ${problem}`);
  for (const warning of warnings) console.log(`warning  ${warning}`);
  console.log(
    problems.length > 0
      ? `\n${problems.length} problem(s).`
      : '\nNo problems found by this preview. It is not the official check.',
  );
  console.log('Not checked here: the track\'s stages and vocabulary, a stage-1 built for another track, disallowed models,');
  console.log('a track\'s live dossier file, and whether stage-1 builds and serves /health.');
  console.log('Before you submit, run: python -m harness check <repository> --track <track>');
  return problems.length === 0 ? 0 : 1;
}

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case 'serve':
        return await serveCommand(rest);
      case 'factory':
        return factory(rest);
      case 'init':
        return init(rest);
      case 'check-mandates':
        return checkMandatesCommand(rest);
      case 'preflight':
        return preflightCommand(rest);
      case '--version':
      case '-v':
        console.log(version());
        return 0;
      case undefined:
      case '--help':
      case '-h':
      case 'help':
        console.log(HELP);
        return 0;
      default:
        throw new UsageError(`Unknown command "${command}"`);
    }
  } catch (error) {
    const usage = error instanceof UsageError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS');
    console.error(error instanceof Error ? error.message : String(error));
    if (usage) console.error('Run mode4 --help to see every command.');
    return usage ? 64 : 1;
  }
}

// A serve command keeps running, so it returns -1 and leaves the exit code alone.
const code = await main(process.argv.slice(2));
if (code >= 0) process.exitCode = code;
