# Semiotic 4 chart review

**New review** · [Forecasts, complex fills, live updates and perspective](ENCODING-REVIEW.md)

[Start with the delivery routes](http://127.0.0.1:4185/v4/reference/adapters?sample=arc&runtime=javascript). If you see **Arc diagram** in the chart menu, you're ready. If the link doesn't open, start the handbook below.

## Open the handbook

Run this from **the top of the semiotic repository**. If Terminal is already somewhere inside the repository, the first line takes you there.

```sh
cd "$(git rev-parse --show-toplevel)"
npm run docs:v4:preview
```

Leave Terminal open. The links here use port 4185. If you already have a preview running, use it. If an older build opens without **Review samples**, stop it with **Control+C**, run `npm run docs:v4:build`, then start preview again. [First build and troubleshooting](README.md#first-visit-or-missing-build)

## Follow a bookshop’s sales

Start on JavaScript. Try **Show update**, then switch to a native tab and open **Read the values**. Switch back and use **Restore original**. Capture a note in the gallery if the chart, tooltip or table tells you something different.

1. [Order amounts](http://127.0.0.1:4185/v4/reference/adapters?sample=%2Fcharts%2Fhistogram&runtime=javascript). Which five-dollar interval is most common? Can you tell which axis counts orders?
2. [Daily sales](http://127.0.0.1:4185/v4/reference/adapters?sample=%2Fcharts%2Fheatmap&runtime=javascript). Which shop has the best single day, and when? Compare the cell with the highest value on the legend. Can you explain the difference?
3. [Shop balance](http://127.0.0.1:4185/v4/reference/adapters?sample=%2Fcharts%2Fwaterfall-chart&runtime=javascript). What is left after the last credit? After the update, which two changes explain the new closing balance?

## Compare four depots

Open [small multiples](http://127.0.0.1:4185/features/small-multiples). Use the live example above the Semiotic 3 archive.

1. Which depot leads for the whole week? Which days are estimates? Try **Counted days only**. Can you tell why the lead changes?
2. Turn the filter off. Focus a Saturday bar and press Enter to pin it. Press **Alt + R** (Option + R on Mac) to rank the panels. Check whether you’re still on the same depot and day.
3. Press **Alt + C** to hide the weekend. Where did focus go? Was it clear what happened to the pin?
4. Turn on **Show data tables**, narrow the window, then [add the overview](http://127.0.0.1:4185/features/composition). Is it clear that the top chart uses a different scale?

Send notes about these two pages directly. The feedback recorder below belongs to the adapter gallery.

## Record your response

Use the **Chart sample** menu to stay in one tab. The links in this guide are also useful for returning to a particular example. Use **Record feedback** below the chart for anything you want to send back. A sentence like “I thought the outer line meant a longer trip until I opened the table” helps more than a rating.

- Start with what you can tell from the picture. Then hover a mark or use Tab to focus the plot and the arrow keys to move. Escape should dismiss the tooltip. Try **Chart data** for exact readings.
- **Show update** loads a second dataset. Look for the new destination, the corrected candle or interval, and the changing order count. The gallery animates those transitions and the area chart in browser tabs unless your device requests reduced motion. Give the update a separate note if your interpretation changes. **Restore original** takes you back. In-place transitions retain the mounted chart. Switching samples opens a new chart.
- Switch environments on the same dataset. Each note belongs to its sample, environment and dataset. Return to one to edit it.
- **Download all notes** saves a Markdown file. Notes stay in this browser tab and are never submitted. Download before closing the tab, or before leaving the gallery if it warns that storage is unavailable. If you use multiple tabs, download from each one.

## A first pass

You can do the whole pass in one browser without installing another framework. For a short pass, try the delivery routes, the two views of shift waits and the calendar. Those give you a layout change, a data correction and a missing value. The full set has 22 samples. The first 15 have two editions. The last seven explore physics charts.

### Follow a delivery

Open [Arc diagram](http://127.0.0.1:4185/v4/reference/adapters?sample=arc&runtime=javascript). Follow the books leaving Bind. Move over a curved link. Compare the thickness and arrowheads. Which way do links above and below the row travel? Find the loop at Dock and the two directions between Press and Bind. Switch to **Show update** and trace the same shipment again.

Use the sample menu to try [Radial network](http://127.0.0.1:4185/v4/reference/adapters?sample=radial) and [Force network](http://127.0.0.1:4185/v4/reference/adapters?sample=force). All use the same two sets of deliveries. Choosing a new sample opens its original data. Which layout made a change easiest to spot? Which made you see a change that the data didn't support?

Roll the wheel slowly over a node, then reverse direction. With the plot focused, press **+** to zoom, **Alt + an arrow** to pan and **0** to fit. Try reading the same link in a narrow window. Note where you lose it.

### Separate change from range

Open [Candles](http://127.0.0.1:4185/v4/reference/adapters?sample=sessions). Find the session that closed where it opened. Check whether a wick and a body give you the same session. After the correction, which day would you describe differently?

Compare [High–low intervals](http://127.0.0.1:4185/v4/reference/adapters?sample=intervals). Here you only know the day's temperature extremes. Look for a day with a single temperature. Could you tell it apart from a missing observation?

### Make a decision at a boundary

In [Quadrants](http://127.0.0.1:4185/v4/reference/adapters?sample=priorities), pick a proposal to start. How would you classify one sitting right on the dividing lines? Inspect Ship and compare your rule with the chart's. Check your choice after the update.

### Compare the same measurements twice

In [Ridgeline](http://127.0.0.1:4185/v4/reference/adapters?sample=ridges), describe a typical wait on each shift. Switch to [Box plot](http://127.0.0.1:4185/v4/reference/adapters?sample=boxes). Which view would you give a shift manager? Would you change that choice after correcting the unusual wait?

In [Stacked bars](http://127.0.0.1:4185/v4/reference/adapters?sample=shares), pick the branch with the largest share shipped by bike. Click **Bike** in the legend, move the pointer away and check whether it stays highlighted. Press **Escape** in the legend to clear it. Now find the branch shipping the most parcels by bike. Record whether the drawing, tooltip and table made that distinction clear. In [Likert](http://127.0.0.1:4185/v4/reference/adapters?sample=survey), try to explain where neutral votes went.

### Look for the missing information

Try [Big number](http://127.0.0.1:4185/v4/reference/adapters?sample=value). Can you tell an improvement from a goal reached? In [Calendar heatmap](http://127.0.0.1:4185/v4/reference/adapters?sample=calendar), find a day with no orders and a day with no report. Check both after the update.

### Follow an arrival

The examples open with the final measurements. Try to answer the question from the still chart, then choose **Start over** and **Step** or **Replay arrivals** where available. Use the slider to revisit a single arrival. Does watching it change your answer?

| Sample | Try to answer from the picture first |
| --- | --- |
| [Collision swarm](http://127.0.0.1:4185/v4/reference/adapters?sample=swarm) | How many measurements share a value? Does their separation suggest different values? |
| [Gauntlet](http://127.0.0.1:4185/v4/reference/adapters?sample=gauntlet) | Which risks remain after review? Did removing a risk clear the whole item? |
| [Crucible](http://127.0.0.1:4185/v4/reference/adapters?sample=crucible) | Choose **Replay batch**. How much went into the bronze? Can you account for the difference between input and output? |
| [Unit pile](http://127.0.0.1:4185/v4/reference/adapters?sample=pile) | Replay the drops. How many items are in the last Shipping parcel? |
| [Galton board](http://127.0.0.1:4185/v4/reference/adapters?sample=galton) | Where does a yield of exactly 100 land? Switch to **Simulate peg turns**. What sets the bin now? |
| [Event drop](http://127.0.0.1:4185/v4/reference/adapters?sample=events) | Can you distinguish when a reading happened from when it arrived? |
| [Custom drops](http://127.0.0.1:4185/v4/reference/adapters?sample=custom) | Which slot stayed empty? How many books did the largest bag contain? |

In **Event drop**, stop at the fourth arrival. Check its event time, window end and watermark. Did the reading land in the window you expected? For a longer walkthrough, open [Watermarks](http://127.0.0.1:4185/examples/watermarks) in the labeled Semiotic 3 archive.

**Authors** can use [Custom drops](http://127.0.0.1:4185/v4/reference/physics-frame#custom-drops) to draw their own units. Try changing the return slots and giving two bags the same label while keeping their IDs distinct.

## Check your preferred environment

**JavaScript, React, Vue, Angular, Svelte and Web Components** mount live charts. **Python, Rust, Node.js and MCP** show SVGs made by those tools when the handbook was built. Use **Read the values** on a native review sample. Each native tab supplies its own code or arguments. The build compares drawings and readings across the four tools. Browser and native charts can expose different information. For example, the live network lets you follow links, while its native image is accompanied by a shipment table.

All twelve comparisons and the unit pile, swarm and crucible stills have ten tabs. The Galton board, event windows and custom returns use browser callbacks. On the native tabs, Plot, the calendar, the unit pile and Big number use data-only requests. The code panel shows the exact input each renderer accepts.

### Check the chart library

Use **Chart sample** to switch from **Review samples** to **Chart library**.

- In [TreeDiagram](http://127.0.0.1:4185/charts/tree-diagram?runtime=javascript), follow Library to Drama, then press **Show update**. Where does Arts end up in the radial cluster? Switch to Python and compare the branches. In [OrbitDiagram](http://127.0.0.1:4185/charts/orbit-diagram?runtime=vue), follow the same path with **L** and **N**.
- Compare the donation in [Treemap](http://127.0.0.1:4185/charts/treemap?runtime=react) and [CirclePack](http://127.0.0.1:4185/charts/circle-pack?runtime=react). Which section grew? Check **Chart data** for names too long to fit.
- In [ChordDiagram](http://127.0.0.1:4185/charts/chord-diagram?runtime=svelte), hover a ribbon. Widen the groups with **Show update** and check that the two amounts still agree.
- In [SankeyDiagram](http://127.0.0.1:4185/charts/sankey-diagram?runtime=angular), follow both returns. Press **Show update** to turn the flow vertical and color links by destination. Can you trace the fading return from Ship back to Intake? Compare the same flow in Rust.
- In [FunnelChart](http://127.0.0.1:4185/v4/reference/adapters?sample=/charts/funnel-chart), compare successive steps. Press **Show vertical**. Does the hatched loss agree with the change in bar length?
- Try [FlowMap](http://127.0.0.1:4185/v4/reference/adapters?sample=/charts/flow-map), then compare the same coast in GeoFrame, ProportionalSymbolMap and ChoroplethMap. Which view answers a question about ferry passengers? Which one shows service reliability?
- Compare a [violin](http://127.0.0.1:4185/v4/reference/adapters?sample=/charts/violin-plot) with the box and ridgeline examples above. Switch environments and check the middle half of the observations.
- In the adapter gallery, switch between the original and updated candles. Watch Thursday change direction and check that the wick stays inside the body’s width. In the big number example, compare the changing number with the table’s accepted total.
- On the choropleth, flow map and symbol map pages, choose a browser tab and press **Show update**. Follow a region, route or port. Compare its final value with a native tab. Boundaries and routes fade intact while symbols resize.
- Open AreaChart, press **Show update** and check the new peak. Try **Restore original** while the area is moving. In GroupedBarChart, follow the April leader. In GaugeChart, watch the needle move. Try a different browser framework and repeat with reduced motion enabled. The native tabs show the final values of each edition.
- Try the WordCloud in Web Components and Python. Do you rank the words in the same order?

**For authors**, choose an environment and open **Code and data**. Find the smallest change you would need to use your own data. Which part would you have to look up? A few things to try in a local example are listed below. Editing a downloaded file leaves the handbook unchanged.

| Try | Where to look | What to check |
| --- | --- | --- |
| Change the network arrangement | Browser `layout` or native `kind`. Use `nodeLabels: true` for short names and `directed: true` for weighted arrows. | Can you still identify the shipment by ID when both endpoints move? |
| Change the candle width | Set `data.bodyWidth` in pixels and move two x values close together. | A narrow gap can reduce the width. Omit this option for intervals. |
| Change point size | Set `data.pointRadius` in pixels, below half the shorter plot side. | The scales reserve room for the outer disks. Check the position of the region boundaries. |

For a live update with an existing selection, open the [runtime dashboard](http://127.0.0.1:4185/v4/examples/runtime-dashboard). Brush a batch size and press **Step**. Return to the delivery routes later without opening your notes. Which changes do you remember? Record any difference between that memory and the chart.

The review samples are v4. Some chart pages also show an identified Semiotic 3 archive. Please include the version and URL if you report a difference. The separate [facilitated review kit](examples/review-kit/README.md) stays tied to its saved revision.
