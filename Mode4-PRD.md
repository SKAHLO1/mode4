# Mode4 — Product requirements

Version 1.0 • Buildathon edition • Proposed scope

**Can we still trust this build after an agent hands it over, rejects it or repairs it?** Mode4 gives a team a way to answer that question for a specific commit. Select a requirement, follow who owned it and see the observation that justified release. Remove that observation in a private replay and see whether the decision survives.

## 01  Product decision

Build a reusable BAND Desktop factory and a local, read-only replay for the people evaluating it. The factory produces the competition’s required Exposure application. The replay helps explain the factory in practice and after a run. The factory must work with the viewer closed.

The name comes from four actions **Relay → Build → Challenge → Recover**. A clean build can skip recovery. The fourth action gives a team a path back when a change fails. Relay combines planning and coordination so another agent can spend its time on independent checks.

| Seat | Owns | Hands back |
|---|---|---|
| Relay | Scope, full handoffs, ownership and final decision | Clause register, acknowledged assignments and a reason for every hold |
| Forge | Implementation and routine repairs | Full commit ID, changed behavior, local checks and unresolved questions |
| RedTeam | Independent interpretation and verification | An expectation written before reading Forge’s conclusion, then observed results on the exact commit |
| Revive | Recovery, reproducibility and continuity | A clean-build report, recoverable checkpoint and, if reassigned, a replacement commit |

RedTeam means software quality review. It tests agreed behavior in the local development fixture. Revive can take over implementation, so it cannot independently verify a change it authored.

## 02  Who needs this

