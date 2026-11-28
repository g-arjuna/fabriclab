import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

const chapterPath = "/learn/ch0-hardware-foundations";
const reviewDir = "../../docs/review/ch0";

test.use({ hasTouch: true });

type BrowserHealth = { consoleErrors: string[]; pageErrors: string[]; assetFailures: string[] };
const browserHealth = new WeakMap<Page, BrowserHealth>();

test.beforeEach(({ page }) => {
  const health: BrowserHealth = { consoleErrors: [], pageErrors: [], assetFailures: [] };
  browserHealth.set(page, health);
  page.on("console", (message) => {
    if (message.type() === "error") health.consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => health.pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    if (["document", "script", "stylesheet", "image", "font"].includes(request.resourceType())) {
      health.assetFailures.push(`${request.url()} :: ${request.failure()?.errorText ?? "request failed"}`);
    }
  });
  page.on("response", (response) => {
    const type = response.request().resourceType();
    if (response.status() >= 400 && ["document", "script", "stylesheet", "image", "font"].includes(type)) {
      health.assetFailures.push(`${response.url()} :: HTTP ${response.status()}`);
    }
  });
});

function expectBrowserHealthy(page: Page) {
  const health = browserHealth.get(page);
  expect(health, "browser health monitor is registered").toBeTruthy();
  expect(health!.pageErrors).toEqual([]);
  expect(health!.consoleErrors).toEqual([]);
  expect(health!.assetFailures).toEqual([]);
}

