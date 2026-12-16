# Verification by changed files

For implementation, run from the selected worktree root on Node.js 24+ after reviewing the changed paths and local test code. For a narrow build, test, formatting or document request, use the requested owner checks directly. Do not widen a read-only review into execution of untrusted code.

- During local work run `node .agents/hooks/scripts/verify-changes.cjs --scope related`. It includes staged, unstaged and new paths. A clean tree after commit can return `skipped`.
- Before authorized PR delivery refresh the actual target and run `node .agents/hooks/scripts/verify-changes.cjs --scope delivery --base origin/main`, substituting the real base. It adds committed branch changes since the merge base. Verify the final PR and CI separately.
- Read the [check coverage](../../../hooks/README.md#5-проверка-изменений). Review the reported files and executed commands. Run relevant checks from the owning README, manifest and CI for everything outside the selected suites. Include formatting, builds, changed consumers, browser and service boundaries as needed. For harness work use `npm run check` and applicable [behavior cases](../../skill-doctor/references/behavioral-evaluation.md). Completion hooks provide preliminary feedback only.

## Evidence

Only `passed` establishes success of the commands listed. `failed` indicates an unsuccessful command. Diagnose its cause using the exact command. `blocked` means a prerequisite or time budget prevented verification. `inconclusive` needs follow-up for uncovered files, empty results, deletions or broad configuration. `stale` requires fresh verification of changed inputs. `skipped` establishes no coverage. Close a gap with a targeted or broader run and state what remains unknown.

Record scope, exact inputs, dependency and runtime versions, commands, completed tests, observed behavior and artifact identity as relevant. Reuse evidence only for unchanged inputs. The fingerprint covers Git state and changed content, not installed dependencies, generated artifacts or live services. Confirm consumers use the edited package and previews use the intended build. Do not count mocks as a live integration check. Keep temporary evidence outside Git.
