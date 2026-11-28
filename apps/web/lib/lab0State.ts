import type { RailState } from "@/types";

export type NormalizedLab0Rail = Required<Pick<RailState,
  "id" | "nicName" | "netdevName" | "leafId" | "leafInterface" |
  "adminState" | "nicState" | "carrierState" | "rdmaPortState" | "rdmaPhysicalState" |
  "switchPort" | "switchAdminState" | "switchCarrierState" |
  "speedGbps" | "guid" | "portGuid"
>> & { protodownReason: "linkflap" | null };

export type SwitchInterfaceEvidence = {
  admin: "up" | "down"
  oper: "up" | "down"
  carrier: "up" | "down"
  protodown: "enabled" | "disabled"
  protodownReason: "linkflap" | ""
  operationalSpeed: string
  appliedSpeed: string
  degradedAttachment: boolean
  switchSideFault: boolean
};

/**
 * Normalizes the small Lab 0 fixture into explicit layers. The topology object
 * remains the source of truth; older labs that provide only the legacy fields
 * receive their previous behavior through the fallbacks below. Missing
 * protodown evidence is never synthesized merely because a rail is degraded.
 */
export function normalizeRail(rail: RailState): NormalizedLab0Rail {
  const carrierState = rail.carrierState ?? rail.nicState;
  return {
    id: rail.id,
    nicName: rail.nicName,
    netdevName: rail.netdevName ?? `eth${rail.id}`,
    leafId: rail.leafId ?? `leaf-rail${rail.id}`,
    leafInterface: rail.leafInterface ?? "swp5",
    adminState: rail.adminState ?? "up",
    nicState: rail.nicState,
    carrierState,
    rdmaPortState: rail.rdmaPortState ?? (rail.nicState === "up" ? "active" : "down"),
    rdmaPhysicalState: rail.rdmaPhysicalState ?? (carrierState === "up" ? "link-up" : "link-down"),
    switchPort: rail.switchPort,
    switchAdminState: rail.switchAdminState ?? "up",
    switchCarrierState: rail.switchCarrierState ?? (rail.switchPort === "up" ? "up" : "down"),
    protodownReason: rail.protodownReason ?? null,
    speedGbps: rail.speedGbps ?? 400,
    guid: rail.guid,
    portGuid: rail.portGuid ?? rail.guid.slice(0, -2) + (0x40 + rail.id).toString(16).padStart(2, "0"),
  };
}

export function normalizeRails(rails: RailState[] | undefined): NormalizedLab0Rail[] {
  return (rails ?? []).map(normalizeRail);
}

export function railIsDegraded(rail: NormalizedLab0Rail): boolean {
  return rail.switchPort !== "up" || rail.nicState !== "up" || rail.carrierState !== "up" || rail.rdmaPortState !== "active";
}

export function findFailedLab0Rail(rails: RailState[] | undefined) {
  return normalizeRails(rails).find(railIsDegraded);
}

/** Derives display evidence only from the selected rail's explicit state. */
export function switchInterfaceEvidence(rail: NormalizedLab0Rail): SwitchInterfaceEvidence {
  const protodownActive = rail.switchPort === "error-disabled";
  const carrier = rail.switchCarrierState;
  const admin = rail.switchAdminState;
  const oper = admin === "up" && rail.switchPort === "up" && carrier === "up" ? "up" : "down";
  return {
    admin,
    oper,
    carrier,
    protodown: protodownActive ? "enabled" : "disabled",
    protodownReason: protodownActive && rail.protodownReason ? rail.protodownReason : "",
    operationalSpeed: oper === "up" && carrier === "up" ? `${rail.speedGbps}G` : "unknown (no carrier)",
    appliedSpeed: `${rail.speedGbps}G nominal`,
    degradedAttachment: railIsDegraded(rail),
    switchSideFault: protodownActive && rail.protodownReason === "linkflap" && carrier === "down",
  };
}

export function rdmaPhysicalLabel(rail: NormalizedLab0Rail, uppercase = false): string {
  const value = rail.rdmaPhysicalState === "link-up" ? "link_up" : rail.rdmaPhysicalState === "link-down" ? "link_down" : "disabled";
  return uppercase ? value.toUpperCase() : value;
}

export function ibstatPhysicalLabel(rail: NormalizedLab0Rail): string {
  return rail.rdmaPhysicalState === "link-up" ? "LinkUp" : rail.rdmaPhysicalState === "link-down" ? "LinkDown" : "Disabled";
}
