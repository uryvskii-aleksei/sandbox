---
name: dev-cycle
description: Plan implementation, implement or fix one or more Sandbox issues, show a running result before delivery, debug existing work or resume by ID. Use research-cycle for discovery and technical design. A bare link only supplies context.
---

# Development cycle

Apply [scope and authority](../../../AGENTS.md#scope-and-authority). Resolve the request, owning app, decisions and current [GitHub](../github/SKILL.md) context. Only an explicit `dev-cycle <IDs>` invocation defaults to `implement`. Accept space-separated IDs. Only implementation accepts a trailing `--auto`. Resolve conflicting modes or options before writes. A bare ID, quoted command, unknown mode or automatic skill match never starts implementation. Explicit limits take precedence.

| Mode        | Outcome                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `plan`      | Trace cause and affected contracts. Return dependency-ordered steps, checks, risks and decisions in chat. Stop even for a small fix. |
| `implement` | Reuse the current design and plan. Follow the steps below.                                                                           |
| `debug`     | [Show existing work](#debug) without editing sources or delivering changes.                                                          |
| `resume`    | [Recover actual state](../design-and-docs/references/handoff.md) by ID and continue only the authorized step.                        |

For multiple issues use [batch scheduling](references/parallel-work.md#schedule-work) in the selected mode.

## Implement

1. For a localized fix with a known cause, proceed directly. For migrations, public contracts, cross-system effects or costly uncertainty, resolve material gaps with a bounded [investigation](../design-and-docs/references/research.md) and [design review](../code-review/SKILL.md). Ask only for consequential unresolved choices. Continue independent items.
2. Select the [owned workspace](references/task-worktree.md) before writes. Keep the local plan in chat. Reuse the matching PR's `## План` only during authorized delivery. Implement the smallest coherent result using the app's conventions. Use [simplify-solution](../simplify-solution/SKILL.md) for real complexity trade-offs.
3. Inspect the integrated change and run [applicable checks](../build-and-test/SKILL.md). Self-check a purely mechanical edit. For behavior, contracts, instructions, permissions, hooks or CI use [code review](../code-review/SKILL.md), independently when authorized and available. Report any missing independent review. Fix and recheck affected paths.
4. Apply [Debug](#debug) when applicable. Group related verified changes for one push per coherent result. Follow [GitHub delivery](../github/SKILL.md#branch-and-pr-delivery) to the authorized endpoint. Deployment follows [Timeweb](../timeweb/SKILL.md) only on request. Report the outcome, checks, delivery state and blockers.

## Debug

- `dev-cycle debug <ID>` selects an existing branch and checkout including local changes. [Launch and verify](../build-and-test/references/debug.md). No new branch, tracked edits, issue updates or delivery.
- For an explicit `dev-cycle implement <IDs>` or its shorthand, show runnable product changes before delivery by default. Skip the automatic pause for instructions, CI and other non-demonstrable work. A trailing `--auto` on these invocations skips only this automatic pause. Ordinary development requests retain the Sandbox delivery default. An explicit request for inspection always pauses, even with `--auto`.
- Hold commits for delivery, pushes, PR updates and review replies for each pending result, including on launch failure. Keep the pending change in chat. After corrections repeat relevant verification, review and demonstration. Resume delivery only for the inspected inputs on explicit confirmation within existing authority. A generic resume, silence or successful smoke check cannot release the hold.
