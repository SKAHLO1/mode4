# Dispatch template

Send this once, to Relay, as the only human message of the run. Fill every field. Paste the whole specification, not a link to it.

Use it for practice. For a scored stage, check it against the current participant guide first. It must contain only the task, the location, the working process and the current specification.

```text
@Relay You are the lead seat. Build the task below with @Forge, @RedTeam and @Revive,
each working to its own mandate.

Result repository: <ABSOLUTE PATH>
Folder to build in: <FOLDER>
Base revision: <FULL 40 CHARACTER REVISION>
Specification version: <NAME OR NUMBER>

Add every seat to the room before the first handoff. Send each seat the complete task and
the complete specification in numbered parts, and wait for every part to be acknowledged.

Build only what this specification asks for. Commit nowhere else. Keep all history.

Finish with one message that gives the full released revision and the evidence for each
clause, or the reason you stopped and what is unresolved. Do not ask me for input.

Specification, complete:

<PASTE THE WHOLE SPECIFICATION>
```

Before you send it:

- Every mandate has real Harness and Model lines. Run `mode4 check-mandates <folder>`.
- Each seat answers a direct @handle message.
- Saved memory is empty for every seat.
- The result repository is separate from this one.
- Git names, Docker and folder access work for every seat.

After you send it, do not reply, approve, hint or send it again. Doing so makes the run steered.