async function openChapterPage(page: Page, pageNumber: number) {
  await page.goto(`${chapterPath}?page=${pageNumber}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("span").filter({ hasText: /^Part \d+ of \d+$/ }).first()).toBeVisible();
}

async function totalChapterPages(page: Page) {
  await openChapterPage(page, 0);
  const text = await page.locator("span").filter({ hasText: /^Part \d+ of \d+$/ }).first().innerText();
  return Number(text.match(/of (\d+)$/)?.[1] ?? "0");
}

async function shot(page: Page, name: string, testId?: string) {
  mkdirSync(reviewDir, { recursive: true });
  if (testId) await page.getByTestId(testId).screenshot({ path: `${reviewDir}/${name}.png` });
  else await page.screenshot({ path: `${reviewDir}/${name}.png`, fullPage: true });
}

async function expectNoOverflow(page: Page, width: number) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(metrics.scrollWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

async function expectWithinDocument(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${testId} should have a rendered box`).toBeTruthy();
  expect(box!.x, `${testId} left edge`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${testId} right edge`).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
}

async function clickPacketNext(page: Page, count = 1) {
  const viz = page.getByTestId("packet-drop-cost-viz");
  for (let index = 0; index < count; index += 1) {
    await viz.getByRole("button", { name: /^Next$/ }).click();
  }
}

async function expectPacketStates(page: Page, states: Record<string, string>) {
  for (const [psn, state] of Object.entries(states)) {
    await expect(page.getByTestId(`packet-psn-${psn}`)).toHaveAttribute("data-state", state);
  }
}

async function traverseScenario(page: Page, scenarioName: RegExp, scenarioId: string, stepCount: number) {
  await page.getByTestId("packet-drop-cost-viz").getByRole("button", { name: scenarioName }).click();
  for (let step = 0; step < stepCount; step += 1) {
    await expect(page.getByTestId(`packet-state-${scenarioId}-step-${step}`)).toBeVisible();
    if (step < stepCount - 1) await clickPacketNext(page);
  }
}

test("host data paths separate ordered staging, ordinary DMA, GPUDirect RDMA, and NVLink", async ({ page }) => {
  test.setTimeout(120_000);
  await openChapterPage(page, 1);
  const viz = page.getByTestId("host-hardware-path-viz");
  await expect(viz).toBeVisible();

  await expect(page.getByTestId("host-path-cpu")).toHaveAttribute("data-staging-stage", "1");
  await expect(page.getByTestId("host-edge-pcie-ram")).toHaveAttribute("data-payload", "true");
  await expect(page.getByTestId("host-edge-pcie-gpu0")).toHaveAttribute("data-payload", "false");
  await shot(page, "final-01-staging-stage-1-host-ram", "host-hardware-path-viz");

  await viz.getByRole("button", { name: /2\. Host RAM → PCIe\/I\/O → GPU HBM/ }).click();
  await expect(page.getByTestId("host-path-cpu")).toHaveAttribute("data-staging-stage", "2");
  await expect(page.getByTestId("host-edge-network-nic")).toHaveAttribute("data-payload", "false");
  await expect(page.getByTestId("host-edge-pcie-ram")).toHaveAttribute("data-payload", "true");
  await expect(page.getByTestId("host-edge-pcie-gpu0")).toHaveAttribute("data-payload", "true");
  await shot(page, "final-02-staging-stage-2-gpu-hbm", "host-hardware-path-viz");

  await page.getByRole("button", { name: /Ordinary NIC DMA/ }).click();
  await expect(page.getByTestId("host-edge-network-nic")).toHaveAttribute("data-payload", "true");
  await expect(page.getByTestId("host-edge-pcie-ram")).toHaveAttribute("data-payload", "true");
  await expect(page.getByTestId("host-edge-pcie-gpu0")).toHaveAttribute("data-payload", "false");

  await page.getByRole("button", { name: /GPUDirect RDMA/ }).click();
  await expect(page.getByTestId("host-edge-pcie-ram")).toHaveAttribute("data-payload", "false");
  await expect(page.getByTestId("host-edge-pcie-gpu0")).toHaveAttribute("data-payload", "true");
  await expect(page.getByTestId("host-edge-cpu-nic")).toHaveAttribute("data-control", "true");
  await shot(page, "final-03-gpudirect-rdma-pcie-peer-path", "host-hardware-path-viz");

  await page.getByRole("button", { name: /GPU-to-GPU NVLink/ }).click();
  await expect(page.getByTestId("host-edge-gpu0-nvlink")).toHaveAttribute("data-payload", "true");
  await expect(page.getByTestId("host-edge-nvlink-gpu1")).toHaveAttribute("data-payload", "true");
  const nvlinkBox = await page.getByTestId("host-node-nvlink").locator("rect").boundingBox();
  const gpu1Box = await page.getByTestId("host-node-gpu1").locator("rect").boundingBox();
  expect(nvlinkBox).toBeTruthy();
  expect(gpu1Box).toBeTruthy();
  const overlapX = Math.max(0, Math.min(nvlinkBox!.x + nvlinkBox!.width, gpu1Box!.x + gpu1Box!.width) - Math.max(nvlinkBox!.x, gpu1Box!.x));
  const overlapY = Math.max(0, Math.min(nvlinkBox!.y + nvlinkBox!.height, gpu1Box!.y + gpu1Box!.height) - Math.max(nvlinkBox!.y, gpu1Box!.y));
  expect(overlapX * overlapY, "NVLink and GPU 1 boxes must not overlap").toBe(0);
  await shot(page, "final-04-host-hardware-nvlink-geometry", "host-hardware-path-viz");
  expectBrowserHealthy(page);
});

test("ring AllReduce exposes computed intermediate reduce-scatter and all-gather rounds", async ({ page }) => {
  test.setTimeout(120_000);
  await openChapterPage(page, 2);
  await page.getByRole("button", { name: /Data parallelism/ }).click();
  const viz = page.getByTestId("training-parallelism-viz");

  await expect(page.getByTestId("ring-direction")).toContainText("Rank 0 → Rank 1 → Rank 2 → Rank 3 → Rank 0");
  await expect(page.getByTestId("ring-rank-0")).toHaveAttribute("data-stage", "partition");
  await expect(page.getByTestId("ring-rank-0-vector")).toContainText("[1,2,3,4]");

  await viz.getByRole("button", { name: "RS 1" }).click();
  await expect(page.getByTestId("ring-event-r0-r1")).toContainText("sends c0=1");
  await expect(page.getByTestId("ring-rank-0-held")).toContainText("c3=20");
  await viz.getByRole("button", { name: "RS 2" }).click();
  await expect(page.getByTestId("ring-event-r3-r0")).toContainText("sends c2=26");
  await expect(page.getByTestId("ring-rank-0-held")).toContainText("c2=29");
  await viz.getByRole("button", { name: "RS 3" }).click();
  await expect(page.getByTestId("ring-rank-0-held")).toContainText("c1=32");
  await expect(page.getByTestId("ring-rank-3-held")).toContainText("c0=28");
  await shot(page, "final-05-allreduce-reduce-scatter-round-3", "training-parallelism-viz");

  await viz.getByRole("button", { name: "AG 1" }).click();
  await expect(page.getByTestId("ring-event-r0-r1")).toContainText("stores a copy without summing again");
  await expect(page.getByTestId("ring-rank-1-held")).toContainText("c1=32");
  await viz.getByRole("button", { name: "AG 3" }).click();
  for (let rank = 0; rank < 4; rank += 1) {
    await expect(page.getByTestId(`ring-rank-${rank}-vector`)).toContainText("[28,32,36,40]");
  }
  await shot(page, "final-06-allreduce-all-gather-round-3", "training-parallelism-viz");

  await viz.getByRole("button", { name: "Previous round" }).click();
  await expect(page.getByTestId("ring-rank-0")).toHaveAttribute("data-stage", "ag-2");
  await expect(page.getByTestId("ring-rank-0-held")).toContainText("c3=40");
  await viz.getByRole("button", { name: "Next round" }).click();
  await expect(page.getByTestId("ring-rank-0")).toHaveAttribute("data-stage", "ag-3");
  expectBrowserHealthy(page);
});

test("NVLink comparison uses one direction convention at a time and truthful bar geometry", async ({ page }) => {
  test.setTimeout(120_000);
  await openChapterPage(page, 3);
  await page.getByRole("button", { name: "Bandwidth comparison" }).click();

  await expect(page.getByText(/^450 GB\/s$/).first()).toBeVisible();
  await expect(page.getByText(/^50 GB\/s$/).first()).toBeVisible();
  await expect(page.getByText(/^63 GB\/s$/).first()).toBeVisible();
  const nvWidth = await page.getByTestId("bandwidth-bar-450").evaluate((el) => el.style.width);
  const extWidth = await page.getByTestId("bandwidth-bar-50").evaluate((el) => el.style.width);
  expect(Number.parseFloat(extWidth) / Number.parseFloat(nvWidth)).toBeCloseTo(50 / 450, 2);

  await page.getByRole("button", { name: "Aggregate bidirectional" }).click();
  await expect(page.getByText(/^900 GB\/s$/).first()).toBeVisible();
  await expect(page.getByText(/^100 GB\/s$/).first()).toBeVisible();
  await expect(page.getByText(/^126 GB\/s$/).first()).toBeVisible();
  await expect(page.getByText(/^50 GB\/s$/)).toHaveCount(0);
  await shot(page, "final-07-direction-normalized-bandwidth", "nvlink-viz");
  await expect(page.getByText(/7\.2 TB\/s when the endpoint figures are summed/).first()).toBeVisible();
  await expect(page.getByText(/25\.6 Tb\/s|13\.6 Tb\/s/)).toHaveCount(0);
  expectBrowserHealthy(page);
});

test("RDMA and TCP packet scenarios traverse every execution state with acknowledgement state", async ({ page }) => {
  test.setTimeout(180_000);
  await openChapterPage(page, 5);
  const viz = page.getByTestId("packet-drop-cost-viz");
  await viz.getByRole("button", { name: /RDMA RC — Go-Back-N recoverable loss/ }).click();

  const expectedRecoverable = [
    { "101": "queued", "102": "queued", "103": "queued", "104": "queued" },
    { "101": "transmitted", "102": "transmitted", "103": "transmitted", "104": "transmitted" },
    { "101": "acknowledged", "102": "lost", "103": "transmitted", "104": "transmitted" },
    { "101": "acknowledged", "102": "lost", "103": "outOfOrder", "104": "outOfOrder" },
    { "101": "acknowledged", "102": "lost", "103": "outOfOrder", "104": "outOfOrder" },
    { "101": "acknowledged", "102": "retransmitting", "103": "retransmitting", "104": "retransmitting" },
    { "101": "acknowledged", "102": "accepted", "103": "accepted", "104": "accepted" },
    { "101": "acknowledged", "102": "acknowledged", "103": "acknowledged", "104": "acknowledged" },
    { "101": "complete", "102": "complete", "103": "complete", "104": "complete" },
  ];
  for (let step = 0; step < expectedRecoverable.length; step += 1) {
    await expect(page.getByTestId(`packet-state-recoverable-step-${step}`)).toBeVisible();
    await expectPacketStates(page, expectedRecoverable[step]);
    if (step === 3) {
      await expect(page.getByTestId("ack-next-expected")).toHaveText("102");
      await expect(page.getByTestId("ack-cumulative")).toHaveText("101");
      await expect(page.getByTestId("ack-outstanding")).toHaveText("102–104");
      await shot(page, "final-08-rdma-missing-and-out-of-order", "packet-drop-cost-viz");
    }
    if (step === 5) await shot(page, "final-09-rdma-gbn-retransmission-range", "packet-drop-cost-viz");
    if (step === 7) {
      await expect(page.getByTestId("ack-cumulative")).toHaveText("104");
      await expect(page.getByTestId("ack-outstanding")).toHaveText("none");
    }
    if (step < expectedRecoverable.length - 1) await clickPacketNext(page);
  }
  await expect(page.getByTestId("step-outcome")).toContainText("successful completion");
  await expect(page.getByTestId("transport-state")).toContainText("QP state: RTS");
  await shot(page, "final-10-rdma-successful-ack-completion", "packet-drop-cost-viz");
  await viz.getByRole("button", { name: /^Previous$/ }).click();
  await expect(page.getByTestId("packet-state-recoverable-step-7")).toBeVisible();
  await expectPacketStates(page, { "102": "acknowledged", "103": "acknowledged", "104": "acknowledged" });

  await traverseScenario(page, /RDMA RC — transport retry exhaustion/, "unrecoverable", 7);
  await viz.getByRole("button", { name: /RDMA RC — transport retry exhaustion/ }).click();
  await expect(page.getByTestId("packet-state-unrecoverable-step-0")).toBeVisible();
  await clickPacketNext(page, 4);
  await expect(page.getByTestId("transport-state")).toContainText("IBV_WC_RETRY_EXC_ERR");
  await expect(page.getByTestId("transport-state")).toContainText("QP state: ERR");
  await expect(page.getByTestId("ack-completion")).toContainText("generated");
  await shot(page, "final-11-rdma-retry-exhaustion-qp-error", "packet-drop-cost-viz");
  await clickPacketNext(page);
  await expect(page.getByTestId("ack-completion")).toContainText("observed");

  await traverseScenario(page, /TCP — segment loss and recovery/, "tcp", 5);
  await expect(page.getByTestId("step-outcome")).toContainText("ordered data after recovery");
  await traverseScenario(page, /Engineered lossless fabric/, "healthy", 5);
  await expect(page.getByTestId("step-outcome")).toContainText("without transport loss recovery");

  await viz.getByRole("button", { name: /RDMA RC — Go-Back-N recoverable loss/ }).click();
  await expect(page.getByTestId("packet-state-recoverable-step-0")).toBeVisible();
  await expectPacketStates(page, { "101": "queued", "102": "queued", "103": "queued", "104": "queued" });
  expectBrowserHealthy(page);
});

test("rail topology modes have correct membership, destination leaves, and spine boundaries", async ({ page }) => {
  test.setTimeout(120_000);
  await openChapterPage(page, 12);

  await page.getByRole("button", { name: /Same rail · same SU/ }).click();
  await expect(page.getByTestId("edge-a-gpu-nic")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("edge-leaf0-b-nic")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("node-nicB0")).toHaveAttribute("data-su", "A");
  await expect(page.getByTestId("node-gpuB0")).toHaveAttribute("data-su", "A");
  await expect(page.getByTestId("node-spine")).toHaveCount(0);
  await shot(page, "final-12-rail-same-rail-same-su", "rail-topology-viz");

  await page.getByRole("button", { name: /Different rail · same SU/ }).click();
  await expect(page.getByTestId("edge-leaf0-spine")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("edge-spine-leaf1")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("edge-leaf1-b1-nic")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("node-nicB1")).toHaveAttribute("data-su", "A");
  await expect(page.getByTestId("node-gpuB1")).toHaveAttribute("data-su", "A");
  await shot(page, "final-13-rail-cross-rail-same-su", "rail-topology-viz");

  await page.getByRole("button", { name: /Same rail · different SUs/ }).click();
  await expect(page.getByTestId("edge-spine-leafb0")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("edge-leafb0-b-nic")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("node-leafB0")).toHaveAttribute("data-su", "B");
  await expect(page.getByTestId("node-nicB0")).toHaveAttribute("data-su", "B");
  await expect(page.getByTestId("su-b-boundary")).toBeVisible();
  await expect(page.getByTestId("edge-leaf0-b-nic")).toHaveCount(0);

  const geometry = await page.evaluate(() => {
    const rect = (testid: string) => {
      const el = document.querySelector(`[data-testid="${testid}"]`);
      if (!el) return null;
      if (el instanceof SVGRectElement) return { x: el.x.baseVal.value, width: el.width.baseVal.value };
      const child = el.querySelector("rect");
      return child ? { x: child.x.baseVal.value, width: child.width.baseVal.value } : null;
    };
    return { suA: rect("su-a-boundary"), suB: rect("su-b-boundary"), spine: rect("node-spine") };
  });
  expect(geometry.suA).toBeTruthy();
  expect(geometry.suB).toBeTruthy();
  expect(geometry.spine).toBeTruthy();
  expect(geometry.spine!.x).toBeGreaterThanOrEqual(geometry.suA!.x + geometry.suA!.width);
  expect(geometry.spine!.x + geometry.spine!.width).toBeLessThanOrEqual(geometry.suB!.x);
  await shot(page, "final-14-rail-cross-su-spine-outside-boundaries", "rail-topology-viz");
  expectBrowserHealthy(page);
});

test("fabric roles expose four distinct compute, storage, in-band, and out-of-band mappings", async ({ page }) => {
  test.setTimeout(120_000);
  await openChapterPage(page, 11);
  const roles = [
    { name: /Compute fabric/, evidence: /Eight single-port ConnectX-7 compute adapters/ },
    { name: /Storage fabric/, evidence: /Slot1 P1 and Slot2 P1/ },
    { name: /In-band management/, evidence: /Slot1 P2 and Slot2 P2/ },
    { name: /Out-of-band management/, evidence: /Dedicated 1GbE RJ45 BMC/ },
  ];
  for (const role of roles) {
    const button = page.getByRole("button", { name: role.name }).first();
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(role.evidence).first()).toBeVisible();
  }
  await shot(page, "final-15-four-functional-fabric-roles", "full-wiring-viz");
  expectBrowserHealthy(page);
});

test("ECMP conserves offered load in every mode and flowlet timing demonstrates arrival order", async ({ page }) => {
  test.setTimeout(160_000);
  await openChapterPage(page, 7);

  const scenarios = [
    { name: /Static ECMP collision/, carried: "1,000 Gb/s", excess: "200 Gb/s" },
    { name: /Eligible-path redistribution/, carried: "1,200 Gb/s", excess: "0 Gb/s" },
    { name: /Spectrum-X illustrative distribution/, carried: "1,200 Gb/s", excess: "0 Gb/s" },
  ];
  for (const scenario of scenarios) {
    await page.getByRole("button", { name: scenario.name }).click();
    await expect(page.getByTestId("ecmp-offered-load")).toContainText("1,200 Gb/s");
    await expect(page.getByTestId("ecmp-total-capacity")).toContainText("1,600 Gb/s");
    await expect(page.getByTestId("ecmp-carried-capacity")).toContainText(scenario.carried);
    await expect(page.getByTestId("ecmp-excess-offered")).toContainText(scenario.excess);
    const uplinks = await page.locator('[data-testid^="ecmp-uplink-"]').evaluateAll((nodes) => nodes.map((node) => ({
      capacity: Number((node as HTMLElement).dataset.capacityGbps),
      carried: Number((node as HTMLElement).dataset.carriedGbps),
      excess: Number((node as HTMLElement).dataset.excessGbps),
    })));
    expect(uplinks).toHaveLength(4);
    let carriedTotal = 0;
    let excessTotal = 0;
    for (const uplink of uplinks) {
      expect(uplink.carried).toBeGreaterThanOrEqual(0);
      expect(uplink.carried).toBeLessThanOrEqual(uplink.capacity);
      carriedTotal += uplink.carried;
      excessTotal += uplink.excess;
    }
    expect(carriedTotal + excessTotal, "total offered = total carried + total excess").toBe(1200);
  }
  await shot(page, "final-16-ecmp-conserved-offered-traffic", "ecmp-viz");

  await openChapterPage(page, 5);
  const flowviz = page.getByTestId("flowlet-viz");
  await flowviz.getByRole("button", { name: "Static ECMP" }).click();
  await expect(page.getByTestId("flowlet-packet-A4")).toHaveAttribute("data-path", "spine-1");
  await expect(page.getByTestId("flowlet-arrival-order")).toContainText("A3@60µs → A4@98µs");

  await flowviz.getByRole("button", { name: "Sufficient flowlet gap" }).click();
  await expect(page.getByTestId("flowlet-timeline-sufficient")).toBeVisible();
  await expect(page.getByTestId("flowlet-packet-A4")).toHaveAttribute("data-path", "spine-3");
  await expect(page.getByTestId("flowlet-packet-A3")).toHaveAttribute("data-arrival-us", "60");
  await expect(page.getByTestId("flowlet-packet-A4")).toHaveAttribute("data-arrival-us", "73");
  await expect(page.getByTestId("flowlet-gap-marker")).toHaveAttribute("data-gap-us", "38");
  await expect(page.getByTestId("flowlet-arrival-order")).toContainText("A3@60µs → A4@73µs");
  expect(await page.getByTestId("flowlet-util-spine-2").evaluate((el) => el.style.width)).toBe("12%");
  expect(await page.getByTestId("flowlet-util-spine-2").getAttribute("data-width-pct")).toBe("12");
  await shot(page, "final-17-flowlet-sufficient-arrival-order", "flowlet-viz");

  await flowviz.getByRole("button", { name: "Insufficient gap" }).click();
  await expect(page.getByTestId("flowlet-packet-A3")).toHaveAttribute("data-arrival-us", "60");
  await expect(page.getByTestId("flowlet-packet-A4")).toHaveAttribute("data-arrival-us", "42");
  await expect(page.getByTestId("flowlet-packet-A4")).toHaveAttribute("data-state", "reordered");
  await expect(page.getByTestId("flowlet-gap-marker")).toHaveAttribute("data-gap-us", "7");
  await expect(page.getByTestId("flowlet-arrival-order")).toContainText("A1@40µs → A4@42µs → A2@50µs → A5@52µs → A3@60µs");
  await expect(page.getByText(/unsafe or hypothetical mid-burst path change/).first()).toBeVisible();
  await shot(page, "final-18-flowlet-insufficient-reordering", "flowlet-viz");
  expectBrowserHealthy(page);
});

test("checkpoint calculator recalculates distinct blocking and lost-progress costs when controls change", async ({ page }) => {
  test.setTimeout(120_000);
  await openChapterPage(page, 10);
  await expect(page.getByTestId("checkpoint-result-estimated-checkpoint-size")).toContainText("140.0 GB");
  await expect(page.getByTestId("checkpoint-result-idealized-transfer-duration")).toContainText("1.40 seconds");
  await expect(page.getByTestId("checkpoint-result-worst-case-lost-useful-work")).toContainText("16,000 GPU-hours");

  await page.getByRole("button", { name: /FP32 · 4 bytes\/param/ }).click();
  await expect(page.getByTestId("checkpoint-result-estimated-checkpoint-size")).toContainText("280.0 GB");
  await page.getByTestId("checkpoint-multiplier").fill("2");
  await expect(page.getByTestId("checkpoint-result-estimated-checkpoint-size")).toContainText("560.0 GB");
  await page.getByTestId("checkpoint-bandwidth").fill("400");
  await expect(page.getByTestId("checkpoint-result-idealized-transfer-duration")).toContainText("11.20 seconds");
  await page.getByTestId("checkpoint-gpus").fill("15872");
  await expect(page.getByTestId("checkpoint-result-worst-case-lost-useful-work")).toContainText("7,936 GPU-hours");
  await page.getByTestId("checkpoint-interval").fill("60");
  await expect(page.getByTestId("checkpoint-result-worst-case-lost-useful-work")).toContainText("15,872 GPU-hours");
  await page.getByTestId("checkpoint-cost").fill("10");
  await expect(page.getByTestId("checkpoint-result-worst-case-financial-cost")).toContainText("$158.7K");
  await expect(page.getByTestId("checkpoint-result-blocking-financial-cost")).toBeVisible();
  await shot(page, "final-19-checkpoint-after-input-change", "checkpoint-cost-viz");
  expectBrowserHealthy(page);
});

test("every chapter page avoids document-level horizontal overflow at six responsive widths", async ({ page }) => {
  test.setTimeout(360_000);
  const total = await totalChapterPages(page);
  const widths = [320, 360, 390, 430, 768, 1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 600 ? 760 : 900 });
    for (let pageIndex = 0; pageIndex < total; pageIndex += 1) {
      await openChapterPage(page, pageIndex);
      await expectNoOverflow(page, width);
    }
  }

  await page.setViewportSize({ width: 320, height: 760 });
  const visualPages = [
    { index: 1, ids: ["host-hardware-path-viz"] },
    { index: 2, ids: ["training-parallelism-viz"] },
    { index: 5, ids: ["packet-drop-cost-viz", "flowlet-viz"] },
    { index: 10, ids: ["checkpoint-cost-viz"] },
    { index: 11, ids: ["full-wiring-viz"] },
    { index: 12, ids: ["rail-topology-viz"] },
  ];
  for (const item of visualPages) {
    await openChapterPage(page, item.index);
    for (const id of item.ids) await expectWithinDocument(page, id);
  }
  await shot(page, "final-20-mobile-320-complex-visualizations");
  expectBrowserHealthy(page);
});

async function selectDevice(page: Page, pattern: RegExp) {
  await page.getByRole("button", { name: pattern }).click();
  await expect(page.locator(".xterm:visible").first()).toBeVisible();
}

async function typeCommand(page: Page, command: string) {
  await page.locator(".xterm:visible").first().click();
  await page.keyboard.type(command, { delay: 2 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".xterm-rows").last()).toBeVisible();
}

test("representative learner journey navigates the chapter, completes Lab 0, and returns", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openChapterPage(page, 0);
  await page.getByRole("link", { name: /Next/ }).first().click();
  await expect(page.locator("span").filter({ hasText: /^Part 2 of \d+$/ }).first()).toBeVisible();
  await page.getByRole("link", { name: /Previous/ }).first().click();
  await expect(page.locator("span").filter({ hasText: /^Part 1 of \d+$/ }).first()).toBeVisible();

  await page.locator('a[href="/learn/ch0-hardware-foundations?page=5"]').first().click();
  await expect(page.locator("span").filter({ hasText: /^Part 6 of \d+$/ }).first()).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("span").filter({ hasText: /^Part 6 of \d+$/ }).first()).toBeVisible();

  const total = await totalChapterPages(page);
  await openChapterPage(page, total - 1);
  await expect(page.getByText(/100% complete/).first()).toBeVisible();
  await page.getByRole("link", { name: /Open the lab environment/ }).click();
  await expect(page.getByRole("heading", { name: "Identify the failed rail" })).toBeVisible();
  await page.waitForSelector(".xterm:visible", { timeout: 15_000 });

  await typeCommand(page, "show rail topology");
  await selectDevice(page, /DGX H100 Node A/);
  await typeCommand(page, "rdma link show");
  await typeCommand(page, "ip link show dev eth3");
  await selectDevice(page, /Leaf Switch Rail 3/);
  await typeCommand(page, "nv show interface swp5 link");
  await expect(page.getByText("Lab complete", { exact: false }).first()).toBeVisible({ timeout: 10_000 });
  await shot(page, "final-21-lab0-completion-evidence");

  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page.locator("span").filter({ hasText: new RegExp(`^Part ${total} of ${total}$`) }).first()).toBeVisible();
  await expect(page.getByText(/100% complete/).first()).toBeVisible();
  expectBrowserHealthy(page);
});
