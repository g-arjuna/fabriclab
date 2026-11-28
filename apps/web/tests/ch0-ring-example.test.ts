import assert from "node:assert/strict"
import test from "node:test"

import { computeRingAllReduceSteps, reducedChunkValues, ringInputVectors } from "../lib/ch0RingExample.ts"

test("four-rank ring example uses one deterministic clockwise schedule", () => {
  const steps = computeRingAllReduceSteps()
  assert.deepEqual(steps.map((step) => step.id), ["partition", "rs-1", "rs-2", "rs-3", "ag-1", "ag-2", "ag-3", "final"])
  for (const step of steps.slice(1, -1)) {
    assert.equal(step.events.length, 4)
    for (const event of step.events) assert.equal(event.to, (event.from + 1) % 4)
  }
})

test("reduce-scatter rounds preserve chunk identity and produce independent sums", () => {
  const steps = computeRingAllReduceSteps()
  assert.deepEqual(reducedChunkValues(), [28, 32, 36, 40])
  const afterRs = steps[3]
  assert.deepEqual(afterRs.held.map((held) => Object.keys(held).map(Number).sort()), [[1], [2], [3], [0]])
  assert.equal(afterRs.held[3][0], 28)
  assert.equal(afterRs.held[0][1], 32)
  assert.equal(afterRs.held[1][2], 36)
  assert.equal(afterRs.held[2][3], 40)
  for (const step of steps.slice(1, 4)) {
    for (const event of step.events) assert.equal(event.operation, "reduce")
  }
})

test("all-gather copies reduced chunks without summing again and reaches final vectors", () => {
  const steps = computeRingAllReduceSteps()
  for (const step of steps.slice(4, 7)) {
    for (const event of step.events) assert.equal(event.operation, "copy")
  }
  const final = steps.at(-1)
  assert.ok(final)
  for (const held of final.held) {
    assert.deepEqual([held[0], held[1], held[2], held[3]], [28, 32, 36, 40])
  }
})

test("input vectors remain the documented teaching values", () => {
  assert.deepEqual(ringInputVectors, [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16]])
})
