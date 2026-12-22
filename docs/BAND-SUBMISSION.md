# Using Mode4 for a BAND submission

Mode4 helps you organize four BAND seats and check your result repository before you submit. It does not build the scored service, post to a room, or submit anything. The seats build the service in their own run.

Read the [participant guide](https://github.com/band-ai/starfield-buildathon-2026/blob/main/docs/participant-guide.md) first. Where it differs from this page, the guide is right.

## 1. Write the mandates

Create your result repository, then:

```powershell
mode4 init "C:\path\to\result-repo" --harness "Claude Code" --model claude-sonnet-5-5 --effort high
```

This writes `mandates/relay.md`, `forge.md`, `redteam.md` and `revive.md`. Use the harness and model each seat really runs. If seats differ, edit each file afterwards. Then:

```powershell
mode4 check-mandates "C:\path\to\result-repo\mandates"
```

## 2. Create the seats

In BAND Desktop, create seats named exactly **Relay**, **Forge**, **RedTeam** and **Revive**. The checker matches each seat's name to a mandate file, ignoring case and punctuation. Give each seat its mandate.

Add the dispatch process from [practice/dispatch-template.md](../practice/dispatch-template.md) to your `FACTORY.md`, in your own words.

## 3. Rehearse

Follow [practice/rehearsal.md](../practice/rehearsal.md) on a toy task in a practice room. You can also run `mode4 factory --scenario recovery` to see the protocol run with real commits.

## 4. Keep Mode4 out of the scored run

- Put only the mandates and your dispatch process in the result repository.
- Do not give the seats this package, its fixtures, its documents or its recordings.
- Do not paste anything from the stage materials into Mode4.

## 5. Check the repository

After the run, download the room with **Download full session** and save it unchanged as `room.json` (or `room-1.json` and so on, one per stage). Create `usage.json` with the buildathon's own tool. Then:

```powershell
mode4 preflight "C:\path\to\result-repo"
```

Preflight follows the published checker (`harness/check.py`, read 17 December 2026). It looks for:

- `README.md`, `FACTORY.md`, `stage-1/` with a `Dockerfile` and `RUN.md`, and stage folders named `stage-1` to `stage-4` that are not Git repositories themselves
- three or more mandates, each with a real `Harness:` and `Model:` line
- an unchanged, unfiltered room download with three or more agent seats
- two seats addressing each other's `@` handle in text messages, in both directions
- a mandate file for every seat
- credentials, such as API keys, tokens, and `NAME=value` secrets in configuration files

On 23 test repositories it reported the same problems as the official checker's own functions. It cannot see track materials, so it does not check a track's stage list, its vocabulary (identifier-like words in mandates are shown as warnings instead), a stage 1 built for another track, disallowed models, or a track's live dossier file. It does not build stage 1. It is stricter in one place: it reports `UNSET` or `TODO` as a setting, which the official check accepts.

**Preflight is unofficial.** Always run the official check before you submit:

```powershell
python -m harness check "C:\path\to\result-repo" --track <track>
```
