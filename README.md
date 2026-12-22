# Mode4

> **Dark Factory Hackathon judges:** our entry is in **[SKAHLO1/exposure-result](https://github.com/SKAHLO1/exposure-result)**. It holds `stage-1/`, `FACTORY.md`, `mandates/`, `room.json` and `usage.json`. This repository is Mode4, the tool we built to replay and check the run.

Can you still trust a build after one agent hands it over, another rejects it and a third repairs it? Mode4 answers that for one exact revision, and shows the evidence behind the answer.

![Mode4 showing a build that is ready, with every agent's steps on a timeline](docs/images/ready.png)

| On hold: the approval was for an older build | Blocked: the team ran out of attempts |
|---|---|
| ![A run on hold](docs/images/hold.png) | ![A blocked run](docs/images/blocked.png) |

These screenshots show the built-in demonstration data. No agents took part in those runs.

It has four independent parts:

- **The replay** is an offline app. Step through a run, see who owned what, and remove a result to find out whether the decision still stands.
- **The practice factory** runs the four-seat protocol on your computer, with real Git commits and real checks.
- **The mandates** are the instructions for running Relay, Forge, RedTeam and Revive as seats in BAND Desktop. They work without the other parts.
- **The `mode4` command** serves the replay, runs the factory, writes the mandates into a result repository, and previews the buildathon's submission check.

Mode4 replays BAND room downloads whose seats kept records. See [docs/BAND-INTEGRATION.md](docs/BAND-INTEGRATION.md).

## Install

Mode4 is not on the npm registry. Build a package once, then install it anywhere with Node.js 22.12 or newer:

```powershell
npm ci
```

```powershell
npm run build
```

```powershell
npm pack
```

```powershell
npm install --global .\mode4-1.1.2.tgz
```

| Command | What it does |
|---|---|
| `mode4 serve` | Serves the replay at http://127.0.0.1:4174, with `/healthz` |
| `mode4 factory --scenario recovery` | Runs the practice factory. Needs Git |
| `mode4 init <repo> --harness … --model …` | Writes the four seat mandates into a result repository |
| `mode4 check-mandates [folder]` | Finds unfilled settings and problem-specific wording |
| `mode4 preflight <repo>` | Previews the buildathon's offline check. Unofficial |

Or skip the install: `dist\index.html` is the whole app in one file and opens from disk. To run it as a container, see [docs/DEPLOY.md](docs/DEPLOY.md).

## Develop

To develop it, you need Node.js 22.12 or newer, and Git. In PowerShell, from this folder:

```powershell
npm ci
```

```powershell
npm run dev
```

Then open http://127.0.0.1:5174.

| Command | What it does |
|---|---|
| `npm run build` | Checks types, writes `dist\index.html` and `bin\mode4.js` |
| `npm run preview` | Serves the built file at http://127.0.0.1:4174 |
| `npm test` | Runs the unit and integration tests |
| `npm run test:e2e` | Runs the browser tests against the built file |
| `npm run test:package` | Packs, installs and uses the package in a temporary folder |
| `npm run verify` | Builds, then runs every test, including the package test |
| `npm run mode4 -- <command>` | Runs the command from source |
| `npm run fixtures` | Writes the demonstration recordings again |
| `npm run factory -- --help` | Lists the practice factory options |
| `npm run check:mandates` | Finds mandate settings you still need to fill in |

The browser tests need Chromium. If it is missing, run `npx playwright install chromium`.

## How a decision is made

The app never stores a verdict. It works one out from the events up to the point you select.

- **Ready**: every release condition is met on this revision.
- **Hold**: work or evidence is missing. The first item listed is what has to happen next.
- **Blocked**: the recovery budget is used, or Relay stopped the run.

| Safeguard | What it enforces |
|---|---|
| Relay | Every section of the specification is mapped. Every part of a handoff is acknowledged. One writer owns the work at a time. |
| RedTeam | Each requirement has a pass on this exact revision, from a seat that did not write it, matching an expectation recorded beforehand. A new revision starts from zero. Conflicting results must be explained and checked again. |
| Revive | Work moves only after a blocker or two failed repairs, once, from the last agreed checkpoint. Another failure ends the run. |

What Relay recorded and what the evidence supports are shown separately. When they differ, the app says so.

## Where the data comes from

Every run is labelled.

- **Demonstration data**: nine invented runs. No agents took part.
- **Local practice run**: one recording made by the practice factory. The commits and checks are real. The writers were scripted.
- **Imported file**: a file you opened. The app shows what the file claims about itself and cannot confirm it.

Imported data stays in memory and is gone when you reload. The built file carries a security policy that blocks network requests.

## Practice factory

```powershell
npm run factory -- --scenario recovery
```

After every event, the factory asks the decision engine what is still missing. The seat responsible acts next. Scenarios inject a fault, such as a build that loses its save file. They do not set the outcome.

| Scenario | Fault | Result |
|---|---|---|
| `clean` | None | Released |
| `recovery` | Forge is blocked and Revive takes over | Released |
| `budget` | Every build is faulty | Blocked |
| `lost-part` | Part of the handoff is lost | Released after it is sent again |
| `omitted-clause` | Relay leaves out a requirement | Released after RedTeam finds it |
| `late-writer` | Forge submits after losing the work | Released without the late build |

Each run is kept in `runs\`, with its repository, messages, check output and `recording.json`. Continue an interrupted run with `--resume <folder>`. The exit code is 0 for released, 2 for blocked or interrupted, and 1 for an error.

To let a coding agent write in place of the script, give it a command. The command runs in the writer's worktree and receives the complete handoff as standard input:

```powershell
npm run factory -- --scenario clean --forge-command "your-agent-command"
```

The command runs with your permissions and may cost money. It has been tested with small stand-in programs, not with a real agent. Its changes are checked like any others.

## Use the four seats in BAND

1. Create seats named Relay, Forge, RedTeam and Revive in BAND Desktop. Give each the matching file from `practice\mandates`.
2. Replace every `UNSET` with the harness, model and effort that seat runs, or let `mode4 init` do it. Then run `mode4 check-mandates`.
3. Rehearse with [practice/rehearsal.md](practice/rehearsal.md).
4. Dispatch with [practice/dispatch-template.md](practice/dispatch-template.md).

For the competition, move only the mandates and the dispatch process into your result repository. Keep this folder, its demonstration data and these documents out of scored seats' context. The seats must build the scored service themselves. Read the [participant guide](https://github.com/band-ai/starfield-buildathon-2026/blob/main/docs/participant-guide.md) first. The whole path, from mandates to `mode4 preflight` and the official `python -m harness check`, is in [docs/BAND-SUBMISSION.md](docs/BAND-SUBMISSION.md).

## Recording format

```json
{
  "format": "mode4-recording",
  "v": 1,
  "meta": { "title": "My run", "origin": "unknown" },
  "events": []
}
```

A bare list of events also works. Events are defined in [src/domain/schema.ts](src/domain/schema.ts), and the files in `fixtures\` are complete examples. Files can be up to 10 MB. Revisions must be complete. Leave out a time or cost you do not know, and the app shows "Not recorded".

The brief left some details open. These are the choices made here:

- A writer's submission and Relay's integration are separate `candidate` events. Only an integrated revision can be released.
- A pass counts only if the observed text equals the expected text, ignoring spaces at either end.
- Every scope must require the `clean-start` and `cumulative` suites.
- The first failure reports a defect. The next two failures of the same item are the two failed repairs.

## Limits

- Matching text shows that a check was recorded as passing. It cannot show that the check was a good one.
- Acknowledging a handoff does not prove it was understood.
- A silent seat cannot be detected or woken, so a run can stall.
- The app trusts what a recording says. It does not look up revisions in Git.

## Documents

- [Demonstration walkthrough](docs/DEMO.md)
- [Test results](docs/TEST-RESULTS.md)
- [BAND integration status](docs/BAND-INTEGRATION.md)
- [BAND submission guide](docs/BAND-SUBMISSION.md)
- [Deployment](docs/DEPLOY.md)
- [Security](SECURITY.md), [Contributing](CONTRIBUTING.md), [Changelog](CHANGELOG.md)

`Mode4-PRD.md`, `Mode4-BUILD.md`, `Mode4.html` and `START-HERE.txt` are the original references and are unchanged.
