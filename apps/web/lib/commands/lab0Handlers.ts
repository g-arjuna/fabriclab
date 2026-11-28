import { useLabStore } from "@/store/labStore";
import { findFailedLab0Rail, normalizeRails, railIsDegraded, rdmaPhysicalLabel, switchInterfaceEvidence, type NormalizedLab0Rail } from "@/lib/lab0State";
import type { CommandResult } from "@/types";

function getLab0LeafContext() {
  const store = useLabStore.getState();
  const activeDeviceId = store.activeDeviceId ?? "leaf-rail3";
  const railId = Number.parseInt(activeDeviceId.replace("leaf-rail", ""), 10);
  const rail = normalizeRails(store.topology.rails).find((item) => item.id === railId);
  const failedRail = findFailedLab0Rail(store.topology.rails);

  return {
    store,
    railId,
    swpName: rail?.leafInterface ?? "swp5",
    rail,
    failedRail,
  };
}

function inventorySwitchState(rail: NormalizedLab0Rail): string {
  const evidence = switchInterfaceEvidence(rail);
  if (evidence.protodown === "enabled") return `protodown/${evidence.protodownReason || "unspecified"}`;
  if (evidence.admin === "down" || rail.switchPort === "admin-down") return "admin-down";
  if (evidence.oper === "down") return evidence.carrier === "down" ? "down/no-carrier" : "down";
  return "up";
}

export function showUfmTopologyLab0(): CommandResult {
  const { topology, setCondition, markVerified } = useLabStore.getState();
  const rails = normalizeRails(topology.rails);
  const failedRail = rails.find(railIsDegraded);

  if (rails.length === 0) {
    return {
      output: "No fabric-inventory topology snapshot is available for this lab.",
      type: "info",
    };
  }

  if (failedRail) {
    setCondition("railIdentified", true);
    markVerified("railIdentified");
  }

  const rows = rails
    .map((rail) => {
      const hostState = `${rail.rdmaPortState}/${rdmaPhysicalLabel(rail, true)}`;
      const switchState = inventorySwitchState(rail);
      return `${String(rail.id).padEnd(5)} ${`${rail.leafId}.${rail.leafInterface}`.padEnd(20)} ${rail.nicName.padEnd(8)} ${rail.netdevName.padEnd(9)} ${hostState.padEnd(17)} ${switchState}`;
    })
    .join("\n");

  return {
    output: `[SIMULATED FABRIC INVENTORY — tutorial scaffold, not literal NetQ/UFM output]
Rail  Leaf attachment      DGX HCA   DGX netdev  Host state        Switch state
----  -------------------  --------  ----------  ----------------  ------------------
${rows}

Summary:
  Degraded attachment: ${failedRail ? `Rail ${failedRail.id}` : "none"}
  Mapping: ${failedRail ? `Rail ${failedRail.id} -> ${failedRail.leafId} ${failedRail.leafInterface} -> ${failedRail.nicName} / ${failedRail.netdevName}` : "no degraded rail detected"}

Interpretation: this inventory reports layer state collected from the simulated fabric. Host state is RDMA-port/physical-carrier state; switch state is operational forwarding/protection state. It identifies a degraded attachment but does not by itself prove application health or synthesize a root cause.`,
    conceptId: "rocev2",
    type: "success",
  };
}

export function nvShowInterfaceStatusLab0(): CommandResult {
  const { rail, swpName } = getLab0LeafContext();

  if (!rail) {
    return { output: "No interface state is available for this device context.", type: "info" };
  }

  const evidence = switchInterfaceEvidence(rail);

  return {
    output: `[SIMULATED NVUE OUTPUT — abridged]
Interface  Admin Status  Oper Status  Protodown  Protodown Reason  Speed                 Description
---------  ------------  -----------  ---------  ----------------  --------------------  ----------------
${swpName.padEnd(9)} ${evidence.admin.padEnd(12)} ${evidence.oper.padEnd(11)} ${evidence.protodown.padEnd(9)} ${evidence.protodownReason.padEnd(16)} ${evidence.operationalSpeed.padEnd(20)} dgx-node-a-rail${rail.id}

[SIMULATION INTERPRETATION — not NVUE output]
These values come from the selected rail's explicit fixture state. Administrative state, carrier state, operational forwarding state, and protodown protection are separate layers. Speed here is current operational speed when carrier exists; it is not inferred for a down interface.`,
    type: evidence.oper === "up" ? "success" : "error",
    conceptId: "rocev2",
  };
}

