export type RingChunkEvent = {
  from: number
  to: number
  chunk: number
  value: number
  operation: "reduce" | "copy"
}

export type RingExampleStep = {
  id: string
  phase: "partition" | "reduce-scatter" | "all-gather" | "final"
  round: number
  label: string
  events: RingChunkEvent[]
  held: Record<number, number>[]
}

export const ringInputVectors = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
] as const

function cloneHeld(held: Record<number, number>[]) {
  return held.map((entry) => ({ ...entry }))
}

function positiveMod(value: number, modulus: number) {
  return ((value % modulus) + modulus) % modulus
}

export function computeRingAllReduceSteps(): RingExampleStep[] {
  const n = ringInputVectors.length
  const steps: RingExampleStep[] = [{
    id: "partition",
    phase: "partition",
    round: 0,
    label: "initial partitioned input",
    events: [],
    held: ringInputVectors.map((vector) => Object.fromEntries(vector.map((value, chunk) => [chunk, value]))),
  }]

  const reduceHeld: Record<number, number>[] = ringInputVectors.map((vector) => Object.fromEntries(vector.map((value, chunk) => [chunk, value])))
  for (let round = 0; round < n - 1; round += 1) {
    const sends: Array<{ from: number; to: number; chunk: number; value: number }> = []
    for (let rank = 0; rank < n; rank += 1) {
      const chunk = positiveMod(rank - round, n)
      const value = reduceHeld[rank][chunk]
      if (value === undefined) throw new Error(`ring schedule selected missing chunk c${chunk} at rank ${rank}`)
      delete reduceHeld[rank][chunk]
      sends.push({ from: rank, to: (rank + 1) % n, chunk, value })
    }
    const events: RingChunkEvent[] = sends.map((send) => ({ ...send, operation: "reduce" as const }))
    for (const send of sends) {
      reduceHeld[send.to][send.chunk] = (reduceHeld[send.to][send.chunk] ?? 0) + send.value
    }
    steps.push({
      id: `rs-${round + 1}`,
      phase: "reduce-scatter",
      round: round + 1,
      label: `reduce-scatter round ${round + 1}`,
      events,
      held: cloneHeld(reduceHeld),
    })
  }

  const gatherHeld = cloneHeld(reduceHeld)
  for (let round = 0; round < n - 1; round += 1) {
    const events: RingChunkEvent[] = []
    for (let rank = 0; rank < n; rank += 1) {
      const chunk = positiveMod(rank + 1 - round, n)
      const value = gatherHeld[rank][chunk]
      if (value === undefined) throw new Error(`all-gather schedule selected missing chunk c${chunk} at rank ${rank}`)
      events.push({ from: rank, to: (rank + 1) % n, chunk, value, operation: "copy" })
    }
    for (const event of events) {
      gatherHeld[event.to][event.chunk] = event.value
    }
    steps.push({
      id: `ag-${round + 1}`,
      phase: "all-gather",
      round: round + 1,
      label: `all-gather round ${round + 1}`,
      events,
      held: cloneHeld(gatherHeld),
    })
  }

  steps.push({
    id: "final",
    phase: "final",
    round: 0,
    label: "final replicated result",
    events: [],
    held: cloneHeld(gatherHeld),
  })
  return steps
}

export function reducedChunkValues() {
  return ringInputVectors[0].map((_, chunk) => ringInputVectors.reduce((sum, vector) => sum + vector[chunk], 0))
}

export function formatHeldChunks(held: Record<number, number>) {
  return [0, 1, 2, 3].map((chunk) => held[chunk] === undefined ? `c${chunk}=—` : `c${chunk}=${held[chunk]}`).join(" ")
}

export function formatVector(held: Record<number, number>) {
  return `[${[0, 1, 2, 3].map((chunk) => held[chunk] ?? "—").join(",")}]`
}
