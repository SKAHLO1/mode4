# Build Mode4

## Start here — instructions for the coding agent

Build the practice kit and offline evidence viewer described in Mode4-PRD.md. Open Mode4.html as the interaction reference. Work in a new standalone mode4 directory outside all competition result folders. This is a development brief. Never load it as a scored seat mandate. Do not build Exposure, read any graded stage materials, post to BAND, publish files or change a real room. Complete the local implementation and tests before reporting any integration dependency.

Use TypeScript, React and Vite with Vitest for the reducer and Playwright for interaction tests, or preserve an equivalent existing stack. Pin a lockfile. No hosted services, API keys, analytics, fonts or remote assets. Keep data in memory. Build the rules before the visual layer. Document install, development, offline build and test commands.

## 1  Deliver this structure

    mode4/
      README.md
      practice/
        mandates/{relay,forge,redteam,revive}.md
        dispatch-template.md
        rehearsal.md
      src/
        domain/{schema,reduce,decision,explain}.ts
        adapters/{fixture,room}.ts
        ui/{Score,Inspector,Decision,EventList,Import}.tsx
      fixtures/
      tests/

Keep practice material and software independent. The agents must be able to perform the protocol using explicit messages and Git alone. Do not require the viewer to assign tasks or authorize work.

## 2  Write four reusable practice mandates

Begin each with Harness, Model and optional Effort lines populated from actual configuration before use. Treat unfilled placeholders as configuration errors. Include scope, direct recipients, evidence required, rejection conditions, recovery limits and stop conditions. Keep all standing instructions generic.

- **Relay** adds every seat before delegation, sends complete numbered task and spec messages to each recipient, retries absent recipients after adding them, and collects acknowledgments. Maintain a clause register with source spans and an assignment ledger. Integrate only the current writer’s revision. Post the integrated full commit to RedTeam and Revive with complete review handoffs. Close or record a blocker.
- **Forge** acknowledges complete inputs, names owned clauses and base commit, makes incremental commits and sends the full candidate revision, changed scope, commands, results and unresolved issues to Relay and RedTeam. Report a blocker with the last safe checkpoint before stopping.
- **RedTeam** records independent expectations from the original wording before reading implementation conclusions. Reconcile clause coverage with Relay. Write and run independent checks against a clean checkout of the proposed release. Send failures directly to Relay and the active writer. Repeat on the final integrated commit. Never approve your own implementation.
- **Revive** independently checks startup and reproducibility while work proceeds. Record checkpoints with base revision, outstanding work, dependencies and reproduction instructions. On explicit transfer, acknowledge the new assignment, work in isolation and submit a replacement. When Revive is the writer, RedTeam performs independent startup and behavior checks.

For every handoff, include the full assignment and original current specification, then append structured metadata. Never substitute a digest, summary, file path or room message ID for the required text. Use literal @handles and ask the recipient to reply directly with received part numbers, scope and gaps. Do not assume seats can see each other’s messages.

## 3  Define the event contract

Use a local normalized format, version 1. Do not assume BAND exports this shape. The synthetic mock uses shortened hashes for display. Real records require full revision IDs. Example normalized observation follows.

```json
{
  "v": 1,
  "run": "practice-07",
  "stage": 1,
  "seq": 12,
  "id": "ev12",
  "source": "fixture:12",
  "kind": "check",
  "actor": "redteam",
  "scope": "garden",
  "epoch": 2,
  "specId": "s1",
  "clause": "R07",
  "revision": "3a904fe01234567890abcdef01234567890abcde",
  "method": "Restart Pocket Garden and check the saved plant name",
  "expected": "Pip",
  "observed": "Pip",
  "result": "pass",
  "evidenceRef": "fixture:12/output"
}
```

Use a discriminated union. Require common identity, order, source and actor fields. Require the following payloads by kind.

| Kind | Required payload |
|---|---|
| scope | specId, binding clauses, source spans, rationale for exclusions, required checks |
| assignment / ack | scope, epoch, owner, recipients, specId, part count and part numbers, base revision |
| expectation / reconcile | clause IDs, interpretation or resolved discrepancy, reviewer and evidence |
| checkpoint / blocker | scope, epoch, last agreed revision, completed work, remaining work, reason |
| transfer | old and new owner, revoked epoch, next epoch, checkpoint reference, reason |
| candidate | active scope and epoch, full integrated revision, authors, covered IDs |
| check | clause or required suite, revision, method, expected, observed, result and evidence reference |
| close / stop | revision if available, recorded verdict, supporting event IDs, outstanding issues |

