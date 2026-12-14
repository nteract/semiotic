# Helping readers learn to see more

Semiotic should help people make decisions they could not make before. Earn their attention, start with a reading they know, teach them a new one and protect what they have learned when the data changes.

Someone who can read a list of shipments can decide which shipment needs the most space. Someone who can also see the hierarchy can ask which family would suffer most from losing a single supplier. A reader who can follow a network can look for the one connection keeping two communities together. Those are different powers. A library that always recommends the most familiar chart can keep a reader from acquiring the next one.

## Six design principles

1. **Earn attention.** Even a required report competes for a reader’s time. Surprise, beauty, play and decoration can be worthwhile in themselves. A little drawing of a pear can also become a landmark. Give decoration room without making it look like a measurement.
2. **Name the transformation.** A ranked list foregrounds an ordering. A stack foregrounds a grouping and a total. A time series foregrounds a sequence. Tell the reader what you grouped, sorted, filtered or aggregated, what the denominator is and what this choice makes harder to see.
3. **Teach through recognition.** Carry a selected observation into the next view. Repeat color, names, symbols and annotations when their meaning survives. Cross-highlight by source identity. If a selected group splits, show its pieces. If a new mark also contains outsiders, explain that before highlighting it as a match.
4. **“A visualization should not betray its own encoding.”** Check the intended comparison at the size people will actually see. If the ends of the bars are indistinguishable, offer differences or a table. If points hide each other, expose counts and access to their members. A chart can be valid for one question and fail another.
5. **Expand what people can read.** Give an unfamiliar form a reason to exist, a familiar way in and a decision that rewards learning it. Preserve useful landmarks on return visits. Spend a little geometric efficiency to keep places familiar when the task warrants it. Show the cost and explain necessary moves.
6. **Let a mark change jobs.** A shape can explain a chart and carry data in its own right. An arrow beside a stack encodes a change. Put several arrows on a common scale and they become a comparison chart. Draw a line pointing to the largest gain and it can cite that arrow. Keep the reading and its sources attached through every change of role. A purely decorative flourish needs no invented data.

## Let the reader change while the data stands still

A useful question can outlive its first chart. Keep a record of the facts a reader needs, the chart conventions they can use and which answers they already know. Try a linked arrangement when a single chart asks too much. Offer to fold it into one view when the reader can locate every fact there. Keep the familiar arrangement within reach.

In *The ferry paradox*, the end of a rate bar becomes a point on a line. A stack tells the reader where to place that point horizontally. Learning the line makes a new question practical. What would the ranking look like at every shared route mix? [Recommend an insight across visits](insights.md).

Try the [clinic comparison](chart-furniture.md). Ask which clinic sees more visits at night, then which relies on the night shift for a larger fraction of its work. A grouped bar answers the first question. Its segment in a normalized stack answers the second. The counts stay available in both tables. Follow the same clinic and shift into the next week, when a third shift changes both denominators. A useful test of recognition is whether a reader can still explain why the two answers differ.

## From a stack to a tree

In *Learning to see a hierarchy*, follow Bosc through **Rank → Group → Stack → Nest**. A stack cuts a length into weighted parts. A treemap can repeat that cut inside rectangles. Each parent supplies the next whole. Multiple top-level families can share a market root when their counts add up. Independent roots with different units need their own denominators.

Bosc occupies 13/32 of the pear section, itself 32/100 of the market. The shares multiply to 13/100. A different order or set of strip breaks can move Bosc without changing that fraction. This analogy depends on positive additive weights and proportional cuts. Padding, labels and borders affect painted area. Overlapping categories can make a sum misleading even when its rectangles fit.

In **Stack**, pick an arrow. The plums move from 13 to 19. Enlarging the arrow changes the scale, while its signed reading stays +6 crates. The thin line also knows what it points to. The claim “largest” requires comparing all four changes. A reference by itself establishes only which change is being described.

## Sustain a comparison long enough to test it

Begin with a decision the reader already knows how to make. Carry the same evidence, labels and selection into an unfamiliar drawing. Invite a prediction. Then let the reader change the data in a way the familiar drawing cannot show. That is where the second drawing earns its place.

A two-stage Sankey is two stacks that remember the pairings. A librarian can balance two shelves from the stacks alone. Swap the destinations of a pair of books. Both stacks stay put, yet two more books may have been returned at the other branch. Now the crossing ribbons matter. Fold the drawing away again and keep one crossing count. With two branches, that single annotation and the stacks reconstruct every route. With three branches, try the swap entirely among the other two branches before trusting a single route label.

For each proposed metaphor, name the question that travels, show a counterexample to the first tempting overreach and try the smallest repair. Test the reverse direction separately. A note that adds no information may still help a reader notice something. A note that makes the calculation possible may still be a poor way to teach it. Ask readers to predict the effect of the next change and check the prediction against a new table.

For a reader study, randomly give one group the extended stacks comparison and another the same time with a labeled Sankey and a direct explanation. Then use new numbers, names and questions. In the handbook the library becomes a river crossing. Score two things separately, recognizing when the totals cannot answer the question and recovering a directional count once the extra clue appears. Repeat later with a fresh table and no feedback between questions. Count an increase in confident wrong answers as a cost. The interactive self-check gives immediate feedback and records no responses. It cannot establish a learning effect.

Explore [which chart can teach another](chart-metaphors.md) to compare exact observations, find complementarities and prioritize missing capabilities.

