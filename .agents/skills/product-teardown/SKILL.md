---
name: product-teardown
description: Analyze observable behavior in a reference product. Use for workflow reconstruction, feature parity or deciding which behavior to adapt in another product.
---

# Product teardown

Start with the question the research must answer. Identify the reference product, the workflow and, when supplied, the destination. For a source-only request, describe what the evidence establishes and leave destination fit open.

## Establish the behavior

Trace the relevant scenario from its starting state through the user's action or system event to an observable result. Record the version or observation date and a locator another person can check, such as a documentation section, a file at a revision or steps to repeat a run. Distinguish documented behavior, results actually observed and hypotheses about the mechanism. When comparing products, use the same scenario and inputs across them.

For reconstruction or a claim of parity, use [paired scenarios](references/behavior-comparison.md). Keep the reference result and the destination result separate. Identify which untested condition could change the conclusion.

## Decide what transfers

When adaptation is requested, check how the destination handles the same scenario and what need a change would address. If its existing behavior meets that need, say so. For a demonstrated gap, describe the smallest change in the destination's own terms. Reuse source code, text or assets only when their provenance and permissions support it.

Return the findings in the requested research deliverable. For a proposed adaptation, include a repeatable acceptance case with the starting state, input or action and expected result. If fit is uncertain, give the smallest check that would settle it.

When updating an existing `cometweb.reconstruction-map/v1` file, check its evidence links with [validate_recon_map.py](scripts/validate_recon_map.py). From the repository root, run `python3 .agents/skills/product-teardown/scripts/validate_recon_map.py <map.json>`.
