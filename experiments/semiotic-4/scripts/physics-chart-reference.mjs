import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

function circuitProps(api, { modules, pipes }) {
  const ids = modules.map((m) => m.id)
  const revision = "physics-review-1"
  const spec = {
    schemaVersion: "0.2",
    coordinate: { kind: "ordinal", sectionIds: ids },
    relations: {
      directed: true,
      edgeIdRequired: true,
      parallelEdges: "keep-by-id",
      selfLoops: "keep-by-id"
    },
    evidencePolicyId: "review-aggregate",
    measures: {},
    motifs: {
      catalogId: "atlas-core",
      catalogVersion: "1",
      countUnit: "entity",
      anchor: "completion"
    },
    forest: {
      display: {
        kind: "rooted-backbone",
        roots: [ids[0]],
        rankingPolicyId: "rooted-traversal:id-asc"
      },
      requiredPaths: { roots: [ids[0]], relationScopeId: "directed-admitted" }
    },
    dataRevision: revision,
    temporal: { kind: "window", start: 0, end: 1 }
  }
  const prepared = api.prepareNetworkAtlas(spec, {
    graphRef: "physics-review",
    revision,
    nodes: ids.map((id) => ({ id, sectionId: id })),
    edges: pipes.map((p) => ({ id: p.id, source: p.source, target: p.target })),
    occurrences: [],
    measureValues: []
  })
  assert.ok(prepared.ok, JSON.stringify(prepared.issues))
  const circuit = api.prepareFlowCircuit(
    prepared.atlas,
    ids.map((id) => ({
      nodeId: id,
      label: id,
      unit: "records",
      queueDiscipline: "fifo"
    }))
  )
  const entry = {
    id: "observed",
    at: 0,
    nodes: Object.fromEntries(
      modules.map((m) => [
        m.id,
        {
          arrivals: null,
          completions: null,
          capacity: null,
          queued: m.queued,
          status: m.queued === null ? "incomplete" : "exact"
        }
      ])
    ),
    flows: pipes.map((p) => ({
      edgeId: p.id,
      unit: "records",
      perSecond: null
    })),
    totals: {
      arrivals: null,
      completions: null,
      capacity: null,
      queued: null,
      roots: null,
      attempts: null,
      retries: null,
      successes: null,
      errors: null
    }
  }
  const edition = {
    id: "queue-reading",
    synthetic: true,
    sourceRevision: revision,
    analysisRevision: prepared.atlas.analysisRevision,
    kind: "observed",
    label: "Queue readings",
    unit: "records",
    timing: "aggregate-intervals",
    individualTimings: "unavailable",
    entries: [entry],
    assumptions: [],
    evidenceRefs: ["physics-review"]
  }
  return {
    circuit,
    edition,
    reading: api.readCircuitEdition(edition, "observed-snapshot", 0)
  }
}

