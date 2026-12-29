# Regional dashboard reader exercise

**Facilitator only.** Keep the answer key and downloaded observations private. Open **Regional dashboard** on the build being evaluated. Use `/features/linked-charts?reading=regional` under the preview root. This opens the same chart as **Regional transactions** on the linked charts page without showing the other ledger exercise first. Record the actual URL, commit and build before starting. Confirm that the initial comparison says South leads by $4. Restart with a fresh page for each pass.

## Pilot evidence

On 22 December 2026 the private preview of [PR #1918](https://github.com/nteract/semiotic/pull/1918), revision `ff20c010d`, was reported running successfully on an iPhone. This establishes a device smoke check. The iOS and browser versions, individual gestures, reading accuracy, first-answer time, confidence and later recall were unrecorded. Keep the automated WebKit replay separate from the device observation.

## Before the session

Run the touch pass on a physical phone. Run the speech pass with a participant who uses the chosen screen reader, on their usual settings. The same person can do both. Keep independent notes for each pass. Ask permission to record observations and use an anonymous session code. Do not record personal data, audio or video by default.

Record device, OS, browser, screen reader and versions, input method, orientation, zoom and text size. Let the participant choose their preferred navigation. Explain that we are testing the dashboard and they may stop at any time. Allow use of tables throughout. Keep the expected answers out of the participant’s view.

## Set up the observer

Download `semiotic-4-review-kit` from a successful [runtime workflow](https://github.com/nteract/semiotic/actions/workflows/semiotic-4.yml) on the integration branch. Read the enclosed README. From the extracted kit with Node 22.23.2 run `node preview.mjs reader` locally or `node preview.mjs reader --lan` on a trusted phone network. Use the printed path with the computer’s LAN IP on the device. Test it before the session. Never serve the entire kit. The observer files are in facilitator. If using the separate observer archive, obtain the review kit for the matching BUILD.txt revision before the author and device passes.

Open `regional-session.html` from the facilitator folder on the observer’s computer. It works without a server. Use one sheet per pass, including a new sheet for a later visit with the same anonymous code. Start timing when the participant can begin answering. Stop on the first answer, even if it changes. Leave unmeasured time and confidence blank. Record an observed barrier as **Blocked** and a skipped step as **Untested**. Download the JSON before closing the page. No copy is kept by the form.

## Prompts to read aloud

1. Which region leads, by how much, and how did you decide? How confident are you from 1 to 5?
2. Emphasize North, then both regions, without changing the totals. What does the highlight on an individual order tell you? Clear the emphasis.
3. Pin North. Correct the refund. Which region leads now? Find the refund and describe what changed. Is North still selected?
4. Restrict the dates to days 2 and 3. Now filter to South. What happened to the pin? Reset the dates. Which filter survived?
5. Restore both regions. Open an order, dismiss its details and find that order again. Try a different text size or orientation. Is the reading still reachable?
6. Without help, use a different daily total to find its orders. Explain which records are shared and which are only part of the total. Then open the library delivery challenge. Which branch now leads? Which shipment moved, and how far did the lead shift?
7. On a separate visit, repeat the first question before opening the chart. Record the interval since the first visit and the answer before showing the dashboard again.

Record the first answer and whether it came from the plot, legend, table or spoken summary. Note time to first answer, corrections, prompts needed, confidence and the participant’s own explanation. A later recall check needs a separate recorded visit.

## Observer checks

- At first South leads $154 to $150. The highlight key can lock North’s seven orders or all eleven. Locks leave the totals unchanged. Check the pressed state, a visible non-color cue and whether the participant can distinguish a lock from a filter.
- After correction North leads $155 to $147. Refund moves from North on day 2 at −$5 to South on day 3 at −$7. The lead swings $12. Check that the participant can find the new reading, the pin and the revised order.
- On days 2–3 the totals are North $75 and South $41. With South alone, North is outside the filter. Resetting dates keeps the South filter. Listen for the actual filter and range wording, including the count at each date boundary.
- For the delivery challenge, note whether they ask to see the log before identifying the shipment. Lake leads by 10 books. B18 moved eight books from Grove to Lake, shifting the lead by 16. The totals alone cannot identify B18.
- For focus loss, keep keyboard focus on the South day 3 reading while a facilitator changes the region filter to North without taking focus. Check that focus moves to the status and the removed reading is announced once. If the setup cannot keep focus on the reading, record this step as untested.
- On the phone, check tap to pin and dismiss, two legend locks, date controls, rotation and scrolling with enlarged text. With speech enabled, record the actual words heard, unexpected silence, repeated speech, focus location and any gesture that blocked progress. A DOM assertion cannot supply the spoken words.

## Optional focus check

After the refund correction, show both regions and all dates. With the participant’s permission, a facilitator can run the following once in the browser console, then return to the chart. It waits for focus on the corrected South day 3 mark, then changes the filter after three seconds if the mark still has focus. It cancels when focus moves or after one minute. Run this separately from the unassisted tasks. If the participant uses a virtual cursor that leaves DOM focus elsewhere, record the check as untested.

```js
const panel = document.querySelector('[aria-label="Regional transactions"]')
const reading = panel.querySelector('circle[data-source-id="South-3"]')
const north = [...panel.querySelectorAll(".v4-region-filter button")]
  .find(button => button.textContent.trim() === "North $155")
if (reading && north) {
  reading.addEventListener("focus", () => {
    const timer = setTimeout(() => {
      if (document.activeElement === reading && north.textContent.trim() === "North $155") north.click()
    }, 3000)
    reading.addEventListener("blur", () => clearTimeout(timer), { once: true })
  }, { once: true, signal: AbortSignal.timeout(60000) })
}
```

## Count session coverage offline

Start the build field with the full 40-character revision in `BUILD.txt`, then a space and the page URL. Keep the same anonymous code across passes. If several downloads cover the same pass and code, reconcile them privately into one record before counting. Use separate folders for different builds.

From the facilitator folder or the separate observer archive with Node 22.23.2, run `node summarize-regional.mjs notes/regional-*.json` on the facilitator’s computer. The command reads the adjacent build stamp and local JSON files. It stops on another build, duplicate passes, missing tasks or missing notes for tested outcomes. The output counts distinct codes, sessions, measured times and recorded confidence, and separates independent, assisted, blocked and untested outcomes for each task and pass. A timed answer of zero seconds counts as measured. An empty time stays unmeasured.

The summary leaves out codes, URLs, device details and notes. Counts in small groups can still be sensitive. Review them before sharing. A high completion count cannot establish that an answer was correct or a spoken announcement was helpful. Check those observations separately against the reading key.

## Blank result record

| Session code, build and setup | Task | First answer and seconds | Confidence | Independent, assisted, blocked or untested | Actual speech, focus or touch behavior | Follow-up |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |

Record failures and incomplete runs as well as successes. File reproducible defects with device and build details. Repeat the blocked step after a fix. Keep raw observations separate from automated browser checks and summarize the participants and tasks actually covered before making a release claim.

## Score a first answer and a return visit

Record the initial answer before offering help. Score **Correct** only for both South and the initial $4 lead. Mark a wrong leader or amount **Incorrect**. Use **No answer** when asked without a response and **Unscored** for a skipped task. Record help independently.

On a later visit, reuse the code, ask before showing the page and record elapsed minutes. Check the box confirming when you asked. Record the outcome and score for the first answer, including an unsuccessful attempt. Leave other tasks untested unless repeated.

The offline summary counts a return with a positive interval and a matching phone or speech session under `pairedWithInterval`. Its narrower `unaidedRecall` count requires a scored earlier reading saved before the return, the confirmation box, an independent attempt and a score. Older sheets lack that box. Review their notes privately. Neither count substitutes for checking the actual response, help given and order of visits.

## Author pass

Give the author a fresh copy of the entire author folder with its five private archives and migration guide. Have them start with README.md in that folder on a clean machine with Node 22.23.2, npm and registry access. Record any steps they need help with. The author works from saved server snapshots and can edit the separate conversion exercise. Keep the reading key and expected outcomes private.

1. Ask the author to install the packages needed by the React dashboard. Expect five private packages for React and four for plain JavaScript, which omits the React adapter. Check the clean final tree separately because V3 can pull in React. Check the dependency tree and WASM requests. Note the outcome and any help for each client separately in the install observation.
2. Ask how the dashboard renders without a renderer option, how currency and time are set and which orders count. Verify that Gift survives and Pending is omitted.
3. Ask for a regional sum with repeated categories. Try a formatter callback in the converter. Record whether the author can find the aggregate setting and explain the refused option.
4. Interrupt a data request, restore it and retry. Verify that the reader still has a complete report and can correct and undo the refund.
5. Remove V3, run a clean reinstall and inspect the SVG and table. Record any undocumented steps or assistance. The summary keeps author tasks separate from reading scores.

## Device profile

Run this separately from the timed reading. From the kit root run `node preview.mjs profile --lan` on the trusted test network and open `/profile.html`. Stop the previous preview first. Use the platform profiler for the browser processes on the actual device. Start with an idle browser, record a baseline, tap **Start six replacements**, then continue through disposal. Repeat from a fresh page. Each report uses 10,000 synthetic orders. Expect three canvases live, six during replacement and zero at completion. If interrupted, record the failure and last completed step.

Record the largest measured peak in MiB and name the profiler, processes, graphics coverage, sampling interval, display density and workload. In the measurement notes, record graphics allocations separately when available and the process footprint after teardown. In a separate reading pass, time a tap on North through the first frame showing the pin. Record the latency and method, including any missed taps. Leave unavailable measurements blank. The form saves these details privately. The summary only counts measured passes. The browser page displays stages and cannot measure device memory itself.

## Optional delivery exercise

Run this after the primary prompts. It uses a different dataset from the library delivery challenge. Start either `node preview.mjs vue` or `node preview.mjs angular` from the kit root, or give a notebook author the shipment folder and matching native wheel. Use the separate Vue, Angular or Python deliveries pass. Record the platform, framework, prior exposure, help and any setup problems. Keep the results separate from dashboard scores.

Ask which branch received more before and after the correction, which supplier accounts for the change and whether any books were added. Ask them to trace the answer using a route, a stack and the tables. Can they name the individual shipment? Record the reasoning before showing the key.

Grove leads 22 to 13 before the correction. Lake leads 21 to 14 after it. Depot sends eight fewer books to Grove and eight more to Lake. Mill’s contributions stay at four and seven. Total volume stays at 35. A route ID names a supplier and branch. These grouped counts cannot identify a shipment.
