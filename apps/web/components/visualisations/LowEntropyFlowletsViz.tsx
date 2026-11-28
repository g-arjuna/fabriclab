"use client"

import { useState } from "react"

type Mode = "static" | "sufficient" | "insufficient"
type Packet = { id: string; tx: number; path: 1 | 3; state: "ordered" | "moved" | "reordered" }

const pathDelay: Record<1 | 3, number> = { 1: 30, 3: 5 }

const modeInfo: Record<Mode, {
  label: string
  title: string
  detail: string
  spineUtil: number[]
  packets: Packet[]
}> = {
  static: {
    label: "Static ECMP",
    title: "One flow remains pinned to one hash-selected member",
    detail: "Flow A and Flow B are distinct five-tuples, but the illustrative hash maps both to Spine 1. Their offered traffic collides while Spine 3 has spare capacity. ECMP does not split the continuous Flow A burst merely because utilization is unequal. All illustrated Flow A packets stay on Path 1, so their arrival order matches transmission order in this simplified fixed-delay model.",
    spineUtil: [100, 12, 8, 10],
    packets: [
      { id: "A1", tx: 10, path: 1, state: "ordered" }, { id: "A2", tx: 20, path: 1, state: "ordered" }, { id: "A3", tx: 30, path: 1, state: "ordered" },
      { id: "A4", tx: 68, path: 1, state: "ordered" }, { id: "A5", tx: 78, path: 1, state: "ordered" },
    ],
  },
  sufficient: {
    label: "Sufficient flowlet gap",
    title: "A sufficiently large idle gap creates a flowlet boundary",
    detail: "Packets A1–A3 form one flowlet within Flow A. A3 is transmitted at 30 µs on the slower illustrative Path 1 and arrives at 60 µs. A4 is transmitted at 68 µs on the faster illustrative Path 3 and arrives at 73 µs. Because A3 arrives first, this simplified path change does not reorder the pair. These numbers are explanatory values, not measured hardware behavior or a universal safe threshold.",
    spineUtil: [72, 12, 62, 10],
    packets: [
      { id: "A1", tx: 10, path: 1, state: "ordered" }, { id: "A2", tx: 20, path: 1, state: "ordered" }, { id: "A3", tx: 30, path: 1, state: "ordered" },
      { id: "A4", tx: 68, path: 3, state: "moved" }, { id: "A5", tx: 78, path: 3, state: "moved" },
    ],
  },
  insufficient: {
    label: "Insufficient gap",
    title: "Unsafe path change inside a burst reorders arrivals",
    detail: "This is deliberately an unsafe or hypothetical mid-burst path change, not the expected action of a correctly configured flowlet mechanism. A3 is transmitted at 30 µs on Path 1 and arrives at 60 µs. A4 is transmitted at 37 µs on the shorter Path 3 and arrives at 42 µs, so A4 overtakes A3. Transport or receiver hardware must then tolerate or repair reordering.",
    spineUtil: [76, 12, 58, 10],
    packets: [
      { id: "A1", tx: 10, path: 1, state: "ordered" }, { id: "A2", tx: 20, path: 1, state: "ordered" }, { id: "A3", tx: 30, path: 1, state: "reordered" },
      { id: "A4", tx: 37, path: 3, state: "reordered" }, { id: "A5", tx: 47, path: 3, state: "moved" },
    ],
  },
}

function arrival(packet: Packet) {
  return packet.tx + pathDelay[packet.path]
}

function txX(time: number) {
  return 45 + time * 5
}

