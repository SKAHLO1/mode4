# Rehearsal guide

Two rehearsals show whether the factory works: one clean run, and one recovery after an explicit blocker. Practise the protocol offline first, then in BAND.

## 1. Offline

```powershell
mode4 factory --scenario clean
```

```powershell
mode4 factory --scenario recovery
```

Open the `recording.json` each run prints, using **Open recording** in the app. The writers in these runs are scripted. The commits, process restarts and checks are real. This proves the decision rules. It does not prove that your seats follow their mandates.

## 2. In BAND, clean run

Use the official toy walkthrough in the participant guide. Use a practice room and a practice repository.

1. Create four seats named Relay, Forge, RedTeam and Revive. Give each one its mandate.
2. Replace every `UNSET` line with what that seat actually runs, then run `mode4 check-mandates` on the folder that holds them.
3. Send a direct message to each seat and confirm it replies.
4. Dispatch once with the template. Do not send anything else.

It worked if:

- every seat acknowledged every part before work started
- RedTeam sent its expectations before it read Forge's conclusions
- RedTeam's results name the full revision that Relay released
- nothing was rejected without a reproduced failure

## 3. In BAND, explicit blocker

Repeat with a fresh room and repository. In the practice task, ask Forge to report a blocker after its first rejection. Never put this instruction in a mandate or in a scored run.

It worked if:

- Relay revoked Forge's assignment before Revive started
- Revive started from the named checkpoint, in its own worktree
- RedTeam checked the replacement from scratch, including startup
- Relay closed, or stopped with a reason

## 4. Write down

| Measure | Clean | Recovery |
|---|---|---|
| First to last seat message | | |
| Total model spend | | |
| Checks run, and repeated | | |
| Distinct defects caught | | |
| Human messages after dispatch | | |

Leave unknown values blank. Do not write zero. Compare three paired runs, with and without the protocol, before you claim what it costs.

## What this does not cover

A seat that goes silent stays silent. There is no verified way to wake it, so the run may stall. Treat a stalled rehearsal as a failed rehearsal, and do not describe it as a recovery.
