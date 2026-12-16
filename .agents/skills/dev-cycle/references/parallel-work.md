# Roles and delegation

Delegate only when authorized by the user or active runtime instructions. Available role definitions do not grant that authority. Small cohesive work may be completed directly. Independent review is useful for changed behavior, deployment boundaries or substantial design choices, but report it as pending if it cannot run.

The coordinator owns integration, Git/index mutations, external services and the final report. Planner owns the overall plan, researcher answers a bounded question and reviewer evaluates a supplied revision. All three are read-only. Coder edits only assigned paths. QA may author assigned tests or fixtures without silently changing application code. Designer owns assigned specifications, assets or prototypes, with application-code edits only when assigned. Workers never mutate Git, write to external services or delegate further. Local checks and preview interactions remain limited to the assigned environment and effects. Preserve the user's model and runtime permissions.

An assignment includes the absolute workspace and branch, expected outcome, owned files, relevant requirements and decisions, dependencies and acceptance checks. Shared files have one author at a time. Independent assignments may run concurrently only within the runtime limit. Reconcile ownership before making fixes to another author's files.

The coordinator captures inputs for [code or design review](../../code-review/SKILL.md) and reconciles the returned findings. A capability probe or refusal leaves review incomplete.

Role restrictions are behavioral unless enforced by the runtime. Do not claim a role file creates a separate sandbox or removes inherited tools. Workers return concise results, changed paths, checks and unresolved concerns. The coordinator validates the integrated tree and distinguishes self-review from independent review.

## Schedule work

1. Deduplicate IDs, locate existing work and map each outcome to prerequisites, files, consumers, decisions and acceptance checks. A related issue alone imposes no ordering. Flag cycles and missing prerequisites. Group questions by decision.
2. Stabilize shared contracts first. Serialize overlapping writes and use separate owned branches for independent deliveries. Recheck ownership and changed paths at handoff. Continue ready items when another is blocked. Without delegation run the same bounded work sequentially.
3. Apply the requested mode per item. For a plan return one ordered handoff. For inspection use separate ports and preserve holds by ID. A batch never implies automatic mode. Verify the combined result across actual consumers. Report results, blockers and next actions by issue.
