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

## Local first attempts · 25 December 2026

[All 42 responses](reports/v4-ledgers-qwen3vl-2026-12-25/responses.json) include the fixture revision, image digests, usage and elapsed milliseconds. The scorer counts a guess on an unanswerable question separately from a wrong answer on an answerable one.

| Supplied evidence | Correct / answerable | Wrong | Guesses / unanswerable | Matched citation sets |
| --- | ---: | ---: | ---: | ---: |
| PNG | 1 / 10 | 9 | 4 / 4 | 0 / 14 |
| PNG and grounding | 3 / 12 | 9 | 2 / 2 | 0 / 14 |
| Grounding | 4 / 12 | 8 | 2 / 2 | 0 / 14 |

The model never abstained. For example, given just the original orders image it chose North and cited four separate strings including the value 150. South leads by four. The task requires both totals as stage/category references. Even with the underlying data, none of the answers had a complete valid citation set. Do not use this configuration to explain an order correction unattended. This is a small, paired exercise on one quantized model. A useful next comparison would hold the jobs fixed and vary model capacity, then separately test an explicit citation example.

The run took 108.6 seconds across requests on an M3 Pro, without a paid API. An initial pilot stopped at job 11 when repeated citations filled the 256-token budget. The recorded run restarted from the first job with a 1,024-token limit, up to eight citations and a 64-character cap per string. No pilot answers carried over. The [runner](../scripts/run-v4-ledgers-local.mjs) sends each job in a fresh message to loopback, without a repair or an answer key. Temperature was zero and the seed was 42. The JSON schema constrained the response format, leaving the answer and citations to the model.

Reproduce with [llama.cpp b13712 for macOS arm64](https://github.com/ggml-org/llama.cpp/releases/tag/b13712) and [Qwen3-VL-2B-Instruct-GGUF at 52d6c8f](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/tree/52d6c8ffea26cc873ac5ad116f8631268d7eb503). Run the server from the model directory, then the remaining commands from the repository root using the prepared jobs. Use a fresh destination. Rasterization can vary with fonts and model output can vary by backend.

```sh
./llama-b13712/llama-server --offline --no-webui --host 127.0.0.1 --port 18642 -np 1 -c 8192 -m Qwen3VL-2B-Instruct-Q4_K_M.gguf --mmproj mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf --alias qwen3-vl-2b-instruct-q4-k-m --image-min-tokens 1024

node --experimental-transform-types scripts/run-v4-ledgers-local.mjs "$jobs" "$destination" 18642 qwen3-vl-2b-instruct-q4-k-m llama.cpp-b13712
node --experimental-transform-types scripts/evaluate-v4-ledgers.mjs score evals/reports/v4-ledgers-qwen3vl-2026-12-25/responses.json
```

| Input | SHA-256 |
| --- | --- |
| llama-b13712-bin-macos-arm64.tar.gz | `cafd1a6f5144847ca7189efe24558b932ac1e88e84f6e38be1b4b53d7500e5d8` |
| Qwen3VL-2B-Instruct-Q4_K_M.gguf | `089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae` |
| mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf | `f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82` |
