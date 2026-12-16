# Local demonstration

Use for [Debug](../../dev-cycle/SKILL.md#debug) or an explicit request to see the result. A build request ends with the artifact. A [browser smoke check](browser-smoke.md) ends with evidence and cleanup.

1. Identify the issue, checkout, HEAD and dirty inputs. Confirm which local dependencies and build the target loads. Inspect the owning scripts for generated files, destructive rebuilds, service endpoints and proxies. If launch would overwrite user data or tracked files, use a faithful temporary copy outside Git including the relevant edits and excluding secrets. Report a blocker if isolation is impossible.
2. Choose a free port and safe data. Check ownership and freshness before reusing a server. For static sites inspect `npm run dev:sites` and the actual route. For Memo inspect `npm run dev:memo` and its local services. A local URL can forward writes to a live backend. Never deploy to Timeweb for a demo or silently replace a real integration with a fixture.
3. Wait for visible readiness, open the requested state and exercise the flow. Check diagnostics. For a debugger distinguish a ready attachment from a breakpoint actually hit. For a built artifact verify the path and that the running instance serves that version.
4. Return the issue, build identity, direct URL or artifact, reproduction steps, observed result and gaps. Leave the requested preview running when possible and identify how to stop it. Stop only owned processes. Preserve a pending inspection across [handoff](../../design-and-docs/references/handoff.md).