function config(chart, s, atlas) {
  switch (chart) {
    case "UnitPileChart":
      return {
        data: s.data,
        categoryAccessor: "category",
        valueAccessor: "value",
        unitValue: s.unitValue,
        ballRadius: 9
      }
    case "GaltonBoardChart":
      return {
        data: s.data,
        valueAccessor: "value",
        valueExtent: s.extent,
        bins: s.bins,
        ballRadius: 9
      }
    case "CollisionSwarmChart":
      return {
        data: s.data,
        xAccessor: "x",
        groupAccessor: "group",
        xExtent: s.extent,
        pointRadius: 9
      }
    case "EventDropChart":
      return {
        data: s.data,
        timeAccessor: "time",
        arrivalAccessor: "time",
        watermarkAtArrivalAccessor: "watermarkAtArrival",
        windows: { size: s.width },
        watermark: { delay: 0 },
        timeUnit: "s",
        ballRadius: 9
      }
    case "ProcessFlowChart":
      return {
        data: s.data,
        stages: s.stages.map((id) => ({ id })),
        idAccessor: "id",
        stageAccessor: "stage",
        workAccessor: "work"
      }
    case "PacketFlowChart":
      return {
        nodes: s.nodes,
        links: s.links,
        nodeIdAccessor: "id",
        nodeXAccessor: "x",
        nodeYAccessor: "y",
        sourceAccessor: "source",
        targetAccessor: "target",
        throughputAccessor: "value",
        coordinateMode: "pixels",
        particleRate: 1 / s.unitsPerPacket,
        particleRadius: 5,
        maxParticles: 64
      }
    case "ChainReactionChart":
      return {
        data: s.data.map((d) => ({
          ...d,
          status: d.done ? "done" : "waiting"
        })),
        taskIDAccessor: "id",
        labelAccessor: "id",
        laneAccessor: "lane",
        dependencyAccessor: "dependsOn",
        statusAccessor: "status",
        mode: "snapshot"
      }
    case "GauntletChart":
      return {
        data: s.data,
        idAccessor: "id",
        negativeAccessor: "negatives",
        negativeProperties: [
          ...new Set(s.data.flatMap((d) => d.negatives))
        ].map((id) => ({ id, load: 1 })),
        gates: [{ id: "review", label: "Review", time: 1 }],
        events: [
          {
            id: "clear",
            gateId: "review",
            time: 1,
            final: true,
            effects: [{ popNegative: s.remove }]
          }
        ],
        crashDetection: false
      }
    case "CrucibleChart":
      return {
        data: s.data,
        idAccessor: "id",
        labelAccessor: "id",
        amountAccessor: "amount",
        phases: [{ id: "mix", label: "Mix", duration: 1, motion: "mix" }],
        products: s.combines.map((d) => ({
          id: d.product,
          label: d.product,
          category: "product",
          outletId: "product"
        })),
        events: s.combines.map((d, i) => ({
          id: "combine-" + i,
          at: { phaseId: "mix", progress: (i + 1) / (s.combines.length + 1) },
          effects: [
            {
              type: "combine",
              sourceIds: d.sources,
              productId: d.product,
              loss: { amount: d.loss }
            }
          ]
        }))
      }
    case "PhysicsCustomChart":
      return {
        data: s.data,
        layout: ({ data }) => ({
          bodies: data.map((d) => ({
            id: d.id,
            x: d.start.x,
            y: d.start.y,
            vx: d.velocity.x,
            vy: d.velocity.y,
            fixed: d.fixed,
            shape: { type: "circle", radius: d.radius },
            datum: d
          })),
          config: { kernel: { gravity: s.gravity } }
        })
      }
    case "FlowCircuitChart":
      return circuitProps(atlas, s)
    default:
      throw Error("Unknown public chart " + chart)
  }
}

export function publishedReference(directory) {
  const root = resolve(directory)
  const version = JSON.parse(
    readFileSync(join(root, "node_modules/semiotic/package.json"), "utf8")
  ).version
  assert.equal(version, "3.15.0", "Run the comparison with the pinned release")
  const reference = createRequire(join(root, "package.json"))
  const { renderChartWithEvidence, renderToStaticSVG } =
    reference("semiotic/server")
  const physics = reference("semiotic/physics")
  const atlas = reference("semiotic/atlas/core")
  return (example) => {
    if (example.frame) {
      const f = example.frame
      const svg = renderToStaticSVG("physics", {
        size: [f.width, f.height],
        title: example.title,
        initialSpawns: f.bodies.map((b) => ({
          id: b.id,
          ...b.position,
          vx: b.velocity.x,
          vy: b.velocity.y,
          fixed: b.fixed,
          shape: { type: "circle", radius: b.radius }
        })),
        config: { kernel: { gravity: f.gravity } }
      })
      assert.ok(svg.includes("<svg") && svg.includes("-data-area"))
      return {
        label: "StreamPhysicsFrame · Semiotic " + version,
        svg,
        width: f.width,
        height: f.height,
        description:
          "Released static physics frame for the authored disk positions."
      }
    }
    const { chart, spec } = example.source.recipe
    const props = config(chart, spec, atlas)
    const width = 540,
      height = 320
    const mechanical = example.sampleParameters
    const releaseProps = mechanical
      ? {
          simulationMode: "mechanical",
          mechanicalCount: mechanical.count,
          pegRows: mechanical.pegRows,
          branchProbability: mechanical.branchProbability,
          bins: mechanical.bins,
          seed: mechanical.seed,
          ballRadius: 9
        }
      : { ...props, seed: 1 }
    // Capture the released project states through the public placement callback.
    // Returning no override preserves the reference chart's default geometry.
    const terminalProjects = []
    if (chart === "GauntletChart") {
      releaseProps.projectPlacement = (project, _index, layout) => {
        const terminal = physics.resolveGauntletTerminalState(project, {
          projects: [project],
          layout,
          events: props.events,
          negativeProperties: new Map(
            props.negativeProperties.map((property) => [property.id, property])
          ),
          positiveProperties: new Map()
        })
        terminalProjects.push({
          id: terminal.id,
          remaining: terminal.negativeIds,
          viability: terminal.viability
        })
      }
    }
    const { svg, evidence } = renderChartWithEvidence(chart, {
      ...releaseProps,
      width,
      height,
      size: [width, height],
      title: example.title
    })
    assert.equal(evidence.frameType, "physics", chart)
    assert.ok(
      !evidence.empty && evidence.markCount > 0,
      chart + " missing reference marks: " + JSON.stringify(evidence)
    )
    assert.ok(
      svg.includes("<svg") && !/\b(?:NaN|Infinity)\b/.test(svg),
      "invalid reference geometry: " + chart
    )
    return {
      label: chart + " · Semiotic " + version,
      svg,
      width,
      height,
      readings:
        chart === "GauntletChart"
          ? terminalProjects
          : releasedReadings(physics, chart, spec, props),
      description:
        chart === "GauntletChart"
          ? "Released static chart at the starting gate. The native reading shows the terminal gate result."
          : "Released static chart for the same source records.",
      markCount: evidence.markCount,
      sceneHash: evidence.sceneHash
    }
  }
}

