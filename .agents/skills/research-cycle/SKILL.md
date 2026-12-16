---
name: research-cycle
description: Investigate a technical question, compare approaches, run a bounded spike, design a feature or break a reviewed design into tasks. Use for discovery and decomposition. Use dev-cycle for implementation plans and code-review for a review alone.
---

# Research cycle

Follow [scope and authority](../../../AGENTS.md#scope-and-authority). Resolve the topic or space-separated issue IDs against the owning app and [GitHub](../github/SKILL.md). A raw link, quoted example or automatic skill match selects no mode. Use `--auto` in place of a named mode. Reject conflicting or unknown modes before writes. Default to a chat deliverable. Saving a design, writing issues and implementing it are separate effects.

| Explicit invocation                                     | Stop after                                          |
| ------------------------------------------------------- | --------------------------------------------------- |
| `research-cycle <IDs>` or `research-cycle design <IDs>` | Design with evidence and review                     |
| `research-cycle decompose <IDs>`                        | Ordered tasks for an existing design                |
| `research-cycle <IDs> --auto`                           | Design, review and decomposition in this assignment |

For a single question, stop with the answer and its limits. For a batch, deduplicate sources, reuse existing findings and process unblocked items under [batch scheduling](../dev-cycle/references/parallel-work.md#schedule-work). Report outcomes by ID.

## Design

1. Read the latest requirements, existing decisions and actual contracts. State what evidence would change the decision. Run bounded [investigations](../design-and-docs/references/research.md) for unknowns. If delegation is authorized, give a [researcher](../../roles/researcher.md) one question, sources and a stopping condition.
2. Trace the flow across its owners. For example, follow a Memo edit through the browser, PHP and persistence, including conflicting versions and lost responses. Mark simulated boundaries. Compare viable alternatives under the same constraints.
3. Prepare the design and apply [design review](../code-review/SKILL.md) in this step. Use independent review when authorized and available. Otherwise identify the author review and the missing independent pass. Resolve findings and recheck changed decisions. Return the exact revision or labeled chat draft, evidence, recommendation, review status, risks, unresolved decisions and next action. A no-go decision ends the affected work here. Design alone stops even if previously approved.

## Decompose

Recover the source and reviewed revision, including human edits. Recheck changed assumptions and contracts. For each independently useful result give its owner, scope, dependencies, acceptance case, failure path and applicable QA. Order shared contracts before consumers. Return a draft in chat if publication is outside scope or a decision or independent review is missing.

Before creating issues, check authorization for those writes and verify independent review of the exact design revision with blocking findings resolved. Standalone publication uses the user's confirmed revision. Combined `--auto` uses this assignment's reviewed revision without an intermediate approval pause. It cannot override an explicit hold or settle an open human decision. Reuse existing issues, check for partial writes on retry and verify links and dependencies. Return the ordered results and remaining blockers. Never carry the flag into development or infer code, PR or deployment authority.
