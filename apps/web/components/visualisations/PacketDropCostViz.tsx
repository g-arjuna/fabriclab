"use client"

import { useEffect, useState } from "react"

type Scenario = "tcp" | "recoverable" | "unrecoverable" | "healthy"
type PacketVisualState =
  | "queued"
  | "transmitted"
  | "lost"
  | "outOfOrder"
  | "accepted"
  | "retransmitting"
  | "acknowledged"
  | "failed"
  | "complete"

type PacketSpec = { id: string; label: string; state: PacketVisualState }
type AckState = {
  nextExpected: string
  cumulativeAck: string
  outstanding: string
  completion: string
}
type StepSpec = {
  label: string
  detail: string
  packets: PacketSpec[]
  endpointState: string
  outcome: string
  ack: AckState
}

const noAck: AckState = {
  nextExpected: "not applicable",
  cumulativeAck: "not applicable",
  outstanding: "not applicable",
  completion: "none",
}

function rdmaPackets(states: Record<string, PacketVisualState>): PacketSpec[] {
  return [101, 102, 103, 104].map((psn) => ({
    id: `psn-${psn}`,
    label: `PSN ${psn}`,
    state: states[String(psn)] ?? "queued",
  }))
}

function tcpPackets(states: Record<string, PacketVisualState>): PacketSpec[] {
  return [
    ["seg-1000", "SEQ 1000–1459"],
    ["seg-1460", "SEQ 1460–1919"],
    ["seg-1920", "SEQ 1920–2379"],
    ["seg-2380", "SEQ 2380–2839"],
  ].map(([id, label]) => ({ id, label, state: states[id] ?? "queued" }))
}

function ack(nextExpected: string, cumulativeAck: string, outstanding: string, completion: string): AckState {
  return { nextExpected, cumulativeAck, outstanding, completion }
}