export function LowEntropyFlowletsViz() {
  const [mode, setMode] = useState<Mode>("sufficient")
  const current = modeInfo[mode]
  const a3 = current.packets.find((packet) => packet.id === "A3")
  const a4 = current.packets.find((packet) => packet.id === "A4")
  const txGap = a3 && a4 ? a4.tx - a3.tx : 0
  const arrivalOrder = [...current.packets].sort((a, b) => arrival(a) - arrival(b)).map((packet) => `${packet.id}@${arrival(packet)}µs`).join(" → ")
  const transmitOrder = current.packets.map((packet) => `${packet.id}@${packet.tx}µs`).join(" → ")

  return (
    <div data-testid="flowlet-viz" className="my-8 rounded-2xl border border-white/10 bg-slate-900 p-5 shadow-lg shadow-slate-950/30">
      <p className="mb-4 text-xs uppercase tracking-[0.28em] text-slate-500">Entropy, ECMP, and flowlets — concrete mechanism</p>
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Flowlet mode">
        {(Object.keys(modeInfo) as Mode[]).map((id) => (
          <button key={id} type="button" aria-pressed={id === mode} onClick={() => setMode(id)}
            className="rounded-xl px-3 py-2 text-left text-xs transition"
            style={{ backgroundColor: id === mode ? "#13243b" : "#0f172a", border: `1px solid ${id === mode ? "#38bdf8" : "#1e293b"}`, color: id === mode ? "#e0f2fe" : "#94a3b8" }}>
            {modeInfo[id].label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-2xl border border-white/8 bg-slate-950/70 p-4">
          <div className="rounded-xl border border-white/8 bg-slate-900/70 p-3">
            <p className="mb-2 text-[10px] uppercase tracking-[0.28em] text-slate-500">Illustrative hash inputs</p>
            <div className="space-y-1 font-mono text-[11px] leading-5 text-slate-300" data-testid="flowlet-hash-example">
              <p>Flow A: UDP 10.1.0.11:50001 → 10.1.0.22:4791 → hash bucket Spine 1</p>
              <p>Flow B: UDP 10.1.0.12:50002 → 10.1.0.23:4791 → hash bucket Spine 1</p>
              <p className="text-slate-500">Distinct five-tuples, same compressed ECMP member: a hash collision.</p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-white/8 bg-slate-900/70 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] uppercase tracking-[0.28em] text-slate-500">Flow A transmission and arrival timing</p>
              <p className="text-[10px] text-slate-500">illustrative delays: Path 1 = 30 µs · Path 3 = 5 µs</p>
            </div>
            <svg viewBox="0 0 570 190" className="w-full" role="img" aria-label={`Flowlet timeline: ${current.label}`} data-testid={`flowlet-timeline-${mode}`}>
              <line x1="38" y1="42" x2="535" y2="42" stroke="#334155" strokeWidth="2" />
              <line x1="38" y1="136" x2="535" y2="136" stroke="#334155" strokeWidth="2" />
              <text x="8" y="46" fill="#94a3b8" fontSize="9">TX</text>
              <text x="8" y="140" fill="#94a3b8" fontSize="9">RX</text>
              <text x="420" y="24" fill="#64748b" fontSize="8">time (µs) increases left to right</text>
              {a3 && a4 && (
                <g data-testid="flowlet-gap-marker" data-gap-us={txGap} data-start-x={txX(a3.tx)} data-end-x={txX(a4.tx)}>
                  <line x1={txX(a3.tx)} y1="66" x2={txX(a4.tx)} y2="66" stroke="#f59e0b" strokeWidth="2" />
                  <line x1={txX(a3.tx)} y1="60" x2={txX(a3.tx)} y2="72" stroke="#f59e0b" />
                  <line x1={txX(a4.tx)} y1="60" x2={txX(a4.tx)} y2="72" stroke="#f59e0b" />
                  <text x={(txX(a3.tx) + txX(a4.tx)) / 2} y="82" textAnchor="middle" fill="#fbbf24" fontSize="8">A3→A4 TX gap {txGap} µs</text>
                </g>
              )}
              {current.packets.map((packet) => {
                const tx = txX(packet.tx)
                const rx = txX(arrival(packet))
                const color = packet.state === "reordered" ? "#ef4444" : packet.state === "moved" ? "#38bdf8" : "#22c55e"
                return (
                  <g key={packet.id} data-testid={`flowlet-packet-${packet.id}`} data-path={`spine-${packet.path}`} data-state={packet.state} data-tx-us={packet.tx} data-arrival-us={arrival(packet)}>
                    <line x1={tx} y1="54" x2={rx} y2="112" stroke={color} strokeWidth="1.2" strokeDasharray="3 3" opacity="0.72" />
                    <rect x={tx - 17} y="28" width="34" height="26" rx={6} fill="#0f172a" stroke={color} strokeWidth="1.5" />
                    <text x={tx} y="40" textAnchor="middle" fill={color} fontSize="8" fontWeight="700">{packet.id}</text>
                    <text x={tx} y="50" textAnchor="middle" fill="#94a3b8" fontSize="6.5">S{packet.path} tx {packet.tx}</text>
                    <rect x={rx - 17} y="122" width="34" height="26" rx={6} fill="#0f172a" stroke={color} strokeWidth="1.5" />
                    <text x={rx} y="134" textAnchor="middle" fill={color} fontSize="8" fontWeight="700">{packet.id}</text>
                    <text x={rx} y="144" textAnchor="middle" fill="#94a3b8" fontSize="6.5">rx {arrival(packet)}</text>
                  </g>
                )
              })}
              <text x="42" y="176" fill="#22c55e" fontSize="8">green: original Path 1 order</text>
              <text x="180" y="176" fill="#38bdf8" fontSize="8">blue: moved flowlet on Path 3</text>
              <text x="350" y="176" fill="#ef4444" fontSize="8">red: arrival inversion</text>
            </svg>
            <div className="mt-2 grid gap-2 font-mono text-[10px] leading-5 text-slate-400 md:grid-cols-2">
              <div data-testid="flowlet-transmit-order">TX order: {transmitOrder}</div>
              <div data-testid="flowlet-arrival-order">RX order: {arrivalOrder}</div>
            </div>
            <p className="mt-2 text-xs leading-6 text-slate-400">Packets 1–3 form one flowlet. Packets 4–5 can form another flowlet of the same five-tuple flow only when the implementation-selected idle-gap threshold is appropriate for its expected differential path-delay and reordering environment. This example explains the mechanism; it does not establish a universally safe fixed microsecond threshold.</p>
          </div>

          <div className="mt-4 rounded-xl border border-white/8 bg-slate-900/70 p-3">
            <p className="mb-3 text-[10px] uppercase tracking-[0.28em] text-slate-500">Illustrative carried utilization</p>
            <div className="space-y-2">
              {current.spineUtil.map((util, index) => (
                <div key={index} className="flex items-center gap-2">
                  <span className="w-14 text-[10px] text-slate-500">Spine {index + 1}</span>
                  <div className="relative h-5 flex-1 overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full" data-testid={`flowlet-util-spine-${index + 1}`} data-width-pct={util} style={{ width: `${util}%`, backgroundColor: util >= 90 ? "#ef4444" : util >= 60 ? "#f59e0b" : "#334155" }} />
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-white drop-shadow">{util}%</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[10px] leading-5 text-slate-500">Bar widths are proportional to the stated percentages. These values are illustrative, not measurements.</p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded-2xl border border-white/8 bg-slate-950/70 p-4">
            <h3 className="text-sm font-semibold text-sky-200">{current.title}</h3>
            <p className="mt-3 text-sm leading-7 text-slate-300">{current.detail}</p>
          </div>
          <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-4">
            <p className="text-xs font-semibold text-blue-200">Flowlet routing is not packet spraying</p>
            <p className="mt-2 text-sm leading-7 text-slate-300">Flowlet routing changes path only at selected burst boundaries within a flow. Packet spraying distributes individual packets or controlled packet groups across multiple eligible paths much more aggressively and therefore creates a stronger reordering requirement. Both are different from conventional static per-flow ECMP.</p>
          </div>
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
            <p className="text-sm leading-7 text-amber-100">A safe flowlet gap depends on differential path delay, implementation timers, queueing, and transport reordering tolerance. The 30 µs and 5 µs path delays above are illustrative units chosen to make arrival ordering visible, not measured hardware behavior.</p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default LowEntropyFlowletsViz