export function nvShowInterfaceLinkLab0(expectedPort: string): CommandResult {
  const { store, rail, swpName } = getLab0LeafContext();

  if (!rail) {
    return {
      output: `nv show interface ${expectedPort} link\n\nNo interface state is available for this device context.`,
      type: "info",
    };
  }

  if (swpName !== expectedPort) {
    return {
      output: `[SIMULATED NVUE OUTPUT — abridged]
nv show interface ${expectedPort} link

No Node A rail attachment is mapped to ${expectedPort} in this lab. Use the fabric-inventory mapping rather than guessing interface numbers.`,
      type: "info",
    };
  }

  const evidence = switchInterfaceEvidence(rail);
  if (store.lab.labId === "lab0-failed-rail" && evidence.switchSideFault && railIsDegraded(rail)) {
    store.setCondition("faultIsolated", true);
    store.markVerified("faultIsolated");
  }

  const carrierTransitions = evidence.carrier === "down" ? "6" : "0";
  const carrierUp = evidence.carrier === "down" ? "3" : "1";
  const carrierDown = evidence.carrier === "down" ? "3" : "0";

  return {
    output: `[SIMULATED NVUE OUTPUT — abridged]
                         operational              applied
-----------------------  -----------------------  ----------------
admin-status             ${evidence.admin.padEnd(23)} ${evidence.admin}
oper-status              ${evidence.oper.padEnd(23)} up
protodown                ${evidence.protodown.padEnd(23)} disabled
protodown-reason         ${evidence.protodownReason || "-"}
auto-negotiate           off                      off
duplex                   full                     full
speed                    ${evidence.operationalSpeed.padEnd(23)} ${evidence.appliedSpeed}
carrier-state            ${evidence.carrier}
state                    ${evidence.oper.padEnd(23)} up
stats
  carrier-transitions    ${carrierTransitions}
  carrier-up-count       ${carrierUp}
  carrier-down-count     ${carrierDown}

[SIMULATION INTERPRETATION — not NVUE output]
${evidence.switchSideFault
  ? "The displayed switch-side evidence establishes the documented linkflap protodown fault: administrative state remains up, while operational forwarding and carrier state are down. Clearing protodown or restoring service is a separate recovery exercise."
  : evidence.protodown === "enabled"
    ? "The interface is protodown, but the fixture does not provide a linkflap reason. Do not invent that reason."
    : evidence.oper === "down"
      ? "This interface is operationally degraded, but the displayed evidence does not by itself establish linkflap protodown as the root cause."
      : "This interface is healthy. Inspecting a healthy rail does not isolate the failed rail."}
The operational speed is shown as unknown when no carrier exists; the applied value is the configured/nominal 400G interface capability.`,
    type: evidence.oper === "up" ? "success" : "error",
    conceptId: "rocev2",
  };
}

export function nvShowInterfaceLinkFlapProtectionLab0(
  expectedPort: string,
): CommandResult {
  const { rail, swpName } = getLab0LeafContext();

  if (!rail || swpName !== expectedPort) {
    return {
      output: `nv show interface ${expectedPort} link flap-protection\n\nNo flap-protection evidence is available for ${expectedPort} in this lab mapping.`,
      type: "info",
    };
  }

  const evidence = switchInterfaceEvidence(rail);

  return {
    output: `[SIMULATED NVUE OUTPUT — abridged]
           operational  applied
---------  -----------  -------
state      enabled     enabled

[SIMULATION INTERPRETATION — not NVUE output]
${evidence.switchSideFault
  ? "Flap protection is enabled and the interface is currently protodown with the explicitly documented reason linkflap."
  : evidence.protodown === "enabled"
    ? "Flap protection is active, but no linkflap reason is present in the fixture; the simulator does not invent one."
    : "Flap protection is enabled; this interface has no active protodown event."}`,
    type: evidence.protodown === "enabled" ? "error" : "success",
    conceptId: "rocev2",
  };
}
