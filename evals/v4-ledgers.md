# Reading a correction in Semiotic 4

Can someone tell which category leads, how far the gap moved and which record changed? The [linked dashboard](../docs/src/v4/LedgerExercise.jsx) and the model tasks share [two ledgers](../experiments/semiotic-4/examples/ledger-readings.mjs). The second uses library books so the task can be repeated with a different unit and a different direction of change.

## Reader sessions

Run `npm run docs:v4` at the repository root. Give a reader one of the following links before showing the worked example. Alternate the starting ledger across sessions.

* [Orders first](http://127.0.0.1:4185/features/linked-charts?reading=orders)
* [Books first](http://127.0.0.1:4185/features/linked-charts?reading=books)

Ask the reader to complete both ledgers without assistance. On each ledger the reader sees labeled bars and accessible totals, records answers and confidence, opens the underlying records and can revise their answers. Feedback follows the fourth submission. The record table includes opening stock for books. A missing dollar amount stays distinct from zero.

**Save my readings** produces a local JSON file with the order, evidence shown, answers, confidence and per-question outcomes. Unknown free-text IDs are replaced with “Other ID”. Closing clears the exercise. Collect a file only with the reader’s consent. Record any help separately. A revealed table does not establish what someone read. A second attempt in the same session cannot establish delayed transfer.

## Model runs

Use the repository's Node version, root dependencies and experiment Rust toolchain. From the repository root, build the static renderer and prepare the tasks.

```sh
(cd experiments/semiotic-4 && cargo build --locked -p semiotic4-static)
node --experimental-transform-types scripts/evaluate-v4-ledgers.mjs prepare experiments/semiotic-4/target/ledger-eval
```

The command checks native mark IDs, bar widths, table values and label counts before rasterizing four native SVGs. Keep the resulting `jobs.json` and PNGs together. The fixture revision covers the chart requests, prompts, evidence and answer key. The PNG hashes identify the exact render on this machine.

Run each job in a fresh context. Send only the common `instruction`, that job's `prompt`, and its listed images and/or `grounding` objects. Never send the queue, the handbook or another trial. Before and after questions each get one snapshot. Comparison questions get both. The queue contains seven questions on each of two ledgers in each condition.

| Condition | Input | Answerable | Must abstain |
| --- | --- | ---: | ---: |
| png-only | Labeled totals | 10 | 4 |
| grounding-only | Totals, units and record IDs with amounts and omissions | 12 | 2 |
| png-plus-grounding | Both inputs | 12 | 2 |

Those are fixture counts. Neither ledger says who authorized the edit. Only the records establish the changed ID. The remaining questions concern the leader and size of the lead before and after the correction, and the absolute change in the signed difference.

### Scoring

Use one file per model and trial. Copy the fixture revision from the queue. Supply exactly one response per job, retaining the first answer even if a second succeeds. This fragment shows one response in the file format.

```json
{
  "metadata": {
    "modelId": "example",
    "clientVersion": "1",
    "fixtureRevision": "copy from jobs.json",
    "date": "2026-12-20"
  },
  "responses": [
    {
      "fixtureId": "orders/before-leader",
      "condition": "png-only",
      "attempts": [
        { "answer": null, "citations": [] },
        { "answer": "South", "citations": ["before/North", "before/South"] }
      ]
    }
  ]
}
```

Use exact strings for names and IDs, JSON numbers for amounts, and null for abstention. Cite both totals for a lead, all four totals for the swing and the record ID in both snapshots for a correction. An optional second attempt gets the same evidence. Ask the model to recheck its answer and citations without revealing the key. Keep the repair prompt and provider errors alongside the run. Missing jobs, malformed attempts, duplicate jobs and mismatched revisions fail the run.

```sh
node --experimental-transform-types scripts/evaluate-v4-ledgers.mjs score responses.json > report.json
```

The report keeps every attempt and groups counts by condition, snapshot or comparison, and first answer or repair. A claim can be correct, incorrect or unsupported. An abstention can be correct or miss an available answer. Citation matching is independent of answer accuracy. For example, both correct bar references with a reversed winner earn matched citations and an incorrect claim. Guesses about unseen records cannot earn citation credit.

The commands run locally without provider calls. [Fixture tests](../docs/src/v4/ledgerReadings.test.js) and [browser checks](../scripts/lib/check-v4-ledgers.mjs) verify the tasks. They supply no human or model performance estimates.
