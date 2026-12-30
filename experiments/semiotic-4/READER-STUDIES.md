# Semiotic 4 reader sessions

**Ready for a supervised pilot. No participant outcomes yet.** Run these studies separately from the [regional dashboard review](REGIONAL-SESSION.md). Use a fresh reader for each study. Give readers just their assigned link. This page includes facilitator instructions and examples of what to watch for.

## Start here

Run `npm run docs:v4` from the **semiotic repository root** on the test machine. Keep that terminal open. Use the [setup instructions](README.md#run-the-docs-and-examples-locally) for a new checkout. Record the commit, browser, device, viewport, access method, date, any help and interruptions separately under a random slot number. Record consent and scheduling details separately from responses.

| Exercise | First visit | Later visit with the same slot | Assignment block |
| --- | --- | --- | --- |
| Findings and provisional counts | [Open](http://127.0.0.1:4185/v4/reference/insights?study=findings&slot=0) | [Return](http://127.0.0.1:4185/v4/reference/insights?study=findings&slot=0&visit=return) | 4 |
| Learning a Sankey | [Open](http://127.0.0.1:4185/v4/reference/insights?study=teaching&slot=0) | [Return](http://127.0.0.1:4185/v4/reference/insights?study=teaching&slot=0&visit=return) | 6 |
| Comparing motion and stills | [Open](http://127.0.0.1:4185/v4/reference/insights?study=motion&slot=0) | Within the visit | 24 |

1. Before recruitment, choose a sample size, retention window and decision rule. For a pilot, shuffle complete blocks of consecutive slot numbers starting at zero. For example, shuffle 0–5 for the first teaching block, then 6–11. Draw without replacement within each study. Keep slot numbers unique, including across skill and access groups. Balance recruitment within those groups. Replace `slot=0` in both links. A block balances assignments. It says nothing about statistical power.
2. Explain participation, storage, withdrawal and deletion. Obtain consent. Ask readers to use their normal input and access settings. Say “Please use what you see or hear. Answer as you ordinarily would. You can say the evidence is insufficient, stop or ask for a break.” Avoid coaching. Let readers choose whether to open the chart tables. Observe table use, focus and announcements separately. Keep the window visible during a timed reading.
3. The first answer locks before confidence. Time runs from chart readiness to the first choice, excluding confidence. The page holds responses in memory until exit. **Save responses** downloads a local JSON file. Collect it only with permission. **Stop and clear** discards the in-page copy. Delete any unwanted download separately. Keep files private, outside this repository.
4. For the two return visits, invite the same reader back after the agreed delay (suggested pilot interval 5–7 days). Use the same build and slot. Record actual elapsed days and any intervening practice separately. Give no hints, scores, first answers or worked examples until the last visit. A same-day walkthrough can only test the software.

## What each comparison can show

**Findings and provisional counts (H1 / I1).** Both arms have the same area chart, values, text about reporting status and table. The cue arm adds a finding callout and pending and projected textures. Test the largest final rise, the pending day, the first projection and whether a forecast is mistaken for a final count. Reverse question order in half the slots. On return both arms see new parcel counts with a later cutoff and no extra cues. Report each question separately. The treatment combines two cues and cannot isolate their individual effects.

**Learning a Sankey (I3).** Everyone gets 30 seconds on the same routes. Compare a narrated stacked-bar analogy, a direct explanation of ribbon width, and linked bars and ribbons without narration. Keep the charts in view and allow ordinary exploration. The timed lesson disappears. Test a route decision, a different table, an impossible shipping-order inference and voluntary continuation. Reverse the first two tasks across slots. Look for confident misuse of vertical position. The return visit changes the names, values and correct choices and omits the lesson. Compare initial skill and modality within each arm. Ask about prior familiarity with both charts during recruitment.

**Motion (F2).** Each reader compares event windows including late arrivals, Crucible loss against untouched stock and the occupancy of adjacent measurement intervals. Each family appears once at rest and once in replay, with different values. The block rotates family order, version and which condition comes first. The same v4 drawing code and data for a given version serve both conditions. A loop has six seconds of arrivals or pouring and two at rest. Reduced motion begins paused. Readers can pause or resume. Count a response as during playback only when the rendered clock is moving through those six seconds. Record pauses, answers during the end hold and unfinished arrivals separately. Afterward ask which comparisons they could follow and which they lost. A changed answer can reflect partial information or version difficulty. Compare by version and order before attributing it to movement.

## Score privately

From the repository root, supply only the consented files for one study or multiple studies together.

```sh
node experiments/semiotic-4/scripts/score-reader-study.mjs /private/path/to/responses/*.json
```

The [scorer](scripts/score-reader-study.mjs) checks versions, assignment, order, timing, answer choices and confidence. It rejects duplicate visits. Match returns using study and slot. Verify elapsed days from the separate schedule. An unmatched visit supplies no paired outcome. For motion the direction is still to playback, regardless of presentation order. For the other studies it is first to return. Inspect gained, lost, retained and both missed pairs. A skipped optional question counts only toward continuation. Keep paused and end-hold comparisons separate.

Report invited, started, completed and returned counts, errors and abstentions by item, median response times, confidence distributions, unsupported claims at confidence 4 or 5, and paired outcomes by arm. Include access failures, withdrawals, missing pairs, coaching and other limits. Share only consented aggregates with sufficiently large groups. Do not pool automated runs with reader evidence. Recheck any misleading cue, unsupported transfer, motion discomfort or accessibility failure before recommending a default.
