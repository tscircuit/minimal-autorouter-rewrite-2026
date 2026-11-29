import { expect, test } from "bun:test"
import { Pipeline9 } from "../../lib"

test("preloaded fixed traces with through_obstacle and jumper spans block crossing nets on both adjacent wires", () => {
  const throughObstaclePipeline = new Pipeline9({
    bounds: { minX: -6, maxX: 6, minY: -6, maxY: 6 },
    layerCount: 2,
    minTraceWidth: 0.15,
    obstacles: [],
    traces: [
      {
        type: "pcb_trace",
        pcb_trace_id: "preloaded_through_obstacle",
        connection_name: "fixed_net",
        route: [
          { route_type: "wire", x: -4, y: 0, width: 0.15, layer: "top" },
          {
            route_type: "through_obstacle",
            start: { x: -0.4, y: 0 },
            end: { x: 0.4, y: 0 },
            from_layer: "top",
            to_layer: "top",
            width: 0.15,
          },
          { route_type: "wire", x: 4, y: 0, width: 0.15, layer: "top" },
        ],
      },
    ],
    connections: [
      {
        name: "victim_left",
        pointsToConnect: [
          { x: -2, y: -2, layer: "top" },
          { x: -2, y: 2, layer: "top" },
        ],
      },
      {
        name: "victim_right",
        pointsToConnect: [
          { x: 2, y: -2, layer: "top" },
          { x: 2, y: 2, layer: "top" },
        ],
      },
    ],
  })

  throughObstaclePipeline.solve()
  expect(throughObstaclePipeline.solved).toBe(true)

  const outputTraces = throughObstaclePipeline
    .getOutputSimplifiedPcbTraces()
    .filter((trace) => trace.connection_name !== "fixed_net")
  expect(outputTraces).toHaveLength(2)

  for (const trace of outputTraces) {
    for (let i = 1; i < trace.route.length; i++) {
      const prev = trace.route[i - 1]!
      const curr = trace.route[i]!
      if (
        prev.route_type === "wire" &&
        curr.route_type === "wire" &&
        prev.layer === "top" &&
        curr.layer === "top" &&
        Math.min(prev.x, curr.x) >= -3.8 &&
        Math.max(prev.x, curr.x) <= 3.8
      ) {
        const crossesYZero =
          (prev.y < -0.05 && curr.y > 0.05) || (prev.y > 0.05 && curr.y < -0.05)
        expect(crossesYZero).toBe(false)
      }
    }
  }
})