// Compare public chart compiler outputs at their data boundary. The release
// and the integer model use different drawing sizes and numerical integrators.
function releasedReadings(api, chart, spec, props) {
  if (chart === "CrucibleChart") {
    const plan = api.compileCruciblePlan(props)
    const { state, diagnostics } = api.replayCruciblePlan(plan)
    assert.equal(diagnostics.length, 0, JSON.stringify(diagnostics))
    const totals = api.evaluateCrucibleConservation(state)
    assert.ok(totals.conserved)
    const ingredients = Object.values(state.components).filter(
      (component) =>
        !component.productIds.length && component.status !== "consumed"
    )
    const row = (item, product) => ({
      id: item.id,
      amount: item.amount,
      product,
      totalLoss: totals.loss
    })
    return [
      ...ingredients.map((item) => row(item, false)),
      ...Object.values(state.products).map((item) => row(item, true))
    ]
  }
  if (chart === "ChainReactionChart") {
    const machine = api.compileDependencyMachine(props)
    assert.ok(machine.valid, JSON.stringify(machine.diagnostics))
    return machine.nodes.map((node) => ({
      id: node.id,
      lane: node.lane,
      depth: node.level,
      prerequisites: node.dependencyIDs,
      state:
        node.status === "done"
          ? "done"
          : node.dependencyIDs.every(
                (id) => machine.byID.get(id).status === "done"
              )
            ? "ready"
            : "waiting"
    }))
  }
  if (chart === "FlowCircuitChart") {
    return Object.entries(props.reading.entry.nodes).map(([id, reading]) => ({
      id,
      queued: reading.queued
    }))
  }
  const builders = {
    UnitPileChart: api.buildPhysicsPile,
    CollisionSwarmChart: api.buildCollisionSwarmPhysics,
    GaltonBoardChart: api.buildGaltonBoardPhysics,
    EventDropChart: api.buildEventDropPhysics,
    PacketFlowChart: api.buildPhysicalFlowPhysics,
    ProcessFlowChart: api.buildProcessFlowPhysics
  }
  const build = builders[chart]
  if (!build) return undefined
  const { initialSpawns } = build({
    ...props,
    size: [540, 320],
    seed: 1,
    ballRadius: props.ballRadius ?? 9,
    flowSpeed: 90
  })
  return initialSpawns.map((spawn) => {
    const d = spawn.datum
    switch (chart) {
      case "UnitPileChart":
        return {
          id: spawn.id,
          sourceId: d.id,
          category: d.category,
          amount: d.representedValue
        }
      case "GaltonBoardChart":
        return { id: d.id, bin: d.bin, value: d.value }
      case "EventDropChart":
        return {
          id: d.id,
          time: d.eventTime,
          window: Number(d.windowId.split("-")[0]) / spec.width,
          late: d.late
        }
      case "CollisionSwarmChart":
        return { id: d.id, x: d.xValue, group: d.group }
      case "ProcessFlowChart":
        return { id: d.id, stage: d.stage, work: d.work }
      case "PacketFlowChart":
        return {
          id: spawn.id,
          route: d.flowRouteId,
          source: d.source,
          target: d.target,
          throughput: d.throughput,
          packets: d.packetCount
        }
    }
  })
}
