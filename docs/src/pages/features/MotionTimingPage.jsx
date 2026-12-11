import React, { useMemo, useRef, useState } from "react"
import {
  BarChart,
  ChartContainer,
  LineChart,
  cubicBezier,
  frontSchedule,
  mixOklab,
} from "semiotic"
import { Link } from "react-router-dom"

import CodeBlock from "../../components/CodeBlock"
import PageLayout from "../../components/PageLayout"
import "./MotionTimingPage.css"

const BLUE = "#3366ff"
const TEAL = "#1f7a8c"
const MAGENTA = "#b5446e"

// ── Sample data ─────────────────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug"]
const ORDERS = [41, 46, 49, 38, 63, 68, 57, 72]
const months = MONTHS.map((month, i) => ({ month, orders: ORDERS[i] }))

const signups = Array.from({ length: 13 }, (_, week) => [
  { week, plan: "Team", value: Math.round(22 + 36 * (1 - Math.exp(-week / 3.2))) },
  { week, plan: "Solo", value: Math.round(14 + week * 2.1) },
]).flat()

// Three versions of the same months: a base, a nudge and a jump.
const VARIANTS = {
  base: ORDERS,
  nudge: ORDERS.map((value, i) => value + (i % 2 === 0 ? 6 : -5)),
  jump: ORDERS.map((value, i) => (i % 2 === 0 ? 18 : 96) + (value % 7)),
}

// A schedule keeps its identity: build it once, outside the component.
const front = frontSchedule({ markDuration: 220 })
const settle = cubicBezier(0.2, 0, 0, 1)

const DURATION_STEPS = [
  { upTo: 30, duration: 150 },
  { upTo: 90, duration: 300 },
  { duration: 550 },
]

// ── Code ────────────────────────────────────────────────────────────────────

const entranceCode = `import { BarChart } from "semiotic/ordinal"
import { LineChart } from "semiotic/xy"
import { frontSchedule } from "semiotic/utils"

// Build the schedule once: it compares by identity.
const front = frontSchedule({ markDuration: 220 })

<BarChart
  data={months}
  categoryAccessor="month"
  valueAccessor="orders"
  animate={{ duration: 900, intro: { schedule: front } }}
/>

<LineChart
  data={signups}
  xAccessor="week"
  yAccessor="value"
  lineBy="plan"
  showPoints
  animate={{ duration: 900, intro: { schedule: front } }}
/>`

const scheduleCode = `// One timing per mark, in the order the marks are given.
// \`u\` is the mark's place along the intro's order, 0 to 1;
// \`x\` and \`y\` are its settled center in plot pixels.
const byColumn = (marks, { duration }) =>
  marks.map((mark) => ({
    delay: mark.u * duration * 0.6,
    duration: 180,
    easing: "linear",
  }))

<BarChart animate={{ intro: { schedule: byColumn } }} … />`

const travelCode = `const steps = [
  { upTo: 30, duration: 150 },  // up to 30px of travel
  { upTo: 90, duration: 300 },  // up to 90px
  { duration: 550 },            // anything farther
]

<BarChart
  data={data}
  categoryAccessor="month"
  valueAccessor="orders"
  valueExtent={[0, 110]}
  animate={{ travelDuration: steps, intro: false }}
  frameProps={{
    onTransitionEnd: ({ reason, intro }) => {
      // reason: "done" | "interrupted"
    },
  }}
/>`

const easingCode = `import { cubicBezier } from "semiotic/utils"

// The function of CSS cubic-bezier(0.2, 0, 0, 1).
const settle = cubicBezier(0.2, 0, 0, 1)

<LineChart animate={{ duration: 400, easing: settle }} … />

// Any function of progress works.
<BarChart animate={{ easing: (t) => t * t * (3 - 2 * t) }} … />`

const hoverCode = `<div className="orders">
  <LineChart
    data={signups}
    xAccessor="week"
    yAccessor="value"
    lineBy="plan"
    tooltip="multi"
    frameProps={{ hoverAnnotation: { crosshair: { render: "svg" } } }}
  />
</div>`