const scenarios: Record<Scenario, { label: string; color: string; summary: string; steps: StepSpec[] }> = {
  recoverable: {
    label: "RDMA RC — Go-Back-N recoverable loss",
    color: "#f59e0b",
    summary: "A conventional ordered reliable-connected Go-Back-N example. Later packets that physically arrive beyond the missing PSN are not accepted as the next in-order transport packets. Outstanding PSNs 102–104 are retransmitted, acknowledgement state advances, and the signaled work request completes while the QP remains RTS.",
    steps: [
      {
        label: "QP operational; operation posted",
        detail: "The reliable-connected queue pair is in RTS. The application posts one signaled RDMA WRITE work request. Packet sequence numbers belong to the transport, not to tensor elements.",
        packets: rdmaPackets({}),
        endpointState: "QP state: RTS",
        outcome: "No packets have been transmitted in the selected execution state.",
        ack: ack("102 after PSN 101 is accepted", "none yet", "none", "none"),
      },
      {
        label: "Packets transmitted",
        detail: "The requester transmits PSNs 101–104 for the illustrated operation. Transport transmission does not yet imply application-visible completion.",
        packets: rdmaPackets({ "101": "transmitted", "102": "transmitted", "103": "transmitted", "104": "transmitted" }),
        endpointState: "QP state: RTS",
        outcome: "PSNs 101–104 have been transmitted; the receiver has not completed ordered acceptance.",
        ack: ack("101", "100 (example initial value)", "101–104", "none"),
      },
      {
        label: "PSN 101 accepted; PSN 102 lost",
        detail: "PSN 101 is accepted and cumulatively acknowledged. PSN 102 is lost. Physical transmission of a packet is not the same as ordered receiver acceptance.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "lost", "103": "transmitted", "104": "transmitted" }),
        endpointState: "QP state: RTS",
        outcome: "PSN 101 is acknowledged; PSN 102 is missing.",
        ack: ack("102", "101", "102–104", "none"),
      },
      {
        label: "Later packets arrive out of sequence",
        detail: "PSNs 103 and 104 physically arrive while the receiver still expects PSN 102. In this conventional Go-Back-N model they are arrived-but-out-of-sequence packets and are not accepted as the next in-order transport data.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "lost", "103": "outOfOrder", "104": "outOfOrder" }),
        endpointState: "QP state: RTS",
        outcome: "Physical arrival occurred for later packets, but ordered transport acceptance remains blocked at PSN 102.",
        ack: ack("102", "101", "102–104", "none"),
      },
      {
        label: "Sequence error is detected",
        detail: "The receiver cannot close the sequence gap by accepting 103 or 104 first. A sequence-error indication and/or missing acknowledgement causes the requester to enter transport recovery. Implementation timer and acknowledgment details vary; the ordering rule illustrated here does not.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "lost", "103": "outOfOrder", "104": "outOfOrder" }),
        endpointState: "QP state: RTS · Go-Back-N recovery armed",
        outcome: "The QP is still operational; outstanding packets from the missing sequence point must be recovered.",
        ack: ack("102", "101", "102–104", "none"),
      },
      {
        label: "PSNs 102–104 retransmitted",
        detail: "Go-Back-N recovery retransmits the outstanding sequence range beginning at PSN 102. PSNs 103 and 104 are resent even though copies physically arrived earlier, because those out-of-sequence copies were not accepted in this model.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "retransmitting", "103": "retransmitting", "104": "retransmitting" }),
        endpointState: "QP state: RTS · retransmission in progress",
        outcome: "The actual retransmission range is PSNs 102–104; no completion has been reported.",
        ack: ack("102", "101", "102–104", "none"),
      },
      {
        label: "Recovered sequence accepted",
        detail: "The retransmitted packets arrive in sequence. The receiver can now accept PSNs 102–104 because the missing sequence point has been repaired.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "accepted", "103": "accepted", "104": "accepted" }),
        endpointState: "QP state: RTS",
        outcome: "Ordered acceptance is complete through PSN 104; acknowledgement generation can now advance.",
        ack: ack("105", "101 until cumulative acknowledgement is generated", "102–104 pending acknowledgement", "none"),
      },
      {
        label: "Acknowledgement advances",
        detail: "The receiver acknowledges the recovered ordered sequence. The transport gap is repaired; acknowledgement state is transport evidence, not yet proof that software has observed a work completion.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "acknowledged", "103": "acknowledged", "104": "acknowledged" }),
        endpointState: "QP state: RTS",
        outcome: "The cumulative acknowledgement has advanced through PSN 104.",
        ack: ack("105", "104", "none", "completion generated; software has not yet observed it"),
      },
      {
        label: "Signaled work completion succeeds",
        detail: "Because the illustrated work request is signaled and transport recovery succeeded, polling the CQ can observe a successful work completion. This does not prove that a remote application consumed the data, that a remote receive CQ entry exists for an ordinary RDMA WRITE, or that data was persisted.",
        packets: rdmaPackets({ "101": "complete", "102": "complete", "103": "complete", "104": "complete" }),
        endpointState: "QP state: RTS",
        outcome: "Application-visible result: successful completion after additional latency.",
        ack: ack("105", "104", "none", "successful completion observed"),
      },
    ],
  },
  unrecoverable: {
    label: "RDMA RC — transport retry exhaustion",
    color: "#ef4444",
    summary: "A transport retry-exhaustion example: retransmission never obtains the required acknowledgement, retry_cnt is exhausted, the transport fails the operation, the QP enters ERR, and an error completion is produced. Polling the CQ is how software observes that completion; polling is not what causes the QP transition.",
    steps: [
      {
        label: "QP operational",
        detail: "The QP starts in RTS with a posted signaled RDMA WRITE. This example concerns transport retry exhaustion, not receiver-not-ready retry exhaustion or a remote-access error.",
        packets: rdmaPackets({}),
        endpointState: "QP state: RTS",
        outcome: "No failure has occurred in the selected execution state.",
        ack: ack("101", "100 (example initial value)", "none", "none"),
      },
      {
        label: "PSN 102 lost; acknowledgement missing",
        detail: "The initial symptoms can look like recoverable loss. The sender does not receive the required acknowledgement for PSN 102. Later sequence numbers do not repair the ordered gap in this Go-Back-N example.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "lost", "103": "outOfOrder", "104": "queued" }),
        endpointState: "QP state: RTS",
        outcome: "Loss detected; no error completion yet.",
        ack: ack("102", "101", "102–104", "none"),
      },
      {
        label: "Retry attempts",
        detail: "The transport retries outstanding packets within the QP's configured retry limit. In this example the path remains broken, so retries also fail.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "retransmitting", "103": "retransmitting", "104": "retransmitting" }),
        endpointState: "QP state: RTS · transport retries in progress",
        outcome: "Retry attempts have not exhausted the configured limit yet.",
        ack: ack("102", "101", "102–104", "none"),
      },
      {
        label: "Transport retry limit exhausted",
        detail: "The configured transport retry count is exhausted. At this point the transport operation has failed; software has not necessarily observed a completion yet.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "failed", "103": "failed", "104": "failed" }),
        endpointState: "QP state: transport failure detected",
        outcome: "Transport recovery has failed and retry exhaustion is now determined.",
        ack: ack("102", "101", "102–104 unacknowledged", "error completion being generated"),
      },
      {
        label: "QP enters ERR; error completion produced",
        detail: "As related consequences of the transport failure, the affected QP transitions to ERR and the failed signaled work request receives an error completion. The representative Verbs status is IBV_WC_RETRY_EXC_ERR. Polling the CQ does not cause the error; it is how software observes the completion.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "failed", "103": "failed", "104": "failed" }),
        endpointState: "QP state: ERR · completion status IBV_WC_RETRY_EXC_ERR",
        outcome: "The failed work request is complete in error; any subsequent WRs on the affected QP may be flushed separately.",
        ack: ack("102", "101", "none — operation failed", "IBV_WC_RETRY_EXC_ERR generated"),
      },
      {
        label: "Software observes the failure",
        detail: "A thread polling or otherwise processing the CQ observes IBV_WC_RETRY_EXC_ERR for the failed signaled WR. The observation order in software does not change the underlying transport failure or QP state.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "failed", "103": "failed", "104": "failed" }),
        endpointState: "QP state: ERR · error completion observed",
        outcome: "The application or collective library must handle failure explicitly.",
        ack: ack("102", "101", "none — operation failed", "IBV_WC_RETRY_EXC_ERR observed"),
      },
      {
        label: "Software recovery required",
        detail: "The communication library or application must destroy/reset/recreate the affected QP, re-establish communication state, and decide whether the job can continue or must restart.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "failed", "103": "failed", "104": "failed" }),
        endpointState: "QP state: ERR · software recovery required",
        outcome: "No automatic recovery is claimed by this visualization.",
        ack: ack("102", "101", "none — operation failed", "IBV_WC_RETRY_EXC_ERR observed"),
      },
    ],
  },
  tcp: {
    label: "TCP — segment loss and recovery",
    color: "#38bdf8",
    summary: "TCP uses byte sequence ranges, not packet-count sequence numbers like RDMA PSNs. This example shows one missing segment and successful recovery.",
    steps: [
      {
        label: "Connection established",
        detail: "The sender transmits segments covering illustrative byte ranges. TCP sequence numbers identify byte positions in the stream.",
        packets: tcpPackets({}),
        endpointState: "TCP state: ESTABLISHED",
        outcome: "No segment is missing in the selected initial state.",
        ack: { ...noAck, nextExpected: "byte 1000", cumulativeAck: "999", outstanding: "none" },
      },
      {
        label: "Middle segment missing",
        detail: "The segment covering bytes 1460–1919 is lost. Later bytes can arrive, but the receiver cannot deliver a gap in the ordered byte stream to the application.",
        packets: tcpPackets({ "seg-1000": "acknowledged", "seg-1460": "lost", "seg-1920": "outOfOrder", "seg-2380": "outOfOrder" }),
        endpointState: "TCP state: ESTABLISHED",
        outcome: "Receive gap: bytes 1460–1919 missing; later bytes are not ordered application delivery.",
        ack: { ...noAck, nextExpected: "byte 1460", cumulativeAck: "1459", outstanding: "1460–2839" },
      },
      {
        label: "Receiver signals the gap",
        detail: "Duplicate acknowledgments and selective acknowledgments can tell the sender which byte ranges are missing. A timeout is a fallback rather than the only detection mechanism.",
        packets: tcpPackets({ "seg-1000": "acknowledged", "seg-1460": "lost", "seg-1920": "outOfOrder", "seg-2380": "outOfOrder" }),
        endpointState: "TCP state: ESTABLISHED · loss recovery",
        outcome: "Sender has evidence of the missing byte range.",
        ack: { ...noAck, nextExpected: "byte 1460", cumulativeAck: "1459", outstanding: "1460–2839", completion: "gap signaled" },
      },
      {
        label: "Missing segment retransmitted",
        detail: "The sender retransmits the missing byte range according to TCP loss recovery. It does not inherently restart the whole file or connection.",
        packets: tcpPackets({ "seg-1000": "acknowledged", "seg-1460": "retransmitting", "seg-1920": "outOfOrder", "seg-2380": "outOfOrder" }),
        endpointState: "TCP state: ESTABLISHED · retransmission",
        outcome: "Retransmission is in progress.",
        ack: { ...noAck, nextExpected: "byte 1460", cumulativeAck: "1459", outstanding: "1460–2839" },
      },
      {
        label: "Ordered byte stream completes",
        detail: "The retransmitted segment arrives and the receive gap closes. The connection remains established; latency increases for the affected transfer by an implementation- and path-dependent amount.",
        packets: tcpPackets({ "seg-1000": "complete", "seg-1460": "complete", "seg-1920": "complete", "seg-2380": "complete" }),
        endpointState: "TCP state: ESTABLISHED",
        outcome: "Application receives ordered data after recovery.",
        ack: { ...noAck, nextExpected: "byte 2840", cumulativeAck: "2839", outstanding: "none", completion: "ordered data delivered" },
      },
    ],
  },
  healthy: {
    label: "Engineered lossless fabric",
    color: "#22c55e",
    summary: "No congestion-induced packet loss occurs in this illustrative path. This is a design objective, not immunity from every physical, software, or configuration fault.",
    steps: [
      {
        label: "Resources available",
        detail: "Credit-based or engineered lossless behavior prevents normal receiver overrun in the illustrated design.",
        packets: rdmaPackets({}),
        endpointState: "QP state: RTS",
        outcome: "Transfer not yet transmitted.",
        ack: ack("101", "100 (example initial value)", "none", "none"),
      },
      {
        label: "Packets transmitted",
        detail: "PSNs are transmitted without congestion-induced loss in this example.",
        packets: rdmaPackets({ "101": "transmitted", "102": "transmitted", "103": "transmitted", "104": "transmitted" }),
        endpointState: "QP state: RTS",
        outcome: "Packets in flight.",
        ack: ack("101", "100 (example initial value)", "101–104", "none"),
      },
      {
        label: "Packets arrive in sequence",
        detail: "No sequence gap is observed. Ordered transport acceptance can advance without recovery.",
        packets: rdmaPackets({ "101": "accepted", "102": "accepted", "103": "accepted", "104": "accepted" }),
        endpointState: "QP state: RTS",
        outcome: "Packets accepted in sequence; acknowledgement generation can advance normally.",
        ack: ack("105", "100 until cumulative acknowledgement is generated", "101–104 pending acknowledgement", "none"),
      },
      {
        label: "Acknowledgement advances",
        detail: "The receiver acknowledges the ordered sequence. Transport acknowledgement is distinct from software observing the work completion.",
        packets: rdmaPackets({ "101": "acknowledged", "102": "acknowledged", "103": "acknowledged", "104": "acknowledged" }),
        endpointState: "QP state: RTS",
        outcome: "Cumulative acknowledgement advanced through PSN 104.",
        ack: ack("105", "104", "none", "completion generated"),
      },
      {
        label: "Signaled completion succeeds",
        detail: "The illustrated signaled request completes. As before, ordinary RDMA WRITE completion does not prove remote application consumption, a receive CQ entry, or durable persistence.",
        packets: rdmaPackets({ "101": "complete", "102": "complete", "103": "complete", "104": "complete" }),
        endpointState: "QP state: RTS",
        outcome: "Successful completion without transport loss recovery.",
        ack: ack("105", "104", "none", "successful completion observed"),
      },
    ],
  },
}

