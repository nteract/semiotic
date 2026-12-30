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

## Matched 8B comparison · 25 December 2026

The larger model [with the original instructions](reports/v4-ledgers-qwen3vl-8b-2026-12-25/original.json) answered 23 of 34 answerable questions correctly and abstained on all eight unanswerable questions. [Adding fictional format examples](reports/v4-ledgers-qwen3vl-8b-2026-12-25/examples.json) raised that to 28 correct with the same eight abstentions. Each run started 42 independent conversations. We kept the same four PNG hashes, questions, data, rubric, seed, temperature, client and output constraints as in the 2B run. The examples illustrate winners, swings, changed IDs and abstention. They use unrelated names and numbers. Each file contains the exact instruction.

| 8B input | Correct / answerable | Correct abstentions | Matched citation sets | Correct with matched citations |
| --- | ---: | ---: | ---: | ---: |
| PNG | 4 / 10 | 4 | 0 | 0 |
| PNG with examples | 8 / 10 | 4 | 6 | 4 |
| PNG and grounding | 10 / 12 | 2 | 4 | 3 |
| PNG and grounding with examples | 10 / 12 | 2 | 10 | 8 |
| Grounding | 9 / 12 | 2 | 3 | 1 |
| Grounding with examples | 10 / 12 | 2 | 10 | 8 |

**All six remaining errors had valid citations.** They were the two swings under all three conditions. North minus South went from −4 to +8, a change of 12 dollars. Grove minus Lake went from +6 to −10, a change of 16 books. Check the arithmetic independently of the cited rows. With the complete traces, [explainTotalChange](../experiments/semiotic-4/packages/communication/total-change.mjs) already does this deterministically. Test the same instructions on unseen ledgers before drawing broader conclusions. This comparison uses one local quantization per model size and one run per instruction. It measures no reader outcomes.

The original and example runs took 310.7 and 303.9 seconds across requests on the same M3 Pro. Use [Qwen3-VL-8B-Instruct-GGUF at f982a07](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/tree/f982a07559d4a2f6c8744d840bf6fccab30eea96) with the same server build. Start the server in its own terminal, then run the loop in the repository with `jobs` set to the prepared directory and `destination` an existing output directory with no previous variant folders.

```sh
./llama-b13712/llama-server --offline --no-webui --host 127.0.0.1 --port 18642 -np 1 -c 8192 -m Qwen3VL-8B-Instruct-Q4_K_M.gguf --mmproj mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf --alias qwen3-vl-8b-instruct-q4-k-m --image-min-tokens 1024

for variant in original examples
do
  node --experimental-transform-types scripts/run-v4-ledgers-local.mjs "$jobs" "$destination/$variant" 18642 qwen3-vl-8b-instruct-q4-k-m llama.cpp-b13712 "$variant"
  node --experimental-transform-types scripts/evaluate-v4-ledgers.mjs score "$destination/$variant/responses.json"
done
```

| Input | SHA-256 |
| --- | --- |
| Qwen3VL-8B-Instruct-Q4_K_M.gguf | `67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2` |
| mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf | `c6ba85508d82f42590e6eb77d5340369ab6fecf107a7561d809523d8aa5f3bfd` |

To check the recorded runs without inference, pass either archived JSON file to `score` directly. No model or server is needed.

## Held-out ledgers and arithmetic

The new fixtures use different categories, units, IDs and values. West keeps a lead of 29 rides that falls to 16. Pier moves from 14 crates behind Yard to 7 ahead when C7 changes both destination and amount. The absolute changes are 13 and 21. The model sees only the inputs for the current question. Both [original instructions](reports/v4-ledgers-qwen3vl-8b-2026-12-25/holdout-original.json) and [fictional examples](reports/v4-ledgers-qwen3vl-8b-2026-12-25/holdout-examples.json) use the same 8B model, server and sampling settings as above. The requests took 281.1 and 302.9 seconds respectively.

The [comparison](../scripts/lib/v4-ledger-eval.mjs) preserves the raw first attempts and computes a separate result for the four swing questions with record evidence. It rebuilds sums from those records, checks them against the supplied totals and uses `explainTotalChange` to reconcile the signed change. It refuses inconsistent revisions, units, omissions, totals and unreconciled changes. Only the supplied job enters the calculation. All image-only answers remain the model's. This is a replay of two ways to answer the same evaluation jobs. It makes no change to model weights or a production API.

| Fixtures and instructions | Raw correct / 34 | With calculation / 34 | Correct with complete citations, raw → calculated | Abstentions / 8 |
| --- | ---: | ---: | ---: | ---: |
| Orders and books, original | 23 | 27 | 4 → 8 | 8 |
| Orders and books, examples | 28 | 32 | 20 → 24 | 8 |
| Rides and crates, original | 26 | 28 | 4 → 7 | 7 |
| Rides and crates, examples | 31 | 33 | 19 → 22 | 7 |

