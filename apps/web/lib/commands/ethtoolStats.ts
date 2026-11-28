import type { CommandResult } from "@/types";
import { useLabStore } from "@/store/labStore";
import { normalizeRails } from "@/lib/lab0State";

export function ethtoolStats(): CommandResult {
  const {
    lab,
    markVerified,
    setCondition,
    topology: { congestionDetected, ecnEnabled, nic, pfcEnabled, silentCongestion },
  } = useLabStore.getState();

  const hasSilentCongestion = silentCongestion ?? false;

  // tx_dropped: only when congestionDetected (drops occurring), not silent congestion
  const txDropped = congestionDetected ? "47291" : "0";

  // rx_pfc_pause_frames: active when PFC is enabled AND there is any congestion
  const rxPfcPause = pfcEnabled && (congestionDetected || hasSilentCongestion)
    ? "12847" : pfcEnabled ? "847" : "0";

  // tx_pfc_pause_frames: NIC sending pauses back (congestion in receive direction)
  const txPfcPause = pfcEnabled && (congestionDetected || hasSilentCongestion)
    ? "8293" : "0";

  // rx_ecn_marked: only when ECN is enabled AND there is congestion
  const rxEcnMarked = ecnEnabled && (congestionDetected || hasSilentCongestion)
    ? "2947" : "0";

  if (lab.labId === "lab1-pfc-fix" && congestionDetected && !pfcEnabled) {
    setCondition("nicDropsChecked", true);
    markVerified("nicDropsChecked");
  }

  return {
    output: `NIC statistics (ConnectX-7 · ${nic.name}):
  rx_prio3_pause:       ${rxPfcPause}
  tx_prio3_pause:       ${txPfcPause}
  rx_ecn_marked_pkts:   ${rxEcnMarked}
  tx_discards_phy:      ${txDropped}
  link_speed:           ${nic.speed}Gb/s
  link_state:           ${nic.state}`,
    conceptId: "pfc",
    type: "info",
  };
}

export function ethtoolStatsEth3(): CommandResult {
  const { topology, setCondition, markVerified } = useLabStore.getState()
  const rails = normalizeRails(topology.rails)
  const rail3 = rails.find(r => r.id === 3)

  if (!rail3) {
    return {
      output: `ethtool: Cannot get stats: No such device eth3`,
      type: 'error',
    }
  }

  const carrierLost = rail3.carrierState !== 'up'
  if (carrierLost && useLabStore.getState().lab.labId === 'lab0-failed-rail') {
    setCondition('nicEvidence', true)
    markVerified('nicEvidence')
  }

  return {
    output: `[SIMULATED ABRIDGED DRIVER STATISTICS — ethtool -S style; fixture snapshot for the documented Lab 0 carrier-loss scenario]
NIC statistics for ${rail3.netdevName} (${rail3.nicName}, Rail 3):
  rx_packets:             ${carrierLost ? '1842104' : '1842388'}
  tx_packets:             ${carrierLost ? '1931129' : '1934820'}
  rx_bytes:               ${carrierLost ? '274887364608' : '274903420928'}
  tx_bytes:               ${carrierLost ? '287220105216' : '287511347200'}
  rx_prio3_pause:         0
  tx_prio3_pause:         0
  rx_ecn_marked_pkts:     0
  tx_discards_phy:        0
  link_down_events:       ${carrierLost ? '3' : '0'}

[SIMULATION INTERPRETATION — not ethtool output]
ethtool -S exposes cumulative driver counters, not authoritative present-tense link state. The nonzero link-down-event count is part of this fixture's documented carrier-loss snapshot; it is not inferred from unrelated RDMA, forwarding, or application failure. Cumulative counters cannot independently establish the current link state. Confirm current administrative and carrier state with 'ip link show dev eth3', then correlate host evidence with switch-side NVUE evidence.`,
    conceptId: 'rocev2',
    type: 'info',
  }
}

export function ipLinkShowEth3(): CommandResult {
  const { topology, setCondition, markVerified } = useLabStore.getState()
  const rails = normalizeRails(topology.rails)
  const rail3 = rails.find(r => r.id === 3)

  if (!rail3) {
    return {
      output: `Device "eth3" does not exist.`,
      type: 'error',
    }
  }

  const adminUp = rail3.adminState === 'up'
  const carrierUp = rail3.carrierState === 'up'
  const flags = `${carrierUp ? '' : 'NO-CARRIER,'}BROADCAST,MULTICAST${adminUp ? ',UP' : ''}`
  const state = carrierUp ? 'UP' : 'DOWN'

  if (!carrierUp && useLabStore.getState().lab.labId === 'lab0-failed-rail') {
    setCondition('nicEvidence', true)
    markVerified('nicEvidence')
  }

  return {
    output: `[SIMULATED ip output — abridged]
3: eth3: <${flags}> mtu 9000 qdisc mq state ${state} mode DEFAULT group default qlen 1000
    link/ether 50:6b:4b:a1:b2:03 brd ff:ff:ff:ff:ff:ff

[SIMULATION INTERPRETATION — not ip output]
The UP flag in the angle brackets is the administrative interface flag. NO-CARRIER/state DOWN is the currently detected carrier/link state. A host interface can therefore be administratively up while having no carrier. Use this as present-tense host link evidence; use 'ethtool -S eth3' only for cumulative driver/event counters.`,
    conceptId: 'rocev2',
    type: carrierUp ? 'success' : 'error',
  }
}