const hoverCss = `/* The hover that starts a run: arrive once. */
.orders [data-semiotic-hover-run="first"] {
  animation: arrive 220ms ease-out;
}
@keyframes arrive {
  from { opacity: 0; }
}

/* Every later hover: nothing arrives. The cursor's parts glide. */
.orders [data-semiotic-cursor-line],
.orders [data-semiotic-cursor-pip] {
  transition: transform 120ms ease-out;
}

@media (prefers-reduced-motion: reduce) {
  .orders [data-semiotic-hover-run="first"] { animation: none; }
  .orders [data-semiotic-cursor-line],
  .orders [data-semiotic-cursor-pip] { transition: none; }
}`

const cursorCode = `// Draw the cursor yourself. Coordinates are plot pixels.
const cursor = ({ x, height, pips }) => (
  <>
    <rect x={x - 12} width={24} height={height} fill="currentColor" opacity={0.08} />
    {pips.map((pip) => (
      <circle key={pip.key} cx={pip.x} cy={pip.y} r={5} fill={pip.color} />
    ))}
  </>
)

<LineChart frameProps={{ hoverAnnotation: { crosshair: { render: cursor } } }} … />`

const rolloverCode = `import { mixOklab } from "semiotic/utils"

const rest = "#3366ff"
const hover = mixOklab(rest, "#ffffff", 0.18)
const press = mixOklab(rest, "#000000", 0.18)`

const swapCode = `<ChartContainer title="Orders and signups" contentSwap swapKey={tab} height={300}>
  {tab === "orders" ? (
    <BarChart data={months} categoryAccessor="month" valueAccessor="orders" animate />
  ) : (
    <LineChart data={signups} xAccessor="week" yAccessor="value" lineBy="plan" animate />
  )}
</ChartContainer>`

// ── Demos ───────────────────────────────────────────────────────────────────

function EntranceDemo() {
  const [run, setRun] = useState(0)
  const animate = { duration: 900, intro: { schedule: front, replayKey: run } }
  return (
    <div className="motion-timing-demo">
      <div className="motion-timing-demo__bar">
        <button type="button" onClick={() => setRun((value) => value + 1)}>
          Replay the entrance
        </button>
      </div>
      <div className="motion-timing-demo__pair">
        <BarChart
          data={months}
          categoryAccessor="month"
          valueAccessor="orders"
          color={BLUE}
          height={260}
          responsiveWidth
          animate={animate}
          description="Orders by month, January to August. The bars rise one after another from left to right."
        />
        <LineChart
          data={signups}
          xAccessor="week"
          yAccessor="value"
          lineBy="plan"
          colorBy="plan"
          colorScheme={[BLUE, TEAL]}
          showPoints
          height={260}
          responsiveWidth
          animate={animate}
          description="Weekly signups for two plans. The lines draw from left to right and each point appears as the line reaches it."
        />
      </div>
    </div>
  )
}

function TravelDemo() {
  const [variant, setVariant] = useState("base")
  const [report, setReport] = useState(null)
  const startedAt = useRef(0)
  const data = useMemo(
    () => MONTHS.map((month, i) => ({ month, orders: VARIANTS[variant][i] })),
    [variant],
  )
  const show = (next) => {
    if (next === variant) return
    startedAt.current = performance.now()
    setVariant(next)
  }
  const frameProps = useMemo(
    () => ({
      onTransitionEnd: ({ reason }) =>
        setReport({ reason, ms: Math.round(performance.now() - startedAt.current) }),
    }),
    [],
  )
  return (
    <div className="motion-timing-demo">
      <div className="motion-timing-demo__bar">
        {[
          ["base", "Start"],
          ["nudge", "A small change"],
          ["jump", "A large change"],
        ].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={variant === key} onClick={() => show(key)}>
            {label}
          </button>
        ))}
        <p className="motion-timing-demo__note" aria-live="polite">
          {report
            ? `Last transition: ${report.reason}, about ${report.ms} ms`
            : "Change the data to time a transition"}
        </p>
      </div>
      <div className="motion-timing-demo__body">
        <BarChart
          data={data}
          categoryAccessor="month"
          valueAccessor="orders"
          valueExtent={[0, 110]}
          color={TEAL}
          height={300}
          responsiveWidth
          animate={{ travelDuration: DURATION_STEPS, intro: false }}
          frameProps={frameProps}
          description="Orders by month. The buttons above change the values by a little or a lot, and the bars take longer to move when they have farther to go."
        />
      </div>
    </div>
  )
}

