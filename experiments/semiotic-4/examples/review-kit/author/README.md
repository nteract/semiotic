# Author exercise · Regional orders

Use a fresh copy of this whole author folder. You need Node 22.23.2, npm, registry access for published dependencies and a browser. Leave the five local preview tarballs together in packages. No checkout, Rust compiler, native executable or publishing account is needed. Use the same build throughout. Tell the facilitator when you need help or encounter a missing step.

Start in the react folder, then repeat in the plain folder. Work in one folder at a time and stop each preview with Ctrl+C. Check package.json and predict which local packages each app needs.

```sh
npm install --ignore-scripts --no-audit --no-fund
npm ls --depth=0
npm run build
npm run preview
```

1. Open the printed URL. Reload with browser developer tools open. Inspect the chart surfaces, loaded WASM, network requests and the fallback with JavaScript disabled. Restore JavaScript. How do you know what the units and dates mean? Check reports.json and the source for the live view.
2. Run `node exercise.mjs` in another terminal in this app folder. Compare the regional totals with the source orders. Which records count? Change how the repeated categories are handled, then restore your starting file. Try `node exercise.mjs --callback` and explain the diagnostic. Get back to the original totals and check the order IDs. This small conversion runs separately from the precomputed chart snapshots. Editing it does not rebuild those snapshots.
3. On a fresh page block the request ending in corrected.json in developer tools, then choose **Correct refund**. Describe what remains usable. Unblock the request and retry. Correct the refund again, then undo. Try an order with pointer and keyboard. Compare a downloaded SVG with the displayed table.
4. Stop the server, remove the old library and rebuild. Repeat the reading and download checks. Record any undocumented step.

```sh
npm uninstall semiotic --ignore-scripts --no-audit --no-fund
npm ci --ignore-scripts --no-audit --no-fund
npm ls --depth=0
npm run build
npm run preview
```

See [the migration guide](migration.md) for the supported conversions and package boundaries. The dashboard uses saved server snapshots so this exercise can run on a clean laptop. The conversion exercise is the editable part. Return no customer data or private configuration.
