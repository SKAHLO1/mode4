# Contributing

You need Node.js 22.12 or newer and Git. The browser tests also need Chromium: `npx playwright install chromium`.

```powershell
npm ci
```

```powershell
npm run verify
```

`verify` builds the page and the command, then runs the unit, integration, browser and package tests. Run it before you share a change.

## Layout

| Folder | What is in it |
|---|---|
| `src/domain` | The event contract and the decision engine. No browser or Node code. |
| `src/ui`, `src/App.tsx` | The replay page |
| `src/adapters` | Turning files into recordings |
| `src/cli`, `src/server`, `src/band` | The `mode4` command |
| `factory` | The practice factory and its task |
| `practice` | The seat mandates and the rehearsal and dispatch guides |
| `fixtures` | The demonstration recordings, written by `npm run fixtures` |
| `tests` | Unit, integration and browser tests |

## Rules

- Never hard-code an outcome. A decision must come from events.
- Keep demonstration data labelled as demonstration data.
- Do not add network requests, remote fonts, analytics or runtime dependencies.
- Do not guess what a BAND message means. `src/adapters/band.ts` reads explicit records only, and real room data stays out of the repository.
- Keep the mandates generic. `mode4 check-mandates` must find no problem-specific wording.
- Keep the colours to the crimson palette in `src/app.css`. No purple or orange.
