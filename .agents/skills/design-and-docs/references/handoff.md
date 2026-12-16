# Continuation handoff

When work pauses, transfers or approaches context compaction, preserve the current state in chat: task, date, absolute workspace, branch/HEAD or unborn status, dirty/new paths, completed outcomes, settled decisions, valid checks, blockers and the next concrete action. Keep temporary evidence paths only when the next runtime can access them. Essential conclusions must remain understandable without those files.

Update an existing authorized PR plan rather than creating a second plan. Lasting research decisions stay in their owning design or issue. Do not commit or push solely to save progress unless already authorized. Completed work needs no extra handoff file.

## Resume by ID

Start with the requested issue or PR, even if the previous chat is unavailable. Read current requirements, linked design and review, open PR and its checklist, source and target SHAs and checks. Find the [actual checkout](../../dev-cycle/references/task-worktree.md) and compare its index, working files and untracked inputs with the handoff. Identify local-only progress explicitly. A remote ID cannot recover unpublished files on another machine.

Recover the requested mode, endpoint, completed steps and pending [inspection](../../dev-cycle/SKILL.md#debug) per ID. Record the exact inspected inputs, process or URL and pending, confirmed or explicitly skipped state. A commit alone cannot identify dirty inputs. Revalidate changed results. Do not infer prior approval or reuse `--auto` across assignments. Report ambiguous ownership or authority before dependent writes.

Reconcile pending external operations. Preserve human edits. Verify whether a timed-out operation already succeeded before retrying it. Continue from the first incomplete outcome instead of repeating settled investigation.
