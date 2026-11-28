# Chapter 0 maintainer learner walkthrough

Use this checklist against the intended preview deployment after the branch deployment is verified. Record each item as PASS, FAIL, or NOT OBSERVED. Automated tests are supporting evidence only; they do not prove learner comprehension.

## How to run the walkthrough

1. Open the feature deployment in a normal desktop browser and sign in with the authorized learner/test account.
2. Enter `/learn/ch0-hardware-foundations`.
3. Use the chapter navigation rather than editing URLs except where the checklist asks for a refresh.
4. Repeat selected visualization checks at a narrow mobile width (approximately 360–390 px).
5. Capture screenshots or browser-console evidence for failures. Do not capture tokens, cookies, or credentials.

## Section checklist

| # | Chapter section / visualization | Interaction | Expected behavior and learner point | Result / notes |
|---|---|---|---|---|
| 1 | Host components: CPU, RAM, GPU, HBM, PCIe | Read the host hardware section and inspect the labels. | CPU orchestrates, RAM is host memory, GPU computes in HBM, PCIe connects devices; PCIe rates are direction-normalized and decimal units are used. | |
| 2 | Host data paths | Select ordinary NIC DMA, host-memory staging stages 1 and 2, GPUDirect RDMA, and NVLink. | Ordinary NIC DMA is distinct; staging is ordered network→RAM then RAM→GPU HBM, not simultaneous branching; GPUDirect RDMA avoids intermediate host-RAM staging while still using a supported PCIe/NVLink path. | |
| 3 | Scale-up versus scale-out | Compare the explanatory text and diagrams. | Scale-up is intra-node high-bandwidth accelerator connectivity; scale-out is inter-node fabric communication. The boundaries should not be conflated. | |
| 4 | Replicated and sharded training | Select replicated data parallelism and FSDP/ZeRO material. | Replicated ranks hold model replicas and synchronize gradients; sharded variants partition selected state. Tensor/pipeline/expert parallelism are distinct mechanisms. | |
| 5 | Four-rank AllReduce | Step through all reduce-scatter and all-gather rounds backward and forward. | Ring direction is consistent (`0→1→2→3→0`); each round identifies the chunk sent and reduced/distributed state; final ranks all hold `[28,32,36,40]`. Ring traffic is not every GPU sending the whole tensor to every other GPU. | |
| 6 | Direction-normalized bandwidth comparisons | Inspect the NVLink, PCIe, Ethernet/InfiniBand comparison. | Bits/bytes and one-direction/bidirectional metrics are explicitly normalized. H100 900 GB/s bidirectional does not imply an 18:1 advantage over a 400G full-duplex link. | |
| 7 | AMD versus NVIDIA interconnect metrics | Inspect the AMD comparison text. | NVIDIA and AMD metrics use clearly scoped interconnect definitions; AMD peer-link aggregate metrics are not represented as directly interchangeable with NVIDIA NVLink system metrics. | |
| 8 | TCP and RDMA recovery | Step through TCP, healthy RDMA, recoverable RDMA, and retry-exhaustion scenarios. | TCP uses byte ranges; RDMA uses PSNs. Recoverable RC example is Go-Back-N: 103/104 can arrive but are not transport-accepted past the missing PSN 102; 102–104 retransmit; acknowledgements advance before completion. Retry exhaustion produces `IBV_WC_RETRY_EXC_ERR` and QP ERR without implying software polling causes the transition. | |
| 9 | Flow hashing and flowlet routing | Exercise static ECMP, sufficient-gap, and insufficient-gap modes. | Static hash collisions create persistent imbalance. Flowlet timing shows transmission and arrival times; in the insufficient example A4 arrives before A3. A threshold is deployment-appropriate, not universally safe. ECMP conservation is clear. | |
| 10 | InfiniBand and RoCEv2 congestion behavior | Read the congestion sections. | Lossless goals, PFC/ECN/DCQCN, congestion spreading, and implementation-specific behavior are distinguished without claiming immunity from all loss or failure. | |
| 11 | NIC, HCA, and DPU responsibilities | Inspect the adapter explanations and ConnectX modes. | NIC/HCA/DPU responsibilities are separated; offloads do not mean the host CPU disappears from orchestration; ConnectX mode descriptions match the stated scope. | |
| 12 | DGX H100 hardware anatomy | Inspect the inventory and port material. | Compute adapters, storage/in-band adapters, host management, BMC, NVSwitch, and storage roles are not conflated. Slot and port claims match the chapter text. | |
| 13 | Checkpoint calculator | Change precision, model size, bandwidth, interval, node count, and cost inputs. | Decimal arithmetic updates immediately. `70B × 2 bytes = 140 GB` is BF16 weights only, not automatically a full training checkpoint. GPU-hour cost is dimensional: GPU count × seconds / 3600 × cost rate. | |
| 14 | Rail topology | Select same-rail same-SU, cross-rail same-SU, and cross-SU modes. | Same-SU endpoints remain in SU A as applicable; cross-SU endpoints are in separate SUs; the shared spine is outside both SU boxes; selected paths end at the correct destination NIC and GPU. No physically impossible shortcut is implied. | |
| 15 | Four functional fabric roles | Inspect the fabric-role visualization. | Compute, storage, in-band management, and out-of-band management are distinct roles. Separation can reduce contention and improve operational isolation but does not eliminate every shared dependency. | |
| 16 | ConnectX-7 modes | Inspect mode descriptions. | InfiniBand/Ethernet/VPI and crypto/security-offload claims are scoped to the selected representative platform rather than universal capabilities. | |
| 17 | Lab 0 fault isolation | Enter Lab 0 from the chapter. Run inventory, host RDMA/link diagnostics, statistics, and NVUE interface evidence in at least two valid orders. | Completion requires independent evidence categories referring to Rail 3: inventory mapping, RDMA state, current host link/carrier evidence, and switch-side protodown/linkflap evidence. Switch-first and inventory-first legitimate workflows can both complete. Wrong/healthy interfaces and unrelated commands do not complete the lab. | |
| 18 | Navigation and progress | Move forward, backward, use the outline, refresh a middle page, complete Lab 0, and return using supported navigation. | Navigation does not lose rendering state or produce hydration errors; refresh restores the correct page; progress behavior is consistent with the existing product semantics. | |

