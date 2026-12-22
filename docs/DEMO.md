# Demonstration walkthrough

About three minutes. Open `dist/index.html`. This uses demonstration data, so say so at the start.

| Step | Do this | What to point out |
|---|---|---|
| 1 | Select event **14** on the timeline | RedTeam restarted the game. It expected Pip and saw an empty pot. The decision is Hold. |
| 2 | Select **16** | Forge reported a blocker. Relay moved the work to Revive, once, from a saved checkpoint. |
| 3 | Select **22** | The repair is in and looks fine. The decision is still Hold, because nobody has checked this revision. |
| 4 | Open **Evidence** under the timeline | Each build has its own column. The first build's passes did not carry over. |
| 5 | Select **27**, then **28** | RedTeam saw Pip on the repaired build. Only now is it Ready. |
| 6 | Choose **Exclude result** | The recording still says Released. The evidence now says Hold. Ask the audience why. |
| 7 | Choose **Restore** | The original decision returns exactly. |
| 8 | Choose **Out of attempts** in the run list | Two repairs and one takeover failed, so the team stopped. Blocked is a valid result. |

## Show that it is not scripted

```powershell
npm run factory -- --scenario recovery
```

Then choose **Open recording** and pick the `recording.json` it names. The commits in it are real, the game really restarted, and the faulty build really lost Pip. The writers are scripted, and no model or BAND room was involved.

For a judged video, use your own BAND run and leave out any step that did not happen.
