# Command / Home Manual QA

Reviewed against `src/tabs/HomeTab.jsx` on 2026-12-26. Use [QA_COMMAND_UI.md](QA_COMMAND_UI.md) and `tests/ui/command.spec.js` for the current UI. Verify required existing database objects; this checklist requires no schema change.

## Checks

1. Today shows at most five events, by start time, cancelled ones excluded. To remember shows at most five open memos due today or late. Tomorrow shows at most three events.
2. Rows open the record's sheet on Home. A memo can be completed and taken back there.
3. A live workout or project session is first and opens directly.
4. Next workout is the template that has waited longest. It never appears during a workout or before workouts have loaded.
5. Recorded today lists real sleep, the chosen habits, workouts by name and minutes per project. This week opens the recap.
6. Cross Europe/Rome midnight or resume a background tab: the day must change. A failed calendar or memo load shows a warning, not an empty day.
7. Empty sections disappear. No zero values, finance totals, volume, AI writes or missing-habit nags.

## Validation and limits

Run `npm.cmd run test:ui -- tests/ui/command.spec.js` for isolated fixture checks. Check mobile/desktop overflow and the active Training dock, including 360, 390, 430, 768, 1024 and 1440px where layout changes. These checks do not prove hosted RLS, a physical iPhone lifecycle or production data correctness. Related backend open-loop and project reliability checks live in [QA_PROJECTS.md](QA_PROJECTS.md), [MCP.md](MCP.md) and [RELIABILITY_RELEASE.md](RELIABILITY_RELEASE.md).
