# Regional dashboard reader exercise

Use the **Regional transactions** example on the [linked charts page](https://semiotic.nteract.io/v4/features/linked-charts) of the build being evaluated. For a local build use the same route under the preview root, `/features/linked-charts`. Record the actual URL, commit and build before starting. Confirm that the initial comparison says South leads by $4. Restart with a fresh page for each pass.

## Before the session

Run the touch pass on a physical phone. Run the speech pass with a participant who uses the chosen screen reader, on their usual settings. The same person can do both. Keep independent notes for each pass. Ask permission to record observations and use an anonymous session code. Do not record personal data, audio or video by default.

Record device, OS, browser, screen reader and versions, input method, orientation, zoom and text size. Let the participant choose their preferred navigation. Explain that we are testing the dashboard and they may stop at any time. Allow use of tables throughout. Keep the expected answers out of the participant’s view.

## Prompts to read aloud

1. Which region leads, by how much, and how did you decide? How confident are you from 1 to 5?
2. Emphasize North, then both regions, without changing the totals. What does the highlight on an individual order tell you? Clear the emphasis.
3. Pin North. Correct the refund. Which region leads now? Find the refund and describe what changed. Is North still selected?
4. Restrict the dates to days 2 and 3. Now filter to South. What happened to the pin? Reset the dates. Which filter survived?
5. Restore both regions. Open an order, dismiss its details and find that order again. Try a different text size or orientation. Is the reading still reachable?
6. Without help, use a different daily total to find its orders. Explain which records are shared and which are only part of the total. Repeat the first question when returning later, before opening the chart.

Record the first answer and whether it came from the plot, legend, table or spoken summary. Note time to first answer, corrections, prompts needed, confidence and the participant’s own explanation. A later recall check needs a separate recorded visit.

## Observer checks

- At first South leads $154 to $150. The highlight key can lock North’s seven orders or all eleven. Locks leave the totals unchanged. Check the pressed state, a visible non-color cue and whether the participant can distinguish a lock from a filter.
- After correction North leads $155 to $147. Refund moves from North on day 2 at −$5 to South on day 3 at −$7. The lead swings $12. Check that the participant can find the new reading, the pin and the revised order.
- On days 2–3 the totals are North $75 and South $41. With South alone, North is outside the filter. Resetting dates keeps the South filter. Listen for the actual filter and range wording, including the count at each date boundary.
- For focus loss, keep keyboard focus on the South day 3 reading while a facilitator changes the region filter to North without taking focus. Check that focus moves to the status and the removed reading is announced once. If the setup cannot keep focus on the reading, record this step as untested.
- On the phone, check tap to pin and dismiss, two legend locks, date controls, rotation and scrolling with enlarged text. With speech enabled, record the actual words heard, unexpected silence, repeated speech, focus location and any gesture that blocked progress. A DOM assertion cannot supply the spoken words.

## Blank result record

| Session code, build and setup | Task | First answer and seconds | Confidence | Independent, assisted, blocked or untested | Actual speech, focus or touch behavior | Follow-up |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |

Record failures and incomplete runs as well as successes. File reproducible defects with device and build details. Repeat the blocked step after a fix. Keep raw observations separate from automated browser checks and summarize the participants and tasks actually covered before making a release claim.
