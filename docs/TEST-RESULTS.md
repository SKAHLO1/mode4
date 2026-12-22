# Test results

Run on 18 December 2026 with Windows 11, Node.js 22.17.0, Git 2.50.0, Docker 29.10.1 and Chromium (Playwright 1.63.0).

```powershell
npm run verify
```

| Check | Result |
|---|---|
| Type check | Passed |
| Production build | Passed. The page is one 579 kB file. The command is one 90 kB file |
| Unit tests | 77 passed, including init, check-mandates, preflight and the server |
| Factory integration tests | 12 passed |
| Browser tests, 1440 px | 20 passed |
| Browser tests, 390 px | 20 passed |
| Package test on Windows | 14 passed |

The full command takes about two minutes.

## Production checks

| Check | Result |
|---|---|
| Package test on Linux (`node:22` container) | 14 passed |
| Packed tarball | 22 files, about 280 kB, no runtime dependencies. No source, tests or fixtures |
| Installed command | `--version`, `init`, `check-mandates`, `preflight`, `factory --scenario clean` (Ready, real commits) and `serve` all worked from the installed package |
| Docker image | Built. 240 MB. Runs as `node`, with `--read-only` and `--cap-drop ALL`. Health check reports healthy. Stops in under a second |
| Server | Security headers, gzip, ETag and 304, `/healthz`, 404 for other paths, 405 for other methods |
| Preflight against the official checker | 23 test repositories, same problems found in all 23. Run with the checker's own functions and a stub in place of the track materials |

The CI workflow in `.github/workflows/ci.yml` has not run, because this folder is not a Git repository on GitHub.

## Acceptance cases

| Case from the build brief | Result | Where |
|---|---|---|
| Clean | Ready only after the last check | engine, factory |
| Missing part | Held until part 2 is sent again and acknowledged | engine, factory |
| Omitted clause | RedTeam's finding holds the release | engine, factory |
| Old pass | Build B starts with no passes | engine |
| Self-review | The author's pass does not count | engine |
| Late writer | The selected revision does not change | engine, factory |
| Budget | One transfer, then Blocked | engine, factory |
| Missing proof | Recorded release stays visible, evidence says Hold, restoring matches the original | engine, browser |
| Malformed import | Never Ready. Markup stays as text | import, browser |
| Replay | Moving back hides later events. Reload clears the simulation. No network requests | engine, browser |

The six faulty fixtures named in the requirements produced no false Ready decisions.

The browser tests open the built file from disk. They also cover keyboard-only use, visible focus, reduced motion, contrast, long revisions, a 3,028-event file and recovery after a bad import. Every test fails if the page logs an error, makes a network request or scrolls sideways. The phone tests use Chromium at phone size, not a real phone.

## Defects found and fixed while testing

- A second copy of Playwright broke the type check, so the first browser run had tested an old build. The version is now pinned, and the results above are from a clean rebuild.
- The accessibility scan timed out under load, without reporting a problem. It now has more time.
- The timeline hid its first events at 1440 px.

## Not tested

- **Anything in BAND.** No rehearsal has been run, and no room file has been read.
- **The mandates with real agents.** They are written and checked for generic wording only.
- **A real coding agent as a writer.** The command option was tested with stand-in programs.
- **First-time viewers.** The requirements ask for three people to find the blocking clause within 30 seconds.
- **Time and cost** with and without the protocol. No model was used, so there is nothing to report.
- **Firefox, Safari and screen readers.**
- **The official submission checker**, which needs a real room file and result repository.