The remaining errors with examples on the new fixtures were an image-only swing of 11 instead of 21 and a guess of West for a record ID unavailable in the image. The key lesson for a consumer is to require record evidence for a record claim. A correct answer alone says nothing about the quality of the citations. Two new ledgers and one run per instruction cannot establish general accuracy.

Use the same local server and working directory as above. The optional final argument selects the new set. Keep the original outputs for scoring.

```sh
jobs=experiments/semiotic-4/target/ledger-eval/holdout
node scripts/evaluate-v4-ledgers.mjs prepare "$jobs" holdout
for variant in original examples
do
  node scripts/run-v4-ledgers-local.mjs "$jobs" "$destination/held-$variant" 18642 qwen3-vl-8b-instruct-q4-k-m llama.cpp-b13712 "$variant" holdout
done
```

Replay without inference using `node scripts/evaluate-v4-ledgers.mjs compare evals/reports/v4-ledgers-qwen3vl-8b-2026-12-25/holdout-examples.json holdout`. Use `score` for the unmodified attempts. Omit `holdout` for the original fixtures.

## Record attribution and abstention

The `compare` command retains the raw and swing-only results. Its additional `guarded` replay answers the benchmark’s named tasks from the client’s own observations. It checks each total against the records, computes leads and changes, and requires matching rosters with exactly one changed contribution before naming a record. It declines image-only ID questions and all authorization questions. Other image-only answers stay unchanged. Malformed evidence fails validation. The router uses the task kind supplied in the fixture ID. It has no general question parser.

| Archived 8B run with examples | Correct claims out of 34, raw → guarded | Correct abstentions out of 8 | Matched citation sets, raw → guarded |
| --- | --- | --- | --- |
| Original | 28 → 32 | 8 → 8 | 26 → 30 |
| Held out | 31 → 33 | 7 → 8 | 22 → 30 |

Across these two previously collected runs the remaining three wrong answers and eight invalid citation sets are image-only. These are replays with a deterministic policy. The original attempts and model accuracy have not changed. The two corrections in which B12 or B18 moves yield exactly the same four displayed totals. The regression tests change the records while holding the job ID fixed, so an answer derived from a memorized ID fails.

## Unseen arithmetic and ambiguous IDs · 30 December 2026

The [challenge run](reports/v4-ledgers-qwen3vl-8b-2026-12-30/challenge.json) adds a changed museum record that also moves categories, a coffee refund with redacted IDs and two sail records sharing a batch ID. Three ledgers × seven questions × three evidence conditions gave 63 fresh conversations. Each received one neutral request to recheck the same evidence, without feedback or the rubric. The model, localhost client, examples and decoding settings match the 8B protocol above. The archive contains the six PNG hashes, fixture revision, instructions and both answers per job.

| First attempt | Correct / answerable | Wrong claim | Correct abstentions / required | Unsupported claim | Matched / invalid citations | Fully correct including abstentions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| PNG | 12/15 | 3 | 6/6 | 0 | 8 / 7 | 13/21 |
| PNG with records | 15/16 | 1 | 3/5 | 2 | 9 / 9 | 11/21 |
| Records | 13/16 | 3 | 4/5 | 1 | 11 / 6 | 13/21 |

No answerable question was skipped and no claim lacked a citation. A correct set of source names can accompany incorrect arithmetic. Rechecking fixed **zero** and regressed **zero** on each of the answer, citation and joint measures. The model missed the museum swing in all three conditions. It also reversed the sailing leader twice when shown only the images.

The deterministic guard got 16/16 claims, 16 matched sets and 5/5 abstentions in each condition with records. Anonymous rows can support arithmetic after checking totals. They cannot establish a unique cross-edition identity. The guard left image arithmetic untouched. These are scripted checks of known task kinds and a single local model, separate from any human observations.

```sh
jobs=experiments/semiotic-4/target/ledger-eval/challenge
node scripts/evaluate-v4-ledgers.mjs prepare "$jobs" challenge
node scripts/run-v4-ledgers-local.mjs "$jobs" "$destination/challenge" 18644 qwen3-vl-8b-instruct-q4-k-m llama.cpp-b13712 examples challenge recheck
node scripts/evaluate-v4-ledgers.mjs compare evals/reports/v4-ledgers-qwen3vl-8b-2026-12-30/challenge.json challenge
```

Run just the last line to rescore the archive. Read `raw.repairs` for transitions by condition. Citation success accepts a matched set or no citation on a null answer. Joint success requires the right answer as well. Routed attempts replace the covered trials, so use only raw pairs to assess rechecking.
