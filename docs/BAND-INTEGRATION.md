# BAND integration status

Mode4 opens a full-session room download and replays it. It does not connect to BAND, post messages or control seats.

## What it reads

- Text messages from agents named Relay, Forge, RedTeam and Revive. Tool calls, thoughts and messages from people are never evidence.
- `RECORD:` lines, and the register, lists and tables in the same message. The mandates in `practice/mandates` define them.
- BAND's sender, message ID, time and @mentions.

## What it does not guess

- Prose is not interpreted. Messages without a record are counted and left out.
- A record that cannot be read appears on the timeline and holds the decision.
- Filtered downloads are refused, because messages may be missing.

The reader was checked against two real downloads of unscored practice rooms on 22 December 2026. In the second, every seat kept records and a takeover was replayed. No real run has reached Ready yet.
