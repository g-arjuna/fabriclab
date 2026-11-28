import assert from "node:assert/strict"
import test from "node:test"

import { normalizeRail, normalizeRails, railIsDegraded, switchInterfaceEvidence } from "../lib/lab0State.ts"
import { lab0 } from "../data/labs/lab0-failed-rail.ts"
import { lab9 } from "../data/labs/lab9-errdisable-recovery.ts"
import type { RailState } from "../types/index.ts"

function rail(overrides: Partial<RailState>): RailState {
  return {
    id: 3,
    nicName: "mlx5_3",
    netdevName: "eth3",
    leafId: "leaf-rail3",
    leafInterface: "swp5",
    adminState: "up",
    nicState: "up",
    carrierState: "up",
    rdmaPortState: "active",
    rdmaPhysicalState: "link-up",
    switchPort: "up",
    switchAdminState: "up",
    switchCarrierState: "up",
    protodownReason: null,
    speedGbps: 400,
    guid: "0x506b4b0300a1b203",
    portGuid: "0x506b4b0300a1c240",
    ...overrides,
  }
}

test("healthy attachment produces healthy explicit switch diagnostics", () => {
  const normalized = normalizeRail(rail({}))
  assert.equal(railIsDegraded(normalized), false)
  const evidence = switchInterfaceEvidence(normalized)
  assert.deepEqual({ admin: evidence.admin, oper: evidence.oper, protodown: evidence.protodown, reason: evidence.protodownReason }, {
    admin: "up", oper: "up", protodown: "disabled", reason: "",
  })
  assert.equal(evidence.operationalSpeed, "400G")
})

test("Lab 0 carrier-loss linkflap fixture produces coherent host and switch evidence", () => {
  const rails = normalizeRails(lab0.initialTopology.rails)
  const failed = rails.find((item) => item.id === 3)
  assert.ok(failed)
  assert.equal(railIsDegraded(failed), true)
  assert.equal(failed.carrierState, "down")
  assert.equal(failed.rdmaPhysicalState ?? "link-down", "link-down")
  const evidence = switchInterfaceEvidence(failed)
  assert.equal(evidence.admin, "up")
  assert.equal(evidence.oper, "down")
  assert.equal(evidence.protodown, "enabled")
  assert.equal(evidence.protodownReason, "linkflap")
  assert.equal(evidence.switchSideFault, true)
  assert.equal(evidence.operationalSpeed, "unknown (no carrier)")
  assert.equal(new Set(rails.map((item) => item.portGuid)).size, rails.length)
})

test("host-only degradation does not fabricate switch protodown or linkflap", () => {
  const normalized = normalizeRail(rail({ nicState: "down", carrierState: "down", rdmaPortState: "down", rdmaPhysicalState: "link-down" }))
  assert.equal(railIsDegraded(normalized), true)
  const evidence = switchInterfaceEvidence(normalized)
  assert.equal(evidence.oper, "up")
  assert.equal(evidence.protodown, "disabled")
  assert.equal(evidence.protodownReason, "")
  assert.equal(evidence.switchSideFault, false)
})

test("switch operational failure without a documented reason does not invent linkflap", () => {
  const normalized = normalizeRail(rail({ switchPort: "error-disabled", switchCarrierState: "down", protodownReason: null }))
  const evidence = switchInterfaceEvidence(normalized)
  assert.equal(evidence.oper, "down")
  assert.equal(evidence.protodown, "enabled")
  assert.equal(evidence.protodownReason, "")
  assert.equal(evidence.switchSideFault, false)
})

test("administrative-down switch state is not displayed as administrative-up", () => {
  const normalized = normalizeRail(rail({ switchPort: "admin-down", switchAdminState: "down", switchCarrierState: "down" }))
  const evidence = switchInterfaceEvidence(normalized)
  assert.equal(evidence.admin, "down")
  assert.equal(evidence.oper, "down")
  assert.equal(evidence.protodown, "disabled")
})

test("Lab 9 retains its separate active-host protodown-switch teaching scenario", () => {
  const rail2 = normalizeRails(lab9.initialTopology.rails).find((item) => item.id === 2)
  assert.ok(rail2)
  assert.equal(rail2.carrierState, "up")
  assert.equal(rail2.rdmaPortState, "active")
  const evidence = switchInterfaceEvidence(rail2)
  assert.equal(evidence.protodown, "enabled")
  assert.equal(evidence.protodownReason, "linkflap")
})
