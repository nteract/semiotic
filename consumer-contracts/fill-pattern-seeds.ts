/**
 * Minimal server-renderable props for every chart that accepts `styleRules`:
 * small synthetic data, JSON-safe, with marks large enough to hold a 6 px cell
 * lattice. The fill-pattern server contracts render each one with and without
 * a pattern. These are test inputs, not examples of complete, accessible charts.
 */
export const fillPatternSeeds: Record<string, Record<string, unknown>> = {
  AreaChart: {
    data: [
      {
        x: 0,
        y: 10
      },
      {
        x: 1,
        y: 30
      },
      {
        x: 2,
        y: 20
      },
      {
        x: 3,
        y: 35
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    showLegend: false,
    width: 400,
    height: 300
  },
  BarChart: {
    data: [
      {
        category: "A",
        value: 4
      },
      {
        category: "B",
        value: 7
      },
      {
        category: "C",
        value: 5
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  BoxPlot: {
    data: [
      {
        category: "A",
        value: 1
      },
      {
        category: "A",
        value: 3
      },
      {
        category: "A",
        value: 4
      },
      {
        category: "A",
        value: 8
      },
      {
        category: "B",
        value: 3
      },
      {
        category: "B",
        value: 5
      },
      {
        category: "B",
        value: 6
      },
      {
        category: "B",
        value: 10
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  BubbleChart: {
    data: [
      {
        x: 1,
        y: 2,
        size: 5
      },
      {
        x: 2,
        y: 5,
        size: 10
      },
      {
        x: 3,
        y: 3,
        size: 8
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    sizeBy: "size",
    sizeRange: [14, 24],
    showLegend: false,
    width: 400,
    height: 300
  },
  BumpChart: {
    data: [
      {
        x: 1,
        y: 10,
        series: "A"
      },
      {
        x: 2,
        y: 30,
        series: "A"
      },
      {
        x: 3,
        y: 20,
        series: "A"
      },
      {
        x: 1,
        y: 20,
        series: "B"
      },
      {
        x: 2,
        y: 10,
        series: "B"
      },
      {
        x: 3,
        y: 30,
        series: "B"
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    lineBy: "series",
    ribbon: true,
    ribbonSizeRange: [16, 28],
    showLegend: false,
    width: 400,
    height: 300
  },
  CandlestickChart: {
    data: [
      {
        x: 1,
        open: 10,
        high: 20,
        low: 8,
        close: 16
      },
      {
        x: 2,
        open: 16,
        high: 24,
        low: 12,
        close: 14
      },
      {
        x: 3,
        open: 14,
        high: 30,
        low: 13,
        close: 28
      }
    ],
    xAccessor: "x",
    openAccessor: "open",
    highAccessor: "high",
    lowAccessor: "low",
    closeAccessor: "close",
    showLegend: false,
    width: 400,
    height: 300
  },
  ChordDiagram: {
    nodes: [
      {
        id: "a"
      },
      {
        id: "b"
      },
      {
        id: "c"
      }
    ],
    edges: [
      {
        source: "a",
        target: "b",
        value: 3
      },
      {
        source: "b",
        target: "c",
        value: 2
      },
      {
        source: "c",
        target: "a",
        value: 4
      }
    ],
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  ChoroplethMap: {
    areas: [
      {
        type: "Feature",
        properties: {
          id: "A",
          v: 2
        },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 10],
              [0, 0]
            ]
          ]
        }
      },
      {
        type: "Feature",
        properties: {
          id: "B",
          v: 9
        },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [10, 0],
              [20, 0],
              [20, 10],
              [10, 10],
              [10, 0]
            ]
          ]
        }
      }
    ],
    valueAccessor: "v",
    showLegend: false,
    width: 400,
    height: 300
  },
  CirclePack: {
    data: {
      name: "root",
      children: [
        {
          name: "Alpha",
          value: 20
        },
        {
          name: "Beta",
          value: 12
        },
        {
          name: "Gamma",
          value: 8
        }
      ]
    },
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  CollisionSwarmChart: {
    data: [
      {
        id: "a",
        x: 4,
        group: "A"
      },
      {
        id: "b",
        x: 12,
        group: "A"
      },
      {
        id: "c",
        x: 20,
        group: "B"
      }
    ],
    xAccessor: "x",
    groupAccessor: "group",
    pointRadius: 14,
    width: 400,
    height: 300
  },
  ConnectedScatterplot: {
    data: [
      {
        x: 1,
        y: 2
      },
      {
        x: 2,
        y: 5
      },
      {
        x: 3,
        y: 3
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    pointRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  DifferenceChart: {
    data: [
      {
        x: 0,
        a: 30,
        b: 10
      },
      {
        x: 1,
        a: 20,
        b: 25
      },
      {
        x: 2,
        a: 40,
        b: 15
      }
    ],
    xAccessor: "x",
    seriesAAccessor: "a",
    seriesBAccessor: "b",
    showLegend: false,
    width: 400,
    height: 300
  },
  DistanceCartogram: {
    points: [
      {
        id: "London",
        lon: 0,
        lat: 51,
        cost: 0
      },
      {
        id: "Paris",
        lon: 2,
        lat: 49,
        cost: 2
      },
      {
        id: "Madrid",
        lon: -4,
        lat: 40,
        cost: 4
      }
    ],
    center: "London",
    costAccessor: "cost",
    pointRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  DonutChart: {
    data: [
      {
        category: "A",
        value: 4
      },
      {
        category: "B",
        value: 7
      },
      {
        category: "C",
        value: 5
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  DotPlot: {
    data: [
      {
        category: "A",
        value: 4
      },
      {
        category: "B",
        value: 7
      },
      {
        category: "C",
        value: 5
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    dotRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  EventDropChart: {
    data: [
      {
        id: "a",
        time: 2,
        arrivalTime: 3
      },
      {
        id: "b",
        time: 12,
        arrivalTime: 13
      },
      {
        id: "c",
        time: 14,
        arrivalTime: 16
      }
    ],
    timeAccessor: "time",
    arrivalAccessor: "arrivalTime",
    windows: {
      size: 10
    },
    ballRadius: 14,
    width: 400,
    height: 300
  },
  FlowMap: {
    nodes: [
      {
        id: "A",
        lon: 0,
        lat: 0
      },
      {
        id: "B",
        lon: 20,
        lat: 10
      }
    ],
    flows: [
      {
        source: "A",
        target: "B",
        value: 12
      },
      {
        source: "B",
        target: "A",
        value: 4
      }
    ],
    valueAccessor: "value",
    pointRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  ForceDirectedGraph: {
    nodes: [
      {
        id: "a"
      },
      {
        id: "b"
      },
      {
        id: "c"
      }
    ],
    edges: [
      {
        source: "a",
        target: "b",
        value: 3
      },
      {
        source: "b",
        target: "c",
        value: 2
      }
    ],
    nodeSize: 16,
    iterations: 30,
    showLegend: false,
    width: 400,
    height: 300
  },
  FunnelChart: {
    data: [
      {
        step: "Visit",
        value: 100
      },
      {
        step: "Trial",
        value: 60
      },
      {
        step: "Paid",
        value: 25
      }
    ],
    stepAccessor: "step",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  GaltonBoardChart: {
    data: [
      {
        id: "a",
        value: 1
      },
      {
        id: "b",
        value: 2
      },
      {
        id: "c",
        value: 3
      }
    ],
    valueAccessor: "value",
    bins: 3,
    ballRadius: 14,
    width: 400,
    height: 300
  },
  GaugeChart: {
    value: 72,
    min: 0,
    max: 100,
    showLegend: false,
    width: 400,
    height: 300
  },
  GroupedBarChart: {
    data: [
      {
        category: "A",
        value: 4,
        group: "First"
      },
      {
        category: "A",
        value: 2,
        group: "Second"
      },
      {
        category: "B",
        value: 7,
        group: "First"
      },
      {
        category: "B",
        value: 3,
        group: "Second"
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    groupBy: "group",
    showLegend: false,
    width: 400,
    height: 300
  },
  Heatmap: {
    data: [
      {
        x: 1,
        y: 1,
        value: 10
      },
      {
        x: 1,
        y: 2,
        value: 20
      },
      {
        x: 2,
        y: 1,
        value: 30
      },
      {
        x: 2,
        y: 2,
        value: 40
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  Histogram: {
    data: [
      {
        category: "A",
        value: 1
      },
      {
        category: "A",
        value: 3
      },
      {
        category: "A",
        value: 4
      },
      {
        category: "A",
        value: 8
      },
      {
        category: "B",
        value: 3
      },
      {
        category: "B",
        value: 5
      },
      {
        category: "B",
        value: 6
      },
      {
        category: "B",
        value: 10
      }
    ],
    valueAccessor: "value",
    bins: 4,
    showLegend: false,
    width: 400,
    height: 300
  },
  LikertChart: {
    data: [
      {
        question: "Quality",
        score: 1
      },
      {
        question: "Quality",
        score: 3
      },
      {
        question: "Quality",
        score: 5
      },
      {
        question: "Speed",
        score: 2
      },
      {
        question: "Speed",
        score: 4
      },
      {
        question: "Speed",
        score: 5
      }
    ],
    categoryAccessor: "question",
    valueAccessor: "score",
    showLegend: false,
    width: 400,
    height: 300
  },
  LineChart: {
    data: [
      {
        x: 0,
        y: 10
      },
      {
        x: 1,
        y: 30
      },
      {
        x: 2,
        y: 20
      },
      {
        x: 3,
        y: 35
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    fillArea: true,
    showLegend: false,
    width: 400,
    height: 300
  },
  MinimapChart: {
    data: [
      {
        x: 0,
        y: 10
      },
      {
        x: 1,
        y: 30
      },
      {
        x: 2,
        y: 20
      },
      {
        x: 3,
        y: 35
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    fillArea: true,
    showLegend: false,
    width: 400,
    height: 300
  },
  MultiAxisLineChart: {
    data: [
      {
        x: 0,
        temp: 20,
        humidity: 40
      },
      {
        x: 1,
        temp: 25,
        humidity: 55
      },
      {
        x: 2,
        temp: 22,
        humidity: 48
      }
    ],
    xAccessor: "x",
    series: [
      {
        yAccessor: "temp",
        label: "Temp"
      },
      {
        yAccessor: "humidity",
        label: "Humidity"
      }
    ],
    showLegend: false,
    width: 400,
    height: 300
  },
  OrbitDiagram: {
    data: {
      name: "root",
      children: [
        {
          name: "Alpha",
          value: 20
        },
        {
          name: "Beta",
          value: 12
        },
        {
          name: "Gamma",
          value: 8
        }
      ]
    },
    nodeRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  PacketFlowChart: {
    nodes: [
      {
        id: "A",
        x: 0.1,
        y: 0.5
      },
      {
        id: "B",
        x: 0.9,
        y: 0.5
      }
    ],
    links: [
      {
        id: "flow",
        source: "A",
        target: "B",
        value: 5
      }
    ],
    particleRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  PieChart: {
    data: [
      {
        category: "A",
        value: 4
      },
      {
        category: "B",
        value: 7
      },
      {
        category: "C",
        value: 5
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  ProcessFlowChart: {
    data: [
      {
        id: "a",
        stage: "coding"
      },
      {
        id: "b",
        stage: "coding"
      },
      {
        id: "c",
        stage: "done"
      }
    ],
    stages: [
      {
        id: "coding",
        label: "Coding",
        force: 8
      },
      {
        id: "done",
        label: "Done",
        absorb: true
      }
    ],
    stageAccessor: "stage",
    ballRadius: 14,
    width: 400,
    height: 300
  },
  ProcessSankey: {
    nodes: [
      {
        id: "A"
      },
      {
        id: "B"
      },
      {
        id: "C"
      }
    ],
    domain: [0, 10],
    edges: [
      {
        source: "A",
        target: "B",
        value: 3,
        startTime: 1,
        endTime: 4
      },
      {
        source: "B",
        target: "C",
        value: 2,
        startTime: 5,
        endTime: 9
      }
    ],
    showLegend: false,
    width: 400,
    height: 300
  },
  ProportionalSymbolMap: {
    points: [
      {
        lon: 0,
        lat: 0,
        n: 5
      },
      {
        lon: 10,
        lat: 10,
        n: 9
      },
      {
        lon: 20,
        lat: 0,
        n: 7
      }
    ],
    sizeBy: "n",
    sizeRange: [14, 24],
    showLegend: false,
    width: 400,
    height: 300
  },
  QuadrantChart: {
    data: [
      {
        x: 1,
        y: 1
      },
      {
        x: 3,
        y: 4
      },
      {
        x: 5,
        y: 2
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    xCenter: 3,
    yCenter: 2.5,
    pointRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  RadarChart: {
    data: [
      {
        attribute: "Speed",
        value: 4
      },
      {
        attribute: "Power",
        value: 7
      },
      {
        attribute: "Range",
        value: 5
      }
    ],
    categoryAccessor: "attribute",
    valueAccessor: "value",
    pointRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  RealtimeHeatmap: {
    data: [
      {
        time: 0,
        value: 2
      },
      {
        time: 10,
        value: 5
      },
      {
        time: 20,
        value: 3
      },
      {
        time: 30,
        value: 6
      }
    ],
    timeAccessor: "time",
    valueAccessor: "value",
    heatmapXBins: 3,
    heatmapYBins: 3,
    showLegend: false,
    width: 400,
    height: 300
  },
  RealtimeHistogram: {
    data: [
      {
        time: 0,
        value: 2
      },
      {
        time: 10,
        value: 5
      },
      {
        time: 20,
        value: 3
      },
      {
        time: 30,
        value: 6
      }
    ],
    timeAccessor: "time",
    valueAccessor: "value",
    binSize: 10,
    showLegend: false,
    width: 400,
    height: 300
  },
  RealtimeLineChart: {
    data: [
      {
        time: 0,
        value: 2
      },
      {
        time: 10,
        value: 5
      },
      {
        time: 20,
        value: 3
      },
      {
        time: 30,
        value: 6
      }
    ],
    timeAccessor: "time",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  RealtimeSwarmChart: {
    data: [
      {
        time: 0,
        value: 2
      },
      {
        time: 10,
        value: 5
      },
      {
        time: 20,
        value: 3
      },
      {
        time: 30,
        value: 6
      }
    ],
    timeAccessor: "time",
    valueAccessor: "value",
    radius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  RealtimeWaterfallChart: {
    data: [
      {
        time: 0,
        value: 5
      },
      {
        time: 10,
        value: -2
      },
      {
        time: 20,
        value: 4
      }
    ],
    timeAccessor: "time",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  RidgelinePlot: {
    data: [
      {
        category: "A",
        value: 1
      },
      {
        category: "A",
        value: 3
      },
      {
        category: "A",
        value: 4
      },
      {
        category: "A",
        value: 8
      },
      {
        category: "B",
        value: 3
      },
      {
        category: "B",
        value: 5
      },
      {
        category: "B",
        value: 6
      },
      {
        category: "B",
        value: 10
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    bins: 6,
    showLegend: false,
    width: 400,
    height: 300
  },
  SankeyDiagram: {
    nodes: [
      {
        id: "a"
      },
      {
        id: "b"
      },
      {
        id: "c"
      }
    ],
    edges: [
      {
        source: "a",
        target: "b",
        value: 3
      },
      {
        source: "b",
        target: "c",
        value: 2
      }
    ],
    valueAccessor: "value",
    nodeWidth: 24,
    showLegend: false,
    width: 400,
    height: 300
  },
  Scatterplot: {
    data: [
      {
        x: 1,
        y: 2
      },
      {
        x: 2,
        y: 5
      },
      {
        x: 3,
        y: 3
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    pointRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  ScatterplotMatrix: {
    data: [
      {
        a: 1,
        b: 2
      },
      {
        a: 4,
        b: 9
      },
      {
        a: 8,
        b: 5
      }
    ],
    fields: ["a", "b"],
    pointRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  StackedAreaChart: {
    data: [
      {
        x: 0,
        y: 10,
        region: "east"
      },
      {
        x: 1,
        y: 14,
        region: "east"
      },
      {
        x: 2,
        y: 12,
        region: "east"
      },
      {
        x: 0,
        y: 8,
        region: "west"
      },
      {
        x: 1,
        y: 6,
        region: "west"
      },
      {
        x: 2,
        y: 9,
        region: "west"
      }
    ],
    xAccessor: "x",
    yAccessor: "y",
    areaBy: "region",
    showLegend: false,
    width: 400,
    height: 300
  },
  StackedBarChart: {
    data: [
      {
        category: "A",
        value: 4,
        group: "First"
      },
      {
        category: "A",
        value: 2,
        group: "Second"
      },
      {
        category: "B",
        value: 7,
        group: "First"
      },
      {
        category: "B",
        value: 3,
        group: "Second"
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    stackBy: "group",
    showLegend: false,
    width: 400,
    height: 300
  },
  SwarmPlot: {
    data: [
      {
        category: "A",
        value: 1
      },
      {
        category: "A",
        value: 6
      },
      {
        category: "B",
        value: 3
      },
      {
        category: "B",
        value: 9
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    pointRadius: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  SwimlaneChart: {
    data: [
      {
        category: "A",
        value: 4,
        group: "First"
      },
      {
        category: "A",
        value: 2,
        group: "Second"
      },
      {
        category: "B",
        value: 7,
        group: "First"
      },
      {
        category: "B",
        value: 3,
        group: "Second"
      }
    ],
    categoryAccessor: "category",
    subcategoryAccessor: "group",
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  TemporalHistogram: {
    data: [
      {
        time: 0,
        value: 2
      },
      {
        time: 10,
        value: 5
      },
      {
        time: 20,
        value: 3
      },
      {
        time: 30,
        value: 6
      }
    ],
    timeAccessor: "time",
    valueAccessor: "value",
    binSize: 10,
    showLegend: false,
    width: 400,
    height: 300
  },
  TreeDiagram: {
    data: {
      name: "root",
      children: [
        {
          name: "Alpha",
          value: 20
        },
        {
          name: "Beta",
          value: 12
        },
        {
          name: "Gamma",
          value: 8
        }
      ]
    },
    valueAccessor: "value",
    nodeSize: 14,
    showLegend: false,
    width: 400,
    height: 300
  },
  Treemap: {
    data: {
      name: "root",
      children: [
        {
          name: "Alpha",
          value: 20
        },
        {
          name: "Beta",
          value: 12
        },
        {
          name: "Gamma",
          value: 8
        }
      ]
    },
    valueAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  },
  UnitPileChart: {
    data: [
      {
        id: "a",
        category: "A",
        value: 2
      },
      {
        id: "b",
        category: "B",
        value: 3
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    ballRadius: 14,
    width: 400,
    height: 300
  },
  ViolinPlot: {
    data: [
      {
        category: "A",
        value: 1
      },
      {
        category: "A",
        value: 3
      },
      {
        category: "A",
        value: 4
      },
      {
        category: "A",
        value: 8
      },
      {
        category: "B",
        value: 3
      },
      {
        category: "B",
        value: 5
      },
      {
        category: "B",
        value: 6
      },
      {
        category: "B",
        value: 10
      }
    ],
    categoryAccessor: "category",
    valueAccessor: "value",
    bins: 6,
    showLegend: false,
    width: 400,
    height: 300
  },
  WaterfallChart: {
    data: [
      {
        step: "Start",
        value: 100
      },
      {
        step: "Costs",
        value: -25
      },
      {
        step: "Sales",
        value: 40
      }
    ],
    xAccessor: "step",
    yAccessor: "value",
    showLegend: false,
    width: 400,
    height: 300
  }
}