Require deterministic source order within each run and stage. Reject ambiguous sequences and conflicting duplicate IDs. Keep identical duplicates idempotent. Use a separate revision namespace for each stage. A checkpoint can identify an agreed baseline even if no candidate passed. Without a usable baseline record a blocker.

## 4  Implement a pure decision engine

Expose reduce(events, cursor, excludedIds) and explain(state). Return eligibility, recordedVerdict, reasons[], missingEvidence[], activeOwners, revision, clauseResults and sourceRefs. Keep recordedVerdict from the unmodified prefix. Only the eligibility calculation may exclude observations. Never mutate the original.

1. Validate and partition before reducing. Skip events beyond the cursor. Unknown required facts force Hold. A terminal stop forces Blocked.
2. Reject incomplete part sets and unacknowledged assignments. Only Relay can transfer authority. Increment epoch exactly once. Ignore late writes for selection but retain them in history. Revoke prior eligibility on a transfer.
3. Require a nonempty reconciled scope, latest acknowledged candidate, independent expectation and independent matching pass per clause. Require a clean start and every configured suite on this revision. A new candidate starts with no inherited passes. Failures reopen the clause. Require explicit reconciliation of disagreeing results before rechecking.
4. On a reported blocker or second failed repair for one issue, transfer once. If the replacement fails, stop and record the unresolved evidence. Never infer a crash from elapsed time. Use separate branches and a single integrator. Do not reset, force-push or erase late work.
5. Surface the specific reason for each hold. Preserve an unsupported recorded release as a discrepancy. A decision is a local explanation, never a command.

## 5  Build the replay

Reproduce the four-track score, moving playhead, inspection panel and evidence exclusion in the HTML reference. Use elapsed time labels and event order spacing. Add a clause selector, a complete list of blockers, keyboard navigation and a source excerpt for each observation. Show original and simulated outcomes together. Disable exclusion until the chosen observation exists. Reset simulation when the run changes.

First ship a fixture adapter. Then inspect an authorized practice room export locally, document the observed fields, and map only explicit messages and reliable metadata. Preserve source IDs or JSON pointers. If no sample is available, ship normalized JSON import plus a clear unsupported-format error. Do not invent an export schema or claim live sync. Never execute log content, render imported HTML, follow embedded links automatically or upload transcripts. Limit input to 10 MiB for v1 and explain oversized input. Provide a clear-data action.

## 6  Acceptance suite

| Fixture | Required assertion |
|---|---|
| Clean | No transfer or invented failure. Ready only after all evidence arrives. |
| Missing part | Parts 1 and 3 cannot acknowledge 3 parts. Resending 2 unlocks work after acknowledgment. |
| Omitted clause | Independent review adds the missing obligation and release stays on hold. |
| Old pass | A passes, B replaces A. B stays on hold until freshly checked. |
| Self-review | A replacement author’s own result cannot satisfy independent review. |
| Late writer | Epoch 1 arrives after epoch 2. Selected revision remains unchanged. |
| Budget | Two unsuccessful repairs permit one transfer. Failed replacement yields Blocked. |
| Missing proof | Exclude the last required check. Recorded release remains visible, eligibility changes to Hold. Restore and compare with original. |
| Malformed import | Duplicate conflict, missing order, empty scope and unknown schema never produce Ready. Imported markup remains literal. |
| Replay | Seeking backwards removes future evidence. Refresh discards simulations. No network calls after initial local load. |

Run engine tests, type checks, production build and browser tests at 390 and 1440 px. Test keyboard-only use, visible focus, reduced motion, long revisions and error recovery. Provide exact commands and results, remaining limitations, and the shortest path to replay a fixture. Do not report simulations as real runs.

## 7  Practice and handoff to the operator

Run offline fixtures first. For authorized BAND rehearsals use the [official toy walkthrough](https://github.com/band-ai/starfield-buildathon-2026/blob/main/docs/participant-guide.md#practice-on-the-toy). Separately test an explicit blocker in practice. Measure duration and spend. Capture a real clean outcome too. Verify model and harness metadata, sandbox access, Git identities, Docker readiness and direct mentions before scoring.

For competition setup consult the [participant guide](https://github.com/band-ai/starfield-buildathon-2026/blob/main/docs/participant-guide.md). Transfer only the reviewed generic mandates and permitted dispatch process. Start with empty memory and a separate result repository. Do not carry these fixtures or instructions into scored context. No prewritten stage code, future material or solution choices. The seats do all implementation, review and repair inside BAND. Preserve room and commit history, follow the guide for usage and credential review, and run official submission checks. The offline viewer is optional and must never steer a scored run.
