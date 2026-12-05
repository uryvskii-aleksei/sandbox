# Reconstruct a behavior using paired scenarios

Start with a decision someone needs to make. Identify who or what initiates the operation and who consumes the outcome. The observable surface might be a screen, a document, a sound, an exported file, a physical state, or the output of a batch job.

Choose a case in which competing explanations predict different results. Keep the initial state and inputs fixed, change one relevant condition, and record what an observer can distinguish. Include elapsed time, permissions, previous activity or a second participant when they could explain the difference. For random outcomes, log repeated observations or a reproducible seed if the product offers one. One lucky outcome is insufficient to estimate a probability.

| Record | What another person needs to repeat the case |
| --- | --- |
| Setup | Product version, mode, starting state and a small input they can recreate |
| Comparison | Action, the one changed condition, observable output for each case and when to read it |
| Evidence | A run, a documented statement with a locator, or an open question for each expected result |
| Destination | Existing behavior at a named revision, intentional differences and the smallest missing capability |
| Acceptance | A passing result and a result that would disprove equivalence for this case |

If only documentation is available, write down the expected pair and mark it unexecuted on the reference. Run the destination independently when accessible. A destination pass establishes destination behavior. Agreement on one case supports only that case. For a new design, label any proposed timing, rule or fallback as a destination choice.

**A window in a survival game.** Place an idle observer outside and a stationary survivor inside, with a single window between them and no sound. In two fresh runs vary only the curtain. Record detection and movement toward the window. A third run can investigate sound behind a closed curtain, but movement toward a sound alone cannot establish visual detection.

**A license policy in a composition analysis tool.** Use the same synthetic component and version in both inputs. Give the component one explicit license and compare two runs that differ only in whether the configured rule matches it. Record the component identity, reported license and policy finding. Test missing license information separately. The reference tool's handling of missing data remains an open question until evidence establishes it. A local tool can expose a distinct review state as a deliberate design choice.

Hand off a vertical slice a builder can implement in isolation. Identify the minimum data and state to retain, the caller or user action, and the externally visible result. Where several designs match the evidence, leave the private algorithm open and use the comparison as the test.
