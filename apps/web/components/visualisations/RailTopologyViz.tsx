"use client"

import { useState } from "react"

type Mode = "same_su" | "cross_rail" | "cross_su"
type NodeId = "gpuA0" | "nicA0" | "leafA0" | "spine" | "leafA1" | "leafB0" | "nicB0" | "nicB1" | "gpuB0" | "gpuB1"

type GraphNode = { id: NodeId; x: number; y: number; w: number; h: number; label: string; sub: string; su?: "A" | "B" | "fabric" }
type GraphEdge = { id: string; from: NodeId; to: NodeId }

function node(id: NodeId, x: number, y: number, label: string, sub: string, su?: GraphNode["su"], w = 70, h = 34): GraphNode {
  return { id, x, y, w, h, label, sub, su }
}

/** Geometry is mode-specific so reused logical nodes never retain contradictory SU membership. */
function positionsForMode(mode: Mode): Record<NodeId, GraphNode> {
  const base = {
    gpuA0: node("gpuA0", 34, 92, "GPU 0", "Node A · SU A", "A", 62),
    nicA0: node("nicA0", 116, 92, "NIC A0", "rail 0 · SU A", "A", 62),
    leafA0: node("leafA0", 208, 82, "Leaf 0", "rail leaf · SU A", "A", 78, 38),
    leafA1: node("leafA1", 208, 174, "Leaf 1", "rail leaf · SU A", "A", 78, 38),
    spine: node("spine", 330, 126, "Spine", "shared fabric tier", "fabric", 76, 42),
    leafB0: node("leafB0", 444, 82, "Leaf 0", "rail leaf · SU B", "B", 78, 38),
    nicB0: node("nicB0", 450, 174, "NIC B0", "rail 0 · SU B", "B", 62),
    gpuB0: node("gpuB0", 450, 224, "GPU 0", "Node B · SU B", "B", 62),
    nicB1: node("nicB1", 34, 174, "NIC B1", "rail 1 · SU A", "A", 62),
    gpuB1: node("gpuB1", 116, 224, "GPU 1", "Node B · SU A", "A", 62),
  } satisfies Record<NodeId, GraphNode>

  if (mode === "same_su") {
    return {
      ...base,
      nicB0: node("nicB0", 34, 174, "NIC B0", "rail 0 · SU A", "A", 62),
      gpuB0: node("gpuB0", 116, 224, "GPU 0", "Node B · SU A", "A", 62),
    }
  }
  return base
}

function center(nodes: Record<NodeId, GraphNode>, id: NodeId) {
  const item = nodes[id]
  return { x: item.x + item.w / 2, y: item.y + item.h / 2 }
}

function edgeLine(nodes: Record<NodeId, GraphNode>, edge: GraphEdge, active: boolean) {
  const a = center(nodes, edge.from)
  const b = center(nodes, edge.to)
  return (
    <line key={edge.id} data-testid={`edge-${edge.id}`} data-active={active ? "true" : "false"}
      x1={a.x} y1={a.y} x2={b.x} y2={b.y}
      stroke={active ? "#38bdf8" : "#334155"} strokeWidth={active ? 4 : 1.5}
      strokeLinecap="round" opacity={active ? 1 : 0.35} />
  )
}