- **Factory operator** wants to dispatch once and later see why a stage finished or stopped. A transcript alone makes it difficult to connect a decision with the code reviewed.
- **Independent reviewer** needs the original wording, candidate revision and a reproducible check. [BAND routes agent messages by mention](https://docs.band.ai/understand/how-band-works). A human’s view of the room can include context a reviewer never received.
- **Judge or future adopter** wants to reconstruct one decision quickly, then repeat the workflow on a different problem with known cost and limitations.

**Hypothesis.** Making every pass specific to a commit will expose outdated approvals that a checklist would hide. The trade-off is more rechecking. Time and model spend must be measured alongside defects found.

## 03  The moment to design around

Use a fictional game called Pocket Garden. Save a sprout named Pip and restart the game. In the first build, RedTeam finds an empty pot after the restart. Forge reports that it cannot finish the repair. Relay transfers ownership to Revive, which restores the last agreed checkpoint in a separate workspace and submits a correction.

**The pivotal moment comes after the fix.** The new commit looks plausible. The release stays on hold. Only RedTeam’s fresh observation of Pip on the corrected build can clear the requirement. Relay then closes the run.

The viewer lets a judge exclude that last check from the calculation while preserving the recorded decision. The two outcomes appear together. This is a test of what the evidence supports. It does not predict how an agent would have acted in a different run.

## 04  Required behavior

| ID | Priority | Requirement and observable acceptance |
|---|---|---|
| M01 | P0 | Relay maps every current specification section to clause IDs or an explicit rationale for excluding nonbinding text. RedTeam independently reconciles the list. An unexplained omission holds the stage. |
| M02 | P0 | Each delegation directly mentions its recipient and transmits the complete task and current spec, optionally in numbered parts. The recipient acknowledges the complete set and assigned IDs. Missing part 2 of 3 prevents work and triggers a resend. |
| M03 | P0 | Relay records one active writer per scope with an increasing assignment number. Contributors use separate branches or worktrees. Only Relay integrates an active assignment. A late commit remains available for inspection but cannot replace accepted work. |
| M04 | P0 | RedTeam derives expected outcomes independently from clauses. Each result names the candidate, author, reviewer, method, expected and observed outcome and evidence location. A bare “passed” cannot clear the hold. |
| M05 | P0 | A rejection returns to the writer with a minimal reproduction and clause reference. A new candidate invalidates all previous passes for that stage. Recheck the integrated revision, including earlier obligations. |
| M06 | P0 | On an explicit blocker or two failed repairs for the same issue, Relay revokes the old assignment and permits one takeover from the last agreed checkpoint. Another failure ends in a documented block. A clean run needs no takeover. |
| M07 | P0 | Relay closes only after independent passes for all binding clauses, clean startup and required checks on the current revision, with no unresolved conflicts. Show the first unmet condition and every remaining one. |
| M08 | P0 | Reconstruct the decision from ordered evidence offline. Show source references, missing information, revision and owner. Moving the cursor backwards hides later observations. Replay cannot write to BAND, Git or the source log. |
| M09 | P0 | Excluding the final pass shows the recorded verdict and recalculated eligibility separately. Restoring evidence restores the original calculation. Reopening the file clears all simulations. |
| M10 | P1 | Compare two rehearsal runs on elapsed time, total spend, checks repeated and defects caught. Label unavailable data. Never convert unknown values into zero. |

## 05  Decision rules

Use three distinct outcomes. **Hold** means work or evidence remains. **Blocked** means there is no permitted next step under the recovery budget. **Ready** means all recorded release conditions hold. A recorded release message and calculated readiness are separate facts. A mismatch deserves attention.

1. Reduce events in source order up to the selected point. Deduplicate identical IDs. Conflicting copies, missing required references and ambiguous ordering hold the decision.
2. Establish the current scope, acknowledged assignment, active candidate and complete set of binding clauses. Empty scope cannot pass. Retain earlier failures as history.
3. For each clause require an independent, reproducible pass on this candidate after its latest rejection. A changed specification requires a fresh handoff. A changed commit requires fresh verification. Contradictory observations stay open until reconciled explicitly.
4. Require clean startup, cumulative checks and reconciliation on the same revision. Blocked status takes precedence over pending evidence. No numerical confidence score can bypass these checks.

**Limits.** Acknowledging a complete message cannot prove understanding. A second interpretation reduces shared errors but cannot guarantee correctness. A missing log entry proves only that the viewer lacks evidence. Silent-agent recovery requires a verified wake-up mechanism and is outside v1. A silent room may remain stalled.

## 06  Interface and accessibility

Use a four-track score with a common time cursor. A line joins consecutive decisions across seats. The selected event opens a perforated rose-white paper evidence card with the reason, elapsed time, revision and observation. A striped gap marks excluded evidence. Use the same event numbers in the text list and score.

The first screen should answer three questions in order. Can the candidate ship? What changed? Which observation matters? Use a charcoal canvas, dark crimson controls, pale red for failed observations and sage green for confirmed results. Give each seat a distinct friendly AI-generated robot avatar alongside its name in the timeline and evidence panel. Pair every color with text or shape. Respect keyboard focus, reduced motion and zoom. At phone width, stack controls and retain a readable event list.

The accompanying HTML is a synthetic single-requirement design study. Production needs multiple clauses, original evidence links, import validation and accessible errors. Keep controls for replay separate from any operational dispatch surface.

## 07  Validation and launch

Targets below are proposed rehearsal criteria, not measured results.

| Question | Test | Target |
|---|---|---|
| Can a faulty decision slip through? | Run missing-part, stale-pass, self-review, late-writer, conflicting-evidence and exhausted-budget fixtures. | Zero false Ready decisions across all six |
| Can valid work finish? | Run one clean case and one explicit takeover case. | Both finish without human input after dispatch, no artificial rejection in the clean case |
| Does the explanation help? | Ask three first-time viewers to identify the blocking clause and missing check. | At least two answer both within 30 seconds |
| Is the extra work affordable? | Compare three paired toy rehearsals with and without the protocol using the same models and task. | Report median elapsed time and spend, investigate a rise above 25% in either |
| Is evidence traceable? | Sample every release claim in the demo. | Each points to a room event and full revision or an explicit unknown |

Count a recovery only when a transferred assignment leads to an independently verified replacement. Count defects by distinct reproduced failures. Exclude practice interventions from submitted-run metrics and report each run separately.

## 08  Competition boundary

Follow the [official participant guide](https://github.com/band-ai/starfield-buildathon-2026/blob/main/docs/participant-guide.md), especially the sections on stage order, generic mandates, teamwork evidence and recording the room. Factory and teamwork account for 25% each, Exposure performance for 30% and the application for 20%. Keep the application and later-stage delivery ahead of viewer polish.

- Develop the generic workflow in practice. Keep this PRD, the builder brief, synthetic events and replay app outside the judged repository and outside scored seat context. Any standing instructions actually used by seats must be generic and disclosed as required.
- The submitted service must come from the BAND seats. Give only the permitted task, location, working process and current spec. No human solution design, debugging, approvals or retries during a scored stage. Freeze each folder before opening the next specification.
- Preserve genuine commits and complete room exports. Keep raw data local during review. Follow the guide’s credential handling instructions before any public submission. Show genuine handoffs and results in the video. Label any synthetic walkthrough distinctly.
- Document costs, trade-offs and recovery limits in FACTORY.md. The replay is an optional presentation aid. It cannot replace the required application dashboard, room, repository, usage report, presentation or video.

## 09  Demo sequence

Start at the failed observation. Show the difference between the saved sprout and the empty pot. Advance to the replacement commit and pause on Hold. Advance to the independent pass. Exclude that pass and let the audience explain why the recorded decision no longer has support. Restore it and open the source evidence. For a judged video, use a genuine example and omit any step that did not occur.