const stateStyle: Record<PacketVisualState, { bg: string; border: string; label: string }> = {
  queued: { bg: "#0f172a", border: "#475569", label: "queued" },
  transmitted: { bg: "#1e1b4b", border: "#818cf8", label: "transmitted" },
  lost: { bg: "#7f1d1d", border: "#ef4444", label: "lost" },
  outOfOrder: { bg: "#3f3f46", border: "#a1a1aa", label: "arrived out of sequence" },
  accepted: { bg: "#14532d", border: "#22c55e", label: "accepted" },
  retransmitting: { bg: "#78350f", border: "#f59e0b", label: "retransmitting" },
  acknowledged: { bg: "#052e2b", border: "#2dd4bf", label: "acknowledged" },
  failed: { bg: "#450a0a", border: "#dc2626", label: "failed" },
  complete: { bg: "#052e16", border: "#4ade80", label: "operation complete" },
}

export function PacketDropCostViz() {
  const [scenario, setScenario] = useState<Scenario>("recoverable")
  const [stepIndex, setStepIndex] = useState(0)
  const current = scenarios[scenario]
  const safeStepIndex = Math.min(stepIndex, current.steps.length - 1)
  const step = current.steps[safeStepIndex]

  useEffect(() => setStepIndex(0), [scenario])

  return (
    <div data-testid="packet-drop-cost-viz" className="my-8 rounded-2xl border border-white/10 bg-slate-900 p-5">
      <p className="mb-1 text-xs uppercase tracking-widest text-slate-500">Packet loss and transport recovery — deterministic execution states</p>
      <p className="mb-4 text-xs leading-5 text-slate-500">Use Previous and Next to reconstruct the selected scenario state. Future outcomes are not displayed before they occur. Packet lifecycle state distinguishes transmission, physical arrival, ordered acceptance, acknowledgement, and completion.</p>
      <div className="mb-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="group" aria-label="Packet-loss scenario">
        {(Object.keys(scenarios) as Scenario[]).map((id) => (
          <button key={id} type="button" aria-pressed={id === scenario} onClick={() => { setScenario(id); setStepIndex(0) }}
            className="rounded-xl px-3 py-2 text-left text-xs"
            style={{ backgroundColor: id === scenario ? `${scenarios[id].color}22` : "#0f172a", border: `1px solid ${id === scenario ? scenarios[id].color : "#1e293b"}`, color: id === scenario ? scenarios[id].color : "#94a3b8" }}>
            {scenarios[id].label}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_0.95fr]">
        <div className="rounded-xl border border-white/10 bg-slate-950/70 p-4" data-testid={`packet-state-${scenario}-step-${safeStepIndex}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Current packet/segment lifecycle state</div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStepIndex(Math.max(0, safeStepIndex - 1))} disabled={safeStepIndex === 0} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-300 disabled:opacity-40">Previous</button>
              <button type="button" onClick={() => setStepIndex(Math.min(current.steps.length - 1, safeStepIndex + 1))} disabled={safeStepIndex === current.steps.length - 1} className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-200 disabled:opacity-40">Next</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {step.packets.map((packet) => {
              const style = stateStyle[packet.state]
              return (
                <div key={packet.id} data-testid={`packet-${packet.id}`} data-state={packet.state} className="rounded-lg px-3 py-2 font-mono text-xs"
                  style={{ backgroundColor: style.bg, border: `1px solid ${style.border}`, color: "#fff" }}>
                  {packet.label}
                  <span className="ml-2 text-[9px] uppercase opacity-80">{style.label}</span>
                </div>
              )
            })}
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-lg bg-slate-900 p-3">
              <div className="text-[10px] uppercase tracking-widest text-slate-500">Transport / completion state</div>
              <p className="mt-1 text-sm font-semibold" style={{ color: current.color }} data-testid="transport-state">{step.endpointState}</p>
              <p className="mt-2 text-xs leading-5 text-slate-400" data-testid="step-outcome">{step.outcome}</p>
            </div>
            <div className="rounded-lg bg-slate-900 p-3" data-testid="ack-state">
              <div className="text-[10px] uppercase tracking-widest text-slate-500">Acknowledgement / completion state</div>
              <dl className="mt-2 space-y-1 font-mono text-[11px] leading-5 text-slate-300">
                <div><dt className="inline text-slate-500">next expected: </dt><dd className="inline" data-testid="ack-next-expected">{step.ack.nextExpected}</dd></div>
                <div><dt className="inline text-slate-500">last cumulative ack: </dt><dd className="inline" data-testid="ack-cumulative">{step.ack.cumulativeAck}</dd></div>
                <div><dt className="inline text-slate-500">outstanding: </dt><dd className="inline" data-testid="ack-outstanding">{step.ack.outstanding}</dd></div>
                <div><dt className="inline text-slate-500">completion: </dt><dd className="inline" data-testid="ack-completion">{step.ack.completion}</dd></div>
              </dl>
            </div>
          </div>
          <p className="mt-4 text-xs leading-6 text-slate-400">{current.summary}</p>
        </div>
        <div className="space-y-2">
          {current.steps.map((item, index) => (
            <button key={item.label} type="button" aria-pressed={index === safeStepIndex} onClick={() => setStepIndex(index)}
              className="w-full rounded-xl px-4 py-3 text-left"
              style={{ backgroundColor: index === safeStepIndex ? "#13243b" : "#0f172a", border: `1px solid ${index === safeStepIndex ? current.color : "#1e293b"}` }}>
              <div className="flex items-start gap-3">
                <span className="mt-0.5 font-mono text-[10px]" style={{ color: current.color }}>{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <div className="text-sm font-semibold text-slate-100">{item.label}</div>
                  {index === safeStepIndex && <p className="mt-1 text-xs leading-5 text-slate-300">{item.detail}</p>}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export default PacketDropCostViz