const modeInfo: Record<Mode, {
  label: string
  title: string
  body: string
  activeEdges: string[]
  activeNodes: NodeId[]
  visibleNodes: NodeId[]
  edges: GraphEdge[]
}> = {
  same_su: {
    label: "Same rail · same SU",
    title: "Rail-local same-scalable-unit path",
    body: "In the NVIDIA DGX H100 SuperPOD rail-optimized reference topology, two same-rail endpoints attached to the same rail leaf can communicate through that leaf without traversing the spine. The active graph is GPU A0 → compute NIC A0 → SU A Leaf 0 → compute NIC B0 → GPU B0. Both endpoints and the leaf are logically inside SU A. Switch hops and physical links are different counts: this path uses one leaf switch hop but four illustrated physical links.",
    activeEdges: ["a-gpu-nic", "a-nic-leaf0", "leaf0-b-nic", "b-nic-gpu"],
    activeNodes: ["gpuA0", "nicA0", "leafA0", "nicB0", "gpuB0"],
    visibleNodes: ["gpuA0", "nicA0", "leafA0", "nicB0", "gpuB0"],
    edges: [
      { id: "a-gpu-nic", from: "gpuA0", to: "nicA0" },
      { id: "a-nic-leaf0", from: "nicA0", to: "leafA0" },
      { id: "leaf0-b-nic", from: "leafA0", to: "nicB0" },
      { id: "b-nic-gpu", from: "nicB0", to: "gpuB0" },
    ],
  },
  cross_rail: {
    label: "Different rail · same SU",
    title: "Cross-rail path traverses the spine layer",
    body: "GPU A0 and GPU B1 belong to different rails and therefore attach to different rail leaves inside SU A. In the H100 SuperPOD reference topology, inter-rail traffic traverses the spine fabric tier. The active graph is GPU A0 → NIC A0 → SU A Leaf 0 → spine → SU A Leaf 1 → NIC B1 → GPU B1. The spine is drawn outside the SU boundary because it is a shared fabric tier, not a node owned exclusively by SU A. There is no shortcut from Leaf 0 directly to the destination GPU.",
    activeEdges: ["a-gpu-nic", "a-nic-leaf0", "leaf0-spine", "spine-leaf1", "leaf1-b1-nic", "b1-nic-gpu"],
    activeNodes: ["gpuA0", "nicA0", "leafA0", "spine", "leafA1", "nicB1", "gpuB1"],
    visibleNodes: ["gpuA0", "nicA0", "leafA0", "spine", "leafA1", "nicB1", "gpuB1"],
    edges: [
      { id: "a-gpu-nic", from: "gpuA0", to: "nicA0" },
      { id: "a-nic-leaf0", from: "nicA0", to: "leafA0" },
      { id: "leaf0-spine", from: "leafA0", to: "spine" },
      { id: "spine-leaf1", from: "spine", to: "leafA1" },
      { id: "leaf1-b1-nic", from: "leafA1", to: "nicB1" },
      { id: "b1-nic-gpu", from: "nicB1", to: "gpuB1" },
    ],
  },
  cross_su: {
    label: "Same rail · different SUs",
    title: "Cross-scalable-unit path includes both rail leaves",
    body: "Endpoints in different scalable units attach to different physical Leaf 0 switches even when both are called rail 0. In the H100 SuperPOD reference topology, inter-SU traffic crosses the shared spine or applicable higher fabric tier: GPU A0 → NIC A0 → SU A Leaf 0 → spine → SU B Leaf 0 → NIC B0 → GPU B0. The spine lies outside both SU boundaries, and the destination leaf/NIC/GPU are mandatory rather than bypassed.",
    activeEdges: ["a-gpu-nic", "a-nic-leaf0", "leaf0-spine", "spine-leafb0", "leafb0-b-nic", "b-nic-gpu"],
    activeNodes: ["gpuA0", "nicA0", "leafA0", "spine", "leafB0", "nicB0", "gpuB0"],
    visibleNodes: ["gpuA0", "nicA0", "leafA0", "spine", "leafB0", "nicB0", "gpuB0"],
    edges: [
      { id: "a-gpu-nic", from: "gpuA0", to: "nicA0" },
      { id: "a-nic-leaf0", from: "nicA0", to: "leafA0" },
      { id: "leaf0-spine", from: "leafA0", to: "spine" },
      { id: "spine-leafb0", from: "spine", to: "leafB0" },
      { id: "leafb0-b-nic", from: "leafB0", to: "nicB0" },
      { id: "b-nic-gpu", from: "nicB0", to: "gpuB0" },
    ],
  },
}