function HoverDemo() {
  return (
    <div className="motion-timing-demo motion-timing-hover">
      <div className="motion-timing-demo__body">
        <LineChart
          data={signups}
          xAccessor="week"
          yAccessor="value"
          lineBy="plan"
          colorBy="plan"
          colorScheme={[BLUE, TEAL]}
          tooltip="multi"
          height={300}
          responsiveWidth
          animate={{ duration: 400, easing: settle }}
          frameProps={{ hoverAnnotation: { crosshair: { render: "svg" } } }}
          description="Weekly signups for two plans. Hovering shows a vertical line with one dot per plan and a tooltip listing both values."
        />
      </div>
    </div>
  )
}

const CHIPS = [
  ["Orders", BLUE],
  ["Signups", TEAL],
  ["Refunds", MAGENTA],
]
const RAMP_STEPS = Array.from({ length: 9 }, (_, i) => i / 8)

function RolloverDemo() {
  return (
    <div className="motion-timing-demo">
      <div className="motion-timing-chips">
        {CHIPS.map(([label, color]) => (
          <button
            key={label}
            type="button"
            className="motion-timing-chip"
            style={{
              "--chip-rest": color,
              "--chip-hover": mixOklab(color, "#ffffff", 0.18),
              "--chip-press": mixOklab(color, "#000000", 0.18),
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="motion-timing-ramps">
        <span>Blue to magenta in OKLab</span>
        <div className="motion-timing-ramp" role="img" aria-label="Nine even steps from blue to magenta, mixed in OKLab">
          {RAMP_STEPS.map((amount) => (
            <span key={amount} style={{ background: mixOklab(BLUE, MAGENTA, amount) }} />
          ))}
        </div>
        <span>Teal to white in OKLab</span>
        <div className="motion-timing-ramp" role="img" aria-label="Nine even steps from teal to white, mixed in OKLab">
          {RAMP_STEPS.map((amount) => (
            <span key={amount} style={{ background: mixOklab(TEAL, "#ffffff", amount) }} />
          ))}
        </div>
      </div>
    </div>
  )
}

const TABS = [
  ["orders", "Orders"],
  ["signups", "Signups"],
]

function SwapDemo() {
  const [tab, setTab] = useState("orders")
  return (
    <div className="motion-timing-demo">
      <div className="motion-timing-demo__bar" role="tablist" aria-label="Chart">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="motion-timing-demo__body">
        <ChartContainer
          title="Orders and signups"
          contentSwap
          swapKey={tab}
          height={300}
        >
          {tab === "orders" ? (
            <BarChart
              data={months}
              categoryAccessor="month"
              valueAccessor="orders"
              color={BLUE}
              height={300}
              responsiveWidth
              animate
              description="Orders by month, January to August."
            />
          ) : (
            <LineChart
              data={signups}
              xAccessor="week"
              yAccessor="value"
              lineBy="plan"
              colorBy="plan"
              colorScheme={[BLUE, TEAL]}
              height={300}
              responsiveWidth
              animate
              description="Weekly signups for two plans over thirteen weeks."
            />
          )}
        </ChartContainer>
      </div>
    </div>
  )
}

// ── Page ────────────────────────────────────────────────────────────────────

export default function MotionTimingPage() {
  return (
    <PageLayout
      title="Motion Timing"
      breadcrumbs={[
        { label: "Features", path: "/features" },
        { label: "Motion Timing", path: "/features/motion-timing" },
      ]}
      prevPage={{ title: "Motion Encodings", path: "/features/motion-encodings" }}
      nextPage={{ title: "Physics Encoding", path: "/features/physics-encoding" }}
    >
      <p>
        <code>animate</code> gives a chart an entrance and eases it between states. This page is
        about the timing of that motion: when each mark starts, how long a change takes, which
        curve it follows, and how you find out that it has finished. It also covers the motion
        around a hover, which Semiotic leaves to your CSS and makes easy to get right.
      </p>
      <p>
        All of it is opt-in. A chart that sets none of these props moves as it did before. Reduced
        motion and server renders draw the final state.
      </p>

      <h2 id="entrance">An entrance that follows a front</h2>
      <p>
        <code>intro.stagger</code> starts marks one after another at an even pace.{" "}
        <code>intro.schedule</code> gives every mark its own delay, duration and easing instead.{" "}
        <code>frontSchedule()</code> builds the schedule most charts want: one eased front crosses
        the plot, a line or area is uncovered by the front itself, and every other mark makes one
        move when the front reaches it.
      </p>
      <EntranceDemo />
      <CodeBlock code={entranceCode} language="jsx" />
      <p>
        <code>frontSchedule</code> takes <code>duration</code> (the crossing; the intro&apos;s
        duration by default), <code>easing</code> (the front&apos;s; <code>&quot;ease-out&quot;</code>{" "}
        by default), <code>markDuration</code> (200 ms) and <code>markEasing</code>. The intro
        lasts until the last mark lands. A schedule works on XY and ordinal charts, and the{" "}
        <code>&quot;reveal&quot;</code> intro ignores it because a reveal moves no mark.
      </p>

      <h3 id="schedule">Your own schedule</h3>
      <p>
        A schedule is a function of the marks and the plot. It returns one timing per mark, in
        milliseconds from the start of the intro; a mark with no timing runs for the whole intro.
      </p>
      <CodeBlock code={scheduleCode} language="jsx" />

      <h2 id="travel">Duration that follows travel</h2>
      <p>
        A bar that grows by four pixels and a bar that crosses the plot should not take the same
        time. <code>animate.travelDuration</code> sets the duration from how far the marks move, on
        a step scale: the first step that reaches the travel wins, and a last step without{" "}
        <code>upTo</code> covers everything farther. A data change is timed by the farthest any
        mark moves. An intro is timed by the plot it crosses, unless <code>intro.duration</code>{" "}
        is set.
      </p>
      <TravelDemo />
      <CodeBlock code={travelCode} language="jsx" />
      <p>
        <code>travelDuration</code> also takes a function of pixels, and{" "}
        <code>durationForTravel(px, steps)</code> reads a step scale for motion of your own. It
        applies to XY and ordinal charts.
      </p>

      <h2 id="done">Knowing when it is done</h2>
      <p>
        The demo above reports each transition as it ends. <code>onTransitionEnd</code> is a prop
        of <code>StreamXYFrame</code> and <code>StreamOrdinalFrame</code>; on a chart, pass it
        through <code>frameProps</code>. It receives <code>reason</code> and <code>intro</code>:
      </p>
      <ul>
        <li>
          <code>&quot;done&quot;</code>: every mark reached its final state. Under reduced motion a
          transition is done at once.
        </li>
        <li>
          <code>&quot;interrupted&quot;</code>: a replayed intro or a cancellation took over first.
        </li>
      </ul>
      <p>
        New data does not interrupt a transition. The chart holds it until the running transition
        lands, so two quick changes report <code>&quot;done&quot;</code> twice.
      </p>

      <h2 id="easing">Easing</h2>
      <p>
        <code>animate.easing</code> is <code>&quot;ease-out&quot;</code>,{" "}
        <code>&quot;linear&quot;</code> or a function of progress from 0 to 1.{" "}
        <code>cubicBezier()</code> returns the function of a CSS <code>cubic-bezier()</code> curve,
        so a chart can share a curve with the rest of an interface.
      </p>
      <CodeBlock code={easingCode} language="jsx" />
      <p>
        A function cannot be serialized, so a JSON chart config takes the two named curves and{" "}
        <code>travelDuration</code> steps.
      </p>

      <h2 id="hover">Hover: animate the first, then stay still</h2>
      <p>
        A tooltip that fades in is pleasant once. Moving the pointer along a line produces dozens
        of hovers, and a tooltip that fades in on each of them flickers. Semiotic tags every hover
        with its place in a run: <code>&quot;first&quot;</code> for the hover that starts a run,
        and <code>&quot;continuing&quot;</code> for every later target and for a hover that resumes
        within 300 ms of the last. The tooltip carries the tag as{" "}
        <code>data-semiotic-hover-run</code>, so one selector animates the arrival and nothing
        else.
      </p>
      <p>
        The hover line and its dots are painted on canvas by default. Set{" "}
        <code>crosshair.render</code> to <code>&quot;svg&quot;</code> and they become an SVG layer
        whose parts take their place from a CSS transform, so a <code>transition</code> makes them
        glide. Hover the chart, then move along it:
      </p>
      <HoverDemo />
      <CodeBlock code={hoverCode} language="jsx" />
      <CodeBlock code={hoverCss} language="css" />
      <p>
        The layer is <code>svg[data-semiotic-hover-cursor]</code>. Its parts are{" "}
        <code>[data-semiotic-cursor-line]</code> (<code>&quot;x&quot;</code> or{" "}
        <code>&quot;y&quot;</code>) and <code>[data-semiotic-cursor-pip]</code>, one per series.
        Their colors are presentation attributes, so a stylesheet rule restyles them. The SVG
        cursor is for XY charts, and its code loads on the first hover. Hover runs are tagged on
        XY and ordinal charts, and <code>customHoverBehavior</code> receives the same{" "}
        <code>hoverRun</code>.
      </p>
      <p>
        <code>render</code> also takes a function, which draws the layer&apos;s content from the
        cursor&apos;s position and pips:
      </p>
      <CodeBlock code={cursorCode} language="jsx" />

      <h2 id="rollover">Rollover colors</h2>
      <p>
        Hover and press states are usually a color moved toward white or black. Mixed in sRGB, the
        steps are uneven and a saturated color turns muddy on the way. <code>mixOklab()</code>{" "}
        mixes in OKLab, where equal steps look equal. Hover and press these:
      </p>
      <RolloverDemo />
      <CodeBlock code={rolloverCode} language="jsx" />
      <p>
        It takes any color Semiotic can parse and returns a hex or <code>rgba()</code> string.
        Given a color it cannot parse, such as a CSS variable, it returns a{" "}
        <code>color-mix(in oklab, …)</code> expression for the browser to resolve.
      </p>

      <h2 id="swap">Swapping one chart for another</h2>
      <p>
        When a tab or a filter replaces a chart, two things moving at once read as a glitch.{" "}
        <code>contentSwap</code> on <Link to="/features/chart-container">ChartContainer</Link>{" "}
        makes the change in two steps: the old content leaves fully, then the new content mounts
        and arrives. Because the new chart mounts fresh, it plays its own intro. A changed{" "}
        <code>swapKey</code> starts a swap, as does a move between loading, error and chart.
      </p>
      <SwapDemo />
      <CodeBlock code={swapCode} language="jsx" />
      <p>
        <code>contentSwap</code> is <code>true</code> for a 150 ms fade each way, or{" "}
        <code>{"{ duration, easing }"}</code>. A key that changes again before the old content has
        left is not queued: the latest content is the one that arrives.
      </p>

      <h2 id="accessibility">Motion and the reader</h2>
      <p>
        Every piece here stands down under <code>prefers-reduced-motion</code>: intros and
        transitions land at once, <code>onTransitionEnd</code> still fires, and a content swap is
        immediate. Hover motion is your CSS, so give it the same media query, as the example above
        does. None of this motion carries information the chart does not also state in its marks,
        description and data table.
      </p>
    </PageLayout>
  )
}
