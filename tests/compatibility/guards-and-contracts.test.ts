import { expect, test } from "bun:test"
import { InMemoryCache } from "../../lib/cache/InMemoryCache"
import { assertRoutingProblem } from "../../lib/network/boardContract"
import { toHighDensity } from "../../lib/network/nodeConversion"
import { PIPELINE9_NETWORKED_SOLVE_POLICY, type Pipeline9NetworkedHighDensityNodeInput } from "../../lib/network/types"
import { PrepareBoardSolver } from "../../lib/preparation/PrepareBoardSolver"
import type { RoutingProblem } from "../../lib/routing/types"
import type { SimpleRouteJson, SimplifiedPcbTrace } from "../../lib/types"
import { convertSrjToGraphicsObject } from "../../lib/utils/convertSrjToGraphicsObject"

test("InMemoryCache tracks prototype-key prefixes as numbers without prototype pollution", () => {
  const cache = new InMemoryCache()
  expect(cache.getCachedSolutionSync("toString:node1")).toBeUndefined()
  expect(cache.cacheMissesByPrefix["toString"]).toBe(1)

  cache.setCachedSolutionSync("toString:node1", { ok: true })
  expect(cache.getCachedSolutionSync("toString:node1")).toEqual({ ok: true })
  expect(cache.cacheHitsByPrefix["toString"]).toBe(1)

  cache.clearCache()
  expect(cache.getCachedSolutionSync("constructor:node2")).toBeUndefined()
  expect(cache.cacheMissesByPrefix["constructor"]).toBe(1)
})

test("PrepareBoardSolver joins same-port terminals inside a shared pad regardless of terminal ordering", () => {
  const srj: SimpleRouteJson = {
    bounds: { minX: -5, maxX: 5, minY: -5, maxY: 5 },
    layerCount: 2,
    minTraceWidth: 0.1,
    obstacles: [
      {
        type: "rect",
        center: { x: 0, y: 0 },
        width: 4,
        height: 4,
        layers: ["top", "bottom"],
        connectedTo: ["net1", "portA", "portB"],
      },
    ],
    connections: [
      {
        name: "net1",
        pointsToConnect: [
          { x: -1, y: 0, layer: "top", pcb_port_id: "portA" },
          { x: 0, y: 0, layer: "top", pcb_port_id: "portB" },
          { x: 1, y: 0, layer: "bottom", pcb_port_id: "portB" },
        ],
      },
    ],
  }

  const solver = new PrepareBoardSolver(srj, { effort: 1, viaDiameter: 0.3, viaHoleDiameter: 0.15 })
  solver.solve()
  expect(solver.solved).toBe(true)
  // portB's two terminals share the same pcb_port_id inside the connected pad,
  // so only 1 task (portA -> portB) should be emitted, not 2.
  expect(solver.tasks).toHaveLength(1)
})

test("toHighDensity rejects unknown trace layers and skips degenerate same-layer vias", () => {
  const input: Pipeline9NetworkedHighDensityNodeInput = {
    solvePolicy: PIPELINE9_NETWORKED_SOLVE_POLICY,
    layerCount: 2,
    traceWidth: 0.1,
    viaDiameter: 0.3,
    obstacleMargin: 0.1,
    effort: 1,
    connectivityNetMap: {},
    colorMap: {},
    nodePf: 0,
    obstacles: [],
    regionalObstacles: [],
    enableRegionalFallback: false,
    nodeWithPortPoints: {
      capacityMeshNodeId: "n1",
      center: { x: 0, y: 0 },
      width: 4,
      height: 4,
      portPoints: [],
    },
  }

  const unknownLayerTrace: SimplifiedPcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "t_bad",
    connection_name: "net1",
    route: [
      { route_type: "wire", x: 0, y: 0, layer: "inner1", width: 0.1 },
      { route_type: "wire", x: 1, y: 0, layer: "inner1", width: 0.1 },
    ],
  }
  expect(() => toHighDensity([unknownLayerTrace], input)).toThrow("Unknown trace layer")

  const sameLayerViaTrace: SimplifiedPcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "t_same_via",
    connection_name: "net1",
    route: [
      { route_type: "wire", x: 0, y: 0, layer: "top", width: 0.1 },
      { route_type: "via", x: 0, y: 0, from_layer: "top", to_layer: "top", via_diameter: 0.3, via_hole_diameter: 0.15 },
      { route_type: "wire", x: 1, y: 0, layer: "top", width: 0.1 },
    ],
  }
  const [converted] = toHighDensity([sameLayerViaTrace], input)
  expect(converted!.vias).toHaveLength(0)
  expect(converted!.route).toEqual([
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
  ])
})

test("assertRoutingProblem rejects invalid fixed via dimensions and invalid through_obstacle widths", () => {
  const baseProblem = (): RoutingProblem => ({
    srj: {
      layerCount: 2,
      minTraceWidth: 0.1,
      bounds: { minX: -5, maxX: 5, minY: -5, maxY: 5 },
      obstacles: [],
      connections: [],
    },
    tasks: [],
    fixedTraces: [],
    viaDiameter: 0.3,
    viaHoleDiameter: 0.15,
    obstacleMargin: 0.1,
    effort: 1,
  })

  const badVia = baseProblem()
  badVia.fixedTraces = [
    {
      type: "pcb_trace",
      pcb_trace_id: "fixed_via",
      connection_name: "net1",
      route: [
        { route_type: "via", x: 0, y: 0, from_layer: "top", to_layer: "bottom", via_diameter: -0.5, via_hole_diameter: 0.15 },
      ],
    },
  ]
  expect(() => assertRoutingProblem(badVia)).toThrow("Invalid board contract")

  const badThrough = baseProblem()
  badThrough.fixedTraces = [
    {
      type: "pcb_trace",
      pcb_trace_id: "fixed_through",
      connection_name: "net1",
      route: [
        {
          route_type: "through_obstacle",
          start: { x: 0, y: 0 },
          end: { x: 1, y: 0 },
          from_layer: "top",
          to_layer: "top",
          width: 0,
        },
      ],
    },
  ]
  expect(() => assertRoutingProblem(badThrough)).toThrow("Invalid board contract")
})

test("convertSrjToGraphicsObject guards prototype colorMap keys and unknown trace layers", () => {
  const srj: SimpleRouteJson = {
    bounds: { minX: 0, maxX: 10, minY: 0, maxY: 10 },
    layerCount: 2,
    minTraceWidth: 0.1,
    obstacles: [],
    connections: [
      {
        name: "toString",
        pointsToConnect: [{ x: 1, y: 1, layer: "top" }],
      },
    ],
    traces: [
      {
        type: "pcb_trace",
        pcb_trace_id: "t1",
        connection_name: "toString",
        route: [
          { route_type: "wire", x: 1, y: 1, layer: "inner1", width: 0.1 },
          { route_type: "wire", x: 2, y: 1, layer: "inner1", width: 0.1 },
        ],
      },
    ],
  }

  const byLayer = convertSrjToGraphicsObject(srj, { traceColorMode: "layer", colorMap: {} })
  expect(byLayer.points[0].color).toBe("#555")
  expect(typeof byLayer.lines[0].strokeColor).toBe("string")

  const byNet = convertSrjToGraphicsObject(srj, { traceColorMode: "net", colorMap: {} })
  expect(byNet.lines[0].strokeColor).toBe("#2d827a")
})
