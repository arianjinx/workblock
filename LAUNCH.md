# Workblock launch
Stage: 4 Build. Platforms: Brave | Chrome | Safari.
Kill rule: not set by the owner.
Money: price not set by the owner. Target CAC not set by the owner. LTV not set by the owner. Ad caps not set by the owner.
Next owner step: check by hand, in Safari on a Mac and on an iPhone or iPad, the flows GOAL.md lists as not yet checked.

| Gate                            | Result                                                                               | Proof (command, URL or screenshot)                                                 | Date       |
| ------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ---------- |
| 0 Idea, 1 Spec, 2 Launch kit    | Not recorded                                                                         | No pick, spec or launch kit record in the repository at `ed2ed7d`                  | 2026-12-22 |
| Sharia 0, 1, 2 and 4            | Not recorded                                                                         | No Sharia record in the repository at `ed2ed7d`                                    | 2026-12-22 |
| 3 Repo and skeleton             | Public repository with a green gate; no store or TestFlight build                    | https://github.com/arianjinx/workblock, `scripts/verify.sh`, README "Status"       | 2026-12-22 |
| 4 Build: Chrome for Testing     | Open: flows 23/23, UI rules 8/8, Safari API support 58/58, schedule checks 65/69     | `SCORE_E2E=1 scripts/score` on `ed2ed7d`, Linux, Chrome for Testing 159.0.8154.112 | 2026-12-22 |
| 4 Build: Safari by hand         | Open: the owner saw a block work in Safari 27.2; GOAL.md lists other flows and iOS as unchecked | Commit `aa8383c`, GOAL.md "Rules for each rung", R6                                | 2026-11-27 |
| 4 Build: owner's taste sign-off | Not recorded                                                                         | GOAL.md R5; `docs/screenshots/` are 1280×800                                       | 2026-12-22 |
| 5 to 8 Release check to Live    | Not started                                                                          | No `DEVICE_CHECKS.md`; on no store, loaded from a clone (README "Status")          | 2026-12-22 |

| Approval log: what | Owner's words, quoted | Commit | Date |
| ------------------ | --------------------- | ------ | ---- |
