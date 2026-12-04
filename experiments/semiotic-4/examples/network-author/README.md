# Network layout controls

Open `network-author.html` from the network CI artifact for an offline layout editor. The page runs the Rust solver in WebAssembly every time you change a goal, return threshold or side preference. Its example inputs and layout engine are embedded in the HTML file.

Start with **Circular Sankey → Rework and inspection**. The table beneath the drawing lists every return, including its value and both endpoints. Set **Maximum full returns** to zero to see every return as two fades. Move the pointer over either end to highlight the pair and read its direction and value. Press Enter to select a mark, the arrow keys to move between paired ends, and Escape to clear the selection. **Use both sides** enables a separate side preference for each return.

Use **Set importance** to switch between weights and on/off choices. In on/off mode, the enabled goals carry equal importance. In weighted mode, zero disables a goal. The solver scales its measures across the candidate drawings before applying the weights. The table under **What changed** shows the original units. **Starting layout** lets you inspect the baseline under the same routing settings.

Use **What readers need** to rank reader needs in place of setting weights. Tick a need to state it. Ticked needs stay at the top in the order you ticked them, and the move buttons take one earlier or later. The sliders show the weights the engine chose, and **What your priorities chose** lists each need with its result, the settings it chose and the measured cost. Move a slider and that goal is yours: the request carries your weights, and the table marks the need as overridden. The list offers the needs that have a setting on the current chart, and it is hidden on a chart that takes no intent. [Reader intent](../../contracts/intent.md)

The chart selector covers flow, node-link, matrix and hierarchy layouts. The two matrix examples illustrate a connection matrix and a dependency matrix built from a published Network Atlas projection. Inspect a matrix cell or chord to see the contributing directed links. **Author settings** exposes the corresponding JSON for the active example.

## Local review

From `experiments/semiotic-4`, build the network crate for `wasm32-unknown-unknown` and copy its output to `target/network-author.wasm`. Serve the experiment directory and open `/examples/network-author/`. Add `?example=return-work`, `?example=fulfillment` or `?example=dependencyMatrix` to share a particular example.

```sh
cargo build --release --locked --target wasm32-unknown-unknown -p semiotic4-network --example network_author
cp target/wasm32-unknown-unknown/release/examples/network_author.wasm target/network-author.wasm
npx --no-install vite preview --outDir . --host 127.0.0.1 --port 4181 --strictPort
```

With `esbuild` and `playwright` available to Node, the same review can be packaged and tested independently.

```sh
node scripts/pack-network-author.mjs target/network-author.wasm target/network-author.html
NETWORK_BROWSER=chromium node scripts/check-network-author.mjs
NETWORK_BROWSER=firefox node scripts/check-network-author.mjs
NETWORK_BROWSER=webkit node scripts/check-network-author.mjs
node scripts/check-network-author.mjs "file://$PWD/target/network-author.html"
```