Use [compareViews](continuity.md#when-one-chart-explains-another) to test additive readings. Use a reader study for the teaching claim.

## An authoring pattern shared across frames

In the experimental host API, define readings first. Project a reading into a shape each time you need it. Give an additional reference its own ID so it can be selected separately.

~~~js
import { annotateMark, composeMarks } from "@semiotic-experiment/static-host"

const marks = composeMarks([
  { id: "then", kind: "reading", label: "Last Monday", record: "plums-1", value: 13 },
  { id: "now", kind: "reading", label: "This Monday", record: "plums-2", value: 19 },
  { id: "gain", kind: "change", label: "Plums", subjects: ["then", "now"],
    bindings: { encodedValue: "crates", orderedObservations: ["last Monday", "this Monday"] } },
  { id: "pointer", kind: "reference", label: "Plum change", subjects: ["gain"] }
])
const delta = marks.get("gain").value
const arrow = scale => ({ kind: "arrow", x1: 80, y1: 60, x2: 80 + scale * delta, y2: 60 })
const note = annotateMark(marks.project("gain", arrow(4), "annotation"), "Plums")
const main = marks.project("gain", arrow(20))
const x = main.shape.x2
const guide = marks.project("pointer", { kind: "line", x1: x, x2: x, y1: 14, y2: 50 }, "annotation")
~~~

The note’s `evidence`, `main` and `guide` all carry the same signed value, both source records and the direction of the comparison. [Pin the reading](continuity.md#follow-a-question-across-views) to guard against accidentally reversing the subtraction or switching the denominator. Pass projected marks to [observation continuity](continuity.md) for a specific source revision. Use one ID per mark in a view. Pass the note to the [annotation layer](annotations.md) for label placement. Authors choose honest scales, units and labels. A zero change needs an explicit zero cue because it has no arrow direction.

The [shared host](host-core.md) resolves definitions in order. A `sum` combines earlier subjects and rejects repeated source records. A `change` subtracts the first subject from the second. A `reference` copies one subject’s reading. A reference can point to another reference. These operations reject forward references and nonfinite results. Use stable record IDs for individual observations and distinct IDs for separate measurements of the same item.

- `partitionMarks(marks, root, box, plans)` lays out a positive sum and all its descendants. Supply a box with x, y, width and height. With no plans, each sum makes a horizontal stack. A map keyed by parent ID can supply ordered strips and an axis from the [native treemap solver](treemap-optimality.md). Neighbors share cut boundaries. Unrepresentable cuts fail.
- `revisitPartition(marks, root, width, height, fresh, previous, allowanceBps)` compares the worst long-to-short side ratio among **immediate children** for two strip plans, both evaluated with today’s weights. It needs positive safe integer sizes and weights. The prior plan must still name the same siblings in order. It qualifies when its ratio is at most the fresh ratio times (10,000 + allowance) / 10,000. The comparison uses integer products, including equality. One basis point is 0.01%. Supply the fresh candidate yourself. This rule does not search for the least movement.

## What each frame can teach

Use these as design prompts when proposing a [frame](semantic-frames.md), chart, example or recommendation. They describe lessons to try and failure cases to check. Support varies by host.

| Frame | Start with a familiar cue | New decision to try | Check before recommending |
| --- | --- | --- | --- |
| measurements | A labeled endpoint | Which change is large enough to act on? | Can the reader distinguish the ends at this width? |
| groups | A shared symbol and name | Which category needs more capacity? | Can the reader regroup without relying on hue? |
| sequences | A change arrow between dates | Did the reversal precede the event? | Does a gap look like an observation? |
| connections | A line joining two named items | Which link keeps the groups connected? | Can the reader follow a link through a crossing? |
| flows | A quantity on that line | Where did the shipment split? | Are amounts, direction and any losses explicit? |
| hierarchies | A stack inside a parent | Which branch depends on one child? | Can the reader find the parent again after a correction? |
| places | A familiar landmark | Is the pattern regional? | Could area be mistaken for population? |
| dynamics | A trail of previous positions | Which collision changed the outcome? | Can readers distinguish simulation from observation while paused? |
| parts | A labeled total | Which portion grew despite a smaller whole? | Did the denominator change? |
| distributions | A pile of individual observations | Which group has a longer tail? | Are hidden observations and bin boundaries inspectable? |

## A review readers can perform

Ask a first-time reader to find a datum, explain one transformation and make the new decision. Change one record. Ask them to find the datum again and say what changed. Repeat at phone width, with a keyboard, with reduced motion and with the text alternative. Record where they hesitate. Use that evidence when deciding how much novelty or movement to introduce.

For a stream, reconcile the selection at each revision and distinguish an updated value from a missing record. Tie [motion](animation.md) to the reading a person is following and provide stationary cues. Compare [movement](temporal-stability.md) alongside shape quality. For an AI answer, cite the records, transformation and revision. For a [suggestion](intent.md), explain which question the next chart opens up and what remains uncertain. A task score can help choose among stated options. It cannot measure delight, comprehension or trust on its own.

## What we can check

The paired math lab model proves that promoting references preserves integer readings and cited records, that repeated proportional cuts preserve a leaf’s exact share, and that relaxing the stretch allowance cannot disqualify a previously accepted plan for fixed inputs. The model composes a family total from sums of readings. The host additionally rejects a repeated contributor in a sum.

The handbook runs the Rust solver on both market deliveries, checks projected rectangles against its scene and measures movement with WebAssembly. The example uses an opt-in shared host API and custom SVG. These properties do not certify arbitrary JavaScript arithmetic, every renderer, or a person’s learning. Keep those distinctions visible when adding a claim.
