---
name: code-review
description: Review a diff, pull request, implementation plan or technical design for defects, regressions and verification gaps. Return findings only. Use github for PR operations and quality-assurance for acceptance testing.
---

# Code review

Review only the requested scope. A review alone authorizes inspection and reporting in chat. Do not fix code, update Git, post comments, resolve threads or submit a verdict. For an independent pass use the [reviewer](../../roles/reviewer.md) only under [delegation boundaries](../dev-cycle/references/parallel-work.md). Identify author checks and missing independent review explicitly.

| Mode     | Inspect                                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `quick`  | Mechanical edits and adjacent use. Widen the pass if behavior could change.                                                  |
| `full`   | Integrated diff, callers, tests, requirements and failure cases. Default for a bug fix or ordinary change.                   |
| `deep`   | Full scope plus cross-app contracts, lifecycle, permissions, concurrency, migrations, deployment and recovery as applicable. |
| `design` | Plan or design revision, evidence, alternatives, dependencies, decisions, acceptance and testability. No code diff required. |

## Establish the baseline

- For a PR verify repository, base and source SHAs, merge base and full file list including pagination. Inspect current changes using [GitHub](../github/SKILL.md).
- For local work inspect `git diff <base>...HEAD`, `git diff --cached`, `git diff` and `git status --porcelain=v1 -uall`. Include relevant new file contents, moves and deletions. Check the combined result against the merge base as well as partial staging. For independent review the coordinator supplies this snapshot outside Git with paths, exact revisions, requirements and checks. Exclude secrets and unrelated data.
- For design identify the document revision or exact draft and underlying sources. State the limits of incomplete inputs.

## Review and reconcile

For deep review, first read the change without the author's rationale. Then check the [review priorities](../../roles/reviewer.md#priorities) against requirements and evidence. Trace each candidate defect from input to effect, test counterexamples and merge duplicates by cause. Distinguish demonstrated defects from missing verification.

Lead with findings in severity order. Give the location, trigger, expected and actual result, impact and smallest useful fix. Report inspected scope, gaps and residual risks even with no findings. Before handoff compare requirements, base, HEAD, index and working files including new content with the reviewed snapshot. Repeat affected passes and consumer checks after changes. Repeat the full review if impact is unclear.
