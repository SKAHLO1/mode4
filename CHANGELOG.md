# Changelog

## 1.1.2 (22 December 2026)

- A register that is sent again unchanged during a takeover no longer needs a second review.
- The mandates ask for every part number in an acknowledgment.

## 1.1.1 (22 December 2026)

- Each seat signs its commits with its own Git name and email.

## 1.1.0 (22 December 2026)

- Replays a full-session BAND room download from the records its seats write. A record that cannot be read holds the decision.
- The four mandates say how to write those records.
- Relay publishes the released revision to the main branch before it closes.

## 1.0.0 (18 December 2026)

First release for other developers.

### Added

- `mode4`, an installable command with no runtime dependencies:
  - `serve` hosts the replay with security headers, gzip, an ETag, `/healthz`, and a clean stop on SIGTERM and SIGINT.
  - `factory` runs the four-seat practice protocol.
  - `init` writes the four BAND seat mandates into a result repository.
  - `check-mandates` finds unfilled settings and problem-specific wording.
  - `preflight` previews the buildathon's offline submission check. It is unofficial.
- A Docker image that runs as a non-root user, works with a read-only file system, and reports its health.
- Continuous integration on Linux and Windows, and a test that installs the packed tarball.
- Documents: deployment, BAND submission, security and contributing.

### Changed

- `npm run factory` and `npm run check:mandates` now run the same code as the installed command.
- React is bundled into the page, so it is now a development dependency.

### Not included

- Reading a BAND room download. It waits for an authorized practice sample. See [docs/BAND-INTEGRATION.md](docs/BAND-INTEGRATION.md).
