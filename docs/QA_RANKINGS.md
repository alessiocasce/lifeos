# Rankings QA

Automated:

```bash
node --test tests/workout/rankings.test.js   # formulas, worked by hand; part of npm run test:workout
node scripts/tests/test-rankings-db.js       # row security and create/edit/delete; part of npm run test:community
npx playwright test rankings                 # journeys, states and seven widths, with invented members
```

`tests/workout/rankingsPayload.js` repeats the database function for fixtures; the database test fails if the two
ever disagree.

By hand, with real accounts (not covered above):

- [ ] Every member of Community, Members is also in Rankings, with a place or a reason.
- [ ] Both accounts see the same order.
- [ ] Add a bodyweight, open Per bodyweight, then empty it: you leave only that ranking.
- [ ] Turn Workout Sharing off: the other account sees you without results after returning to the app.
- [ ] Finish a workout, check your place, delete it: the place goes back.
- [ ] VoiceOver or TalkBack reads each row as place, name, results.