## Narrow-width checks

At 360–390 px, inspect at least these visualizations:

- Host hardware paths.
- Four-rank AllReduce.
- Packet recovery.
- Rail topology.
- Flowlets.
- Full wiring.
- Checkpoint calculator.

Expected result: no document-level horizontal scrolling caused by page overflow. If a visualization intentionally scrolls internally, that scrolling must be bounded, visible, and not make labels unreadable. Record any clipped content separately from document overflow.

## Comprehension checks

Ask these as learner-understanding prompts; they are not automated pass/fail assertions.

1. Why does an H100's 900 GB/s NVLink specification not imply an 18:1 advantage over a 400G full-duplex connection?
   - Expected understanding: 900 GB/s is aggregate bidirectional; 400G is 50 GB/s per direction and 100 GB/s full-duplex aggregate, giving a 9:1 nominal comparison before overhead and workload qualifications.
2. Why does one missing RDMA packet not necessarily put a QP into ERR?
   - Expected understanding: ordered reliable transport can recover through retransmission; ERR follows unrecoverable transport failure such as retry exhaustion, not every loss event.
3. Why does a failed rail not predict a fixed percentage reduction in training throughput?
   - Expected understanding: impact depends on topology, job placement, collective algorithm, replication/sharding, fault handling, and whether traffic can be rerouted or the job degrades/stops.
4. Why does GPUDirect RDMA avoid host-memory staging without necessarily bypassing PCIe?
   - Expected understanding: supported peer access can move data between NIC and GPU memory without staging in system RAM, but the path may still traverse PCIe/NVLink platform interconnect.
5. Why can same-rail communication cross the spine in a multi-SU cluster?
   - Expected understanding: same-rail one-hop behavior applies within a scalable unit; endpoints in different scalable units require the spine tier even when they use the same rail index.
6. Why is 140 GB not necessarily a complete 70B training checkpoint?
   - Expected understanding: `70B × 2 bytes` is BF16 model weights only; checkpoints may include optimizer state, gradients, master weights, metadata, or replication, and distributed checkpointing often shards writes.

## Maintainer outcome

- **PASS for walkthrough readiness** only if every required row is PASS or has an explicitly accepted explanation.
- **FAIL** if any mechanism contradicts the chapter's corrected explanation.
- **Do not use this checklist to authorize a merge.** Maintainer acceptance remains a separate explicit decision.