function Diagram({ mode }: { mode: Mode }) {
  const current = modeInfo[mode]
  const positions = positionsForMode(mode)
  return (
    <svg viewBox="0 0 570 286" className="h-auto w-full" role="img" aria-label={`Rail topology graph: ${current.label}`} data-testid={`rail-topology-${mode}`}>
      {mode === "cross_su" ? (
        <g>
          <rect data-testid="su-a-boundary" x="18" y="48" width="292" height="220" rx="12" fill="#020617" stroke="#1e293b" />
          <text x="30" y="66" fill="#64748b" fontSize="9">Scalable unit A</text>
          <rect data-testid="su-b-boundary" x="426" y="48" width="126" height="220" rx="12" fill="#020617" stroke="#1e293b" />
          <text x="436" y="66" fill="#64748b" fontSize="9">Scalable unit B</text>
          <text x="330" y="116" fill="#64748b" fontSize="8">shared tier outside SU boundaries</text>
        </g>
      ) : (
        <g>
          <rect data-testid="su-a-boundary" x="18" y="48" width="292" height="220" rx="12" fill="#020617" stroke="#1e293b" />
          <text x="30" y="66" fill="#64748b" fontSize="9">Scalable unit A</text>
          {mode === "cross_rail" && <text x="330" y="116" fill="#64748b" fontSize="8">shared spine tier</text>}
        </g>
      )}
      {current.edges.map((edge) => edgeLine(positions, edge, current.activeEdges.includes(edge.id)))}
      {current.visibleNodes.map((id) => {
        const graphNode = positions[id]
        const active = current.activeNodes.includes(id)
        return (
          <g key={id} data-testid={`node-${id}`} data-active={active ? "true" : "false"} data-su={graphNode.su ?? "none"}>
            <rect x={graphNode.x} y={graphNode.y} width={graphNode.w} height={graphNode.h} rx={7}
              fill={active ? "#082f49" : "#0f172a"} stroke={active ? "#38bdf8" : "#334155"} strokeWidth={active ? 2 : 1} />
            <text x={graphNode.x + graphNode.w / 2} y={graphNode.y + graphNode.h / 2 - 2} textAnchor="middle" fill={active ? "#bae6fd" : "#94a3b8"} fontSize="9" fontWeight="700">{graphNode.label}</text>
            <text x={graphNode.x + graphNode.w / 2} y={graphNode.y + graphNode.h / 2 + 10} textAnchor="middle" fill={active ? "#7dd3fc" : "#64748b"} fontSize="7">{graphNode.sub}</text>
          </g>
        )
      })}
    </svg>
  )
}

export function RailTopologyViz() {
  const [mode, setMode] = useState<Mode>("same_su")
  const current = modeInfo[mode]
  return (
    <div data-testid="rail-topology-viz" className="my-8 rounded-2xl border border-white/10 bg-slate-900 p-5">
      <p className="mb-1 text-xs uppercase tracking-widest text-slate-500">Rail topology — explicit physical graph</p>
      <p className="mb-4 text-xs leading-5 text-slate-500">Simplified active-path illustration for the NVIDIA DGX H100 SuperPOD rail-optimized reference topology. Scalable-unit boundaries are architectural membership boundaries; the shared spine tier is deliberately outside them. The graph shows endpoint links and switch hops, not NCCL algorithm selection.</p>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Rail topology case">
        {(Object.keys(modeInfo) as Mode[]).map((id) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}
            className="rounded-xl px-3 py-2 text-xs"
            style={{ border: `1px solid ${mode === id ? "#38bdf8" : "#1e293b"}`, backgroundColor: mode === id ? "#082f49" : "#0f172a", color: mode === id ? "#bae6fd" : "#94a3b8" }}>
            {modeInfo[id].label}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="overflow-x-auto rounded-xl border border-white/10 bg-slate-950/70 p-3"><div className="min-w-[520px]"><Diagram mode={mode} /></div></div>
        <div className="rounded-xl border border-white/10 bg-slate-950/70 p-4">
          <h3 className="text-sm font-semibold text-sky-200">{current.title}</h3>
          <p className="mt-3 text-sm leading-7 text-slate-300">{current.body}</p>
          <p className="mt-3 text-xs leading-6 text-slate-500">Physical rail wiring and NCCL logical rings/trees are related but not identical. NCCL chooses communication channels and algorithms using topology discovery, collective type, message size, software configuration, and implementation version.</p>
        </div>
      </div>
    </div>
  )
}

export default RailTopologyViz
