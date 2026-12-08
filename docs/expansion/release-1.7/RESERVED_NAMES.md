# Names reserved for future systems

Owner decision 2026-12-08 (`../DECISIONS.md`, R2-D9): a research technology is named for what it does
today. Release 1.2 shipped 98 "stand-in" technologies written for systems the game does not have yet
(space and orbit, megaprojects, the planetary network, a robot workforce, agents that run things,
self-running laboratories). Each was given a real but smaller effect on an existing system and is now
named for that effect. The original names are kept here for the systems they were written for: orbital
compute and the other space ideas are wanted as real mechanics later.

Use this file as the checklist when one of those systems is built: give the retired name to the new
mechanic (a new technology, building or project), not back to the row below, which keeps its id, its
save-compatible effect and its current name. Ids, prerequisites, fees, work, effects and gates did not
change; no save stores a technology name.

"Written for" gives the system, the release the Expansion 1.2 mapping planned for it, and the original
proposed effect from `../release-1.2/content/mapping.csv` (Standalone names and effects; that generated
file was left unchanged). The release 1.5 specification (`../release-1.5/content/planetary.ts` and
`planetary-research.ts`) already designs several of these systems under these names: the orbital compute
array (`PLN8`), the continental power backbone, the world science complex, the orbital logistics ring and
the orbital solar collector. Space itself is release 1.7 (`SPEC.md`, `content/space.ts`).

## Stand-ins renamed (90)

| Technology | Era | Retired name | Written for | Today: new name and effect |
|---|---|---|---|---|
| `autonomy-agent2` | 2 | Hierarchical task graphs | Agent sandboxes: agents that plan and run tasks — planned 1.3: inert until 1.3 (sandboxes): agent planning +2 | Step-level answer checks: Adaptive designs gain 1 point of verified completion. |
| `autonomy-agent3` | 3 | Multi-agent coordination | Agent sandboxes: agents that plan and run tasks — planned 1.3: inert until 1.3 (sandboxes): agent planning +3 | Self-consistency voting: Adaptive designs gain 1 point of verified completion. |
| `autonomy-agent4` | 4 | Verified action selection | Agent sandboxes: agents that plan and run tasks — planned 1.5: inert until 1.3 (sandboxes): agent planning +3 | Process reward scoring: Adaptive designs gain 1 point of verified completion. |
| `autonomy-agent5` | 5 | Distributed planning teams | Agent sandboxes: agents that plan and run tasks — planned 1.5: inert until 1.3 (sandboxes): agent planning +3 | Verifier-ranked sampling: Adaptive designs gain 1 point of verified completion. |
| `autonomy-agent6` | 6 | Planetary task scheduling | Agent sandboxes: agents that plan and run tasks — planned 1.5: inert until 1.3 (sandboxes): agent planning +4 | Formal answer certificates: Adaptive designs gain 1 point of verified completion. |
| `autonomy-agent7` | 7 | Scientific council architectures | Agent sandboxes: agents that plan and run tasks — planned 1.7: inert until 1.3 (sandboxes): agent planning +4 | Ensemble verifier panels: Adaptive designs gain 1 point of verified completion. |
| `autonomy-control2` | 2 | Permission-aware execution | Agent sandboxes: control of acting agents — planned 1.3: inert until 1.3 (sandboxes): agent control +2 | Output policy filters: Your products cause 4% fewer public incidents. |
| `autonomy-control3` | 3 | Independent action review | Agent sandboxes: control of acting agents — planned 1.3: inert until 1.3 (sandboxes): agent control +3 | Staged rollout gates: Your products cause 5% fewer public incidents. |
| `autonomy-control4` | 4 | Fault containment checks | Agent sandboxes: control of acting agents — planned 1.5: inert until 1.3 (sandboxes): agent control +3 | Incident triage playbooks: Your products cause 5% fewer public incidents. |
| `autonomy-control5` | 5 | Long-duration oversight | Agent sandboxes: control of acting agents — planned 1.5: inert until 1.3 (sandboxes): agent control +3 | Abuse pattern monitoring: Your products cause 5% fewer public incidents. |
| `autonomy-control6` | 6 | Distributed authorization checks | Agent sandboxes: control of acting agents — planned 1.5: inert until 1.3 (sandboxes): agent control +4 | Red-team release reviews: Your products cause 6% fewer public incidents. |
| `autonomy-control7` | 7 | Frontier control verification | Agent sandboxes: control of acting agents — planned 1.7: inert until 1.3 (sandboxes): agent control +4 | Continuous safety evaluation: Your products cause 6% fewer public incidents. |
| `autonomy-improve2` | 2 | Evidence-guided adaptation | Self-improvement loops — planned 1.3: inert until 1.3 (sandboxes): self-improvement work budget x0.95 | Learning-rate schedule tuning: New training projects get 2% more compute efficiency. |
| `autonomy-improve3` | 3 | Supervised improvement loops | Self-improvement loops — planned 1.3: inert until 1.3 (sandboxes): self-improvement work budget x0.94 | Gradient noise scaling: New training projects get 2% more compute efficiency. |
| `autonomy-improve4` | 4 | Verified curriculum proposals | Self-improvement loops — planned 1.5: inert until 1.3 (sandboxes): self-improvement work budget x0.93 | Curriculum data ordering: New training projects get 3% more compute efficiency. |
| `autonomy-improve5` | 5 | Multi-domain model revision | Self-improvement loops — planned 1.5: inert until 1.3 (sandboxes): self-improvement work budget x0.92 | Mixed-precision training recipes: New training projects get 3% more compute efficiency. |
| `autonomy-improve6` | 6 | Distributed continual learning | Self-improvement loops — planned 1.5: inert until 1.3 (sandboxes): self-improvement work budget x0.91 | Loss-spike recovery: New training projects get 3% more compute efficiency. |
| `autonomy-improve7` | 7 | Long-horizon refinement | Self-improvement loops — planned 1.7: inert until 1.3 (sandboxes): self-improvement work budget x0.9 | Hyperparameter transfer rules: New training projects get 3% more compute efficiency. |
| `autonomy-lab2` | 2 | Experiment task decomposition | Self-running laboratories (sandbox task work) — planned 1.3: inert until 1.3 (sandboxes): sandbox task work x0.94 | Trial protocol templates: Technology trials started later need 6% less compute and staff. |
| `autonomy-lab3` | 3 | Scientific hypothesis queues | Self-running laboratories (sandbox task work) — planned 1.3: inert until 1.3 (sandboxes): sandbox task work x0.93 | Shared trial baselines: Technology trials started later need 7% less compute and staff. |
| `autonomy-lab4` | 4 | Replicated agent experiments | Self-running laboratories (sandbox task work) — planned 1.5: inert until 1.3 (sandboxes): sandbox task work x0.92 | Batched trial runs: Technology trials started later need 8% less compute and staff. |
| `autonomy-lab5` | 5 | Parallel laboratory coordination | Self-running laboratories (sandbox task work) — planned 1.5: inert until 1.3 (sandboxes): sandbox task work x0.91 | Trial checkpoint reuse: Technology trials started later need 9% less compute and staff. |
| `autonomy-lab6` | 6 | Distributed experimental teams | Self-running laboratories (sandbox task work) — planned 1.5: inert until 1.3 (sandboxes): sandbox task work x0.9 | Adaptive trial stopping: Technology trials started later need 10% less compute and staff. |
| `autonomy-lab7` | 7 | Frontier scientific collaboration | Self-running laboratories (sandbox task work) — planned 1.7: inert until 1.3 (sandboxes): sandbox task work x0.89 | Sequential trial designs: Technology trials started later need 11% less compute and staff. |
| `autonomy-robot5` | 5 | Autonomous factory inspection | Robot workforce — planned 1.5: inert until 1.3: robot throughput +0.05 | Automated material handling: Owned fabrication lines complete 5% more work each week. |
| `autonomy-robot6` | 6 | Orbital robotic servicing | Robot workforce — planned 1.5: inert until 1.3: robot throughput +0.055 | Robotic tool changeover: Owned fabrication lines complete 5.5% more work each week. |
| `autonomy-robot7` | 7 | Stellar maintenance simulation | Robot workforce — planned 1.7: inert until 1.3: robot throughput +0.06 | Fab line simulation: Owned fabrication lines complete 6% more work each week. |
| `autonomy-world2` | 2 | Environment state estimation | Agent sandboxes: simulated worlds that produce datasets — planned 1.3: inert until 1.3 (sandboxes): sandbox-derived dataset quality +2 | Multimodal sample screening: Multimodal datasets bought later gain 1 point of quality, up to 98. |
| `autonomy-world3` | 3 | Counterfactual simulation | Agent sandboxes: simulated worlds that produce datasets — planned 1.3: inert until 1.3 (sandboxes): sandbox-derived dataset quality +2 | Cross-modal label audits: Multimodal datasets bought later gain 1 point of quality, up to 98. |
| `autonomy-world4` | 4 | Instrument world models | Agent sandboxes: simulated worlds that produce datasets — planned 1.5: inert until 1.3 (sandboxes): sandbox-derived dataset quality +2 | Sensor calibration records: Multimodal datasets bought later gain 1 point of quality, up to 98. |
| `autonomy-world5` | 5 | Embodied digital twins | Agent sandboxes: simulated worlds that produce datasets — planned 1.5: inert until 1.3 (sandboxes): sandbox-derived dataset quality +3 | Vendor capture standards: Multimodal datasets bought later gain 1 point of quality, up to 98. |
| `autonomy-world6` | 6 | Planetary environment models | Agent sandboxes: simulated worlds that produce datasets — planned 1.5: inert until 1.3 (sandboxes): sandbox-derived dataset quality +3 | Provenance-tracked capture: Multimodal datasets bought later gain 1 point of quality, up to 98. |
| `autonomy-world7` | 7 | Speculative stellar simulation | Agent sandboxes: simulated worlds that produce datasets — planned 1.7: inert until 1.3 (sandboxes): sandbox-derived dataset quality +3 | Consensus annotation review: Multimodal datasets bought later gain 1 point of quality, up to 98. |
| `industrial-systems4` | 4 | Optical facility integration | Industrial campus and fab automation — planned 1.5: inert until 1.3: campus operating cost x0.96 | Facility power metering: Owned sites and fabs use 4% less electricity. |
| `industrial-systems5` | 5 | Autonomous facility maintenance | Industrial campus and fab automation — planned 1.5: inert until 1.3: campus operating cost x0.93 | Variable-speed drive retrofits: Owned sites and fabs use 5% less electricity. |
| `industrial-systems6` | 6 | Distributed fabrication scheduling | Industrial campus and fab automation — planned 1.5: inert until 1.3: fab throughput x1.15 | Cross-fab lot dispatching: Owned fabrication lines complete 15% more work each week. |
| `industrial-systems7` | 7 | Thermal-network co-design | Industrial campus and fab automation — planned 1.7: inert until 1.3: campus operating cost x0.9 | Waste-heat recovery loops: Owned sites and fabs use 5% less electricity. |
| `memory7` | 7 | Planetary knowledge synthesis | Original effect — planned 1.7: design option: stateful stateSlots 1048576; design option: context window for 134217728 tokens; new designs: documents and long-context ceilings +500 bps | Consolidated memory stores: Stateful designs gain 4 points of retention. Stateful designs need 20% less memory per account. |
| `pc-campus2` | 2 | Regional campus planning | Planetary network: campuses — planned 1.5: unlock 'planet-campuses' | Rack density planning: Owned sites gain 4% more power and cooling capacity. |
| `pc-campus3` | 3 | Workload packing | Planetary network: campuses — planned 1.5: inert until 1.5: planetCompute x1.08 | Hot-aisle containment: Owned sites gain 5% more power and cooling capacity. |
| `pc-campus4` | 4 | Multi-campus execution | Planetary network: campuses — planned 1.5: inert until 1.5: planetCompute x1.08 | Capacity commissioning tests: Owned sites gain 5% more power and cooling capacity. |
| `pc-campus5` | 5 | Autonomous commissioning | Planetary network: campuses — planned 1.5: inert until 1.5: planetBuild x1.12 | Power and cooling co-planning: Owned sites gain 6% more power and cooling capacity. |
| `pc-campus6` | 6 | Planet-scale processing | Planetary network: campuses — planned 1.5: inert until 1.5: planetCompute x1.12 | Direct-to-chip retrofits: Owned sites gain 6% more power and cooling capacity. |
| `pc-campus7` | 7 | Cross-orbit workload scheduling | Planetary network: campuses — planned 1.7: inert until 1.5: planetCompute x1.15 | Immersion-ready data halls: Owned sites gain 8% more power and cooling capacity. |
| `pc-grid2` | 2 | Renewable campus grids | Planetary network: power grid — planned 1.5: unlock 'planet-renewables'; inert until 1.5: planetGrid x1.05 | Utility interconnect upgrades: Owned sites gain 5% more power capacity. |
| `pc-grid3` | 3 | Generation dispatch models | Planetary network: power grid — planned 1.5: inert until 1.5: planetGrid x1.1 | On-site substations: Owned sites gain 10% more power capacity. |
| `pc-grid4` | 4 | Utility maintenance planning | Planetary network: power grid — planned 1.5: inert until 1.5: planetUpkeep x0.97 | Peak load shaving: Owned sites gain 8% more power capacity. |
| `pc-grid5` | 5 | Contained fusion stations | Planetary network: power grid — planned 1.5: unlock 'planet-fusion'; inert until 1.5: planetGrid x1.12 | Battery-buffered power feeds: Owned sites gain 12% more power capacity. |
| `pc-grid6` | 6 | Continental supergrids | Planetary network: power grid — planned 1.5: inert until 1.5: planetGrid x1.15 | Dedicated transmission lines: Owned sites gain 15% more power capacity. |
| `pc-grid7` | 7 | Orbital power coordination | Planetary network: power grid — planned 1.7: inert until 1.5: planetGrid x1.18 | Captive generation plants: Owned sites gain 18% more power capacity. |
| `pc-lab2` | 2 | Instrument scheduling | Planetary network: instrument laboratories — planned 1.5: inert until 1.5: planetScience x1.05 | Instrument calibration schedules: Technology trial results are 5% less uncertain. |
| `pc-lab3` | 3 | Autonomous instrument laboratories | Planetary network: instrument laboratories — planned 1.5: unlock 'planet-laboratories'; inert until 1.5: planetScience x1.08 | Matched control baselines: Technology trial results are 6% less uncertain. |
| `pc-lab5` | 5 | Distributed laboratory protocols | Planetary network: instrument laboratories — planned 1.5: inert until 1.5: planetScience x1.12 | Pre-registered trial protocols: Technology trial results are 8% less uncertain. |
| `pc-lab6` | 6 | Global instrument network | Planetary network: instrument laboratories — planned 1.5: inert until 1.5: planetScience x1.15 | Blinded result scoring: Technology trial results are 9% less uncertain. |
| `pc-lab7` | 7 | Long-horizon science programs | Planetary network: instrument laboratories — planned 1.7: inert until 1.5: planetScience x1.18 | Pooled meta-analysis: Technology trial results are 10% less uncertain. |
| `pc-management2` | 2 | Regional procurement models | Planetary network: project and cost management — planned 1.5: inert until 1.5: planetCost x0.98 | Energy use audits: Owned sites and fabs use 2% less electricity. |
| `pc-management3` | 3 | Budgeted expansion management | Planetary network: project and cost management — planned 1.5: unlock 'planet-management' | Idle power scheduling: Owned sites and fabs use 3% less electricity. |
| `pc-management4` | 4 | Verified project scheduling | Planetary network: project and cost management — planned 1.5: inert until 1.5: planetCost x0.97 | Power capping policies: Owned sites and fabs use 3% less electricity. |
| `pc-management5` | 5 | Distributed procurement offices | Planetary network: project and cost management — planned 1.5: inert until 1.5: planetCost x0.97 | Building energy controls: Owned sites and fabs use 3% less electricity. |
| `pc-management6` | 6 | Continental resource planning | Planetary network: project and cost management — planned 1.5: inert until 1.5: planetUpkeep x0.97 | Fleet power telemetry: Owned sites and fabs use 3% less electricity. |
| `pc-management7` | 7 | Civilization-scale budgeting | Planetary network: project and cost management — planned 1.7: inert until 1.5: planetCost x0.96 | Energy budget enforcement: Owned sites and fabs use 4% less electricity. |
| `pc-mega-grid6` | 6 | Continental power backbone | Megaproject: continental power grid — planned 1.5: unlock 'continental-grid' | Site capacity expansion: Owned sites gain 20% more power capacity. Owned sites gain 10% more cooling capacity. |
| `pc-mega-lab6` | 6 | World science complex | Megaproject: world laboratory — planned 1.5: unlock 'world-laboratory' | Shared trial infrastructure: Technology trials started later need 10% less compute and staff. |
| `pc-mega-orbit7` | 7 | Orbital logistics ring | Megaproject: orbital logistics ring — planned 1.7: unlock 'orbital-ring' | Freight lane optimization: Freight shipments dispatched later cost 20% less. |
| `pc-mega-solar7` | 7 | Orbital solar collection | Megaproject: orbital solar collector — planned 1.7: unlock 'solar-collector' | Whole-site efficiency retrofits: Owned sites and fabs use 15% less electricity. |
| `pc-network2` | 2 | Regional utility links | Planetary network: links between campuses — planned 1.5: unlock 'planet-links'; inert until 1.5: planetNetwork x1.1 | Cross-rack link tuning: Training spread across racks behind fast fabric loses 1 point less throughput. |
| `pc-network3` | 3 | Metropolitan fiber rings | Planetary network: links between campuses — planned 1.5: inert until 1.5: planetNetwork x1.12 | Congestion-aware routing: Training spread across racks behind fast fabric loses 1 point less throughput. |
| `pc-network4` | 4 | Optical mesh backbones | Planetary network: links between campuses — planned 1.5: inert until 1.5: planetNetwork x1.15 | All-reduce topology tuning: Training spread across racks behind fast fabric loses 1 point less throughput. |
| `pc-network5` | 5 | Adaptive packet fabrics | Planetary network: links between campuses — planned 1.5: inert until 1.5: planetNetwork x1.18 | Adaptive packet spraying: Training spread across racks behind fast fabric loses 1 point less throughput. |
| `pc-network6` | 6 | Intercontinental scheduling | Planetary network: links between campuses — planned 1.5: inert until 1.5: planetNetwork x1.2 | Lossless fabric flow control: Training spread across racks behind fast fabric loses 0.5 points less throughput. |
| `pc-network7` | 7 | Delay-tolerant orbital networks | Planetary network: links between campuses — planned 1.7: inert until 1.5: planetNetwork x1.25 | In-network reduction: Training spread across racks behind fast fabric loses 0.5 points less throughput. |
| `pc-orbit2` | 2 | Orbital logistics models | Orbital logistics and orbital compute — planned 1.5: inert until 1.5: planetCargo x1.05 | Carrier scheduling: Freight shipments dispatched later cost 5% less. |
| `pc-orbit3` | 3 | Reusable cargo packaging | Orbital logistics and orbital compute — planned 1.5: inert until 1.5: planetCargo x1.08 | Consolidated freight loads: Freight shipments dispatched later cost 8% less. |
| `pc-orbit4` | 4 | Orbital logistics ports | Orbital logistics and orbital compute — planned 1.5: unlock 'planet-orbital-ports'; inert until 1.5: planetCargo x1.1 | Predictive customs clearance: Freight shipments dispatched later cost 10% less. |
| `pc-orbit5` | 5 | Autonomous transfer scheduling | Orbital logistics and orbital compute — planned 1.5: inert until 1.5: planetCargo x1.12 | Bonded transit routing: Freight shipments dispatched later cost 12% less. |
| `pc-orbit6` | 6 | Orbital compute arrays | Orbital logistics and orbital compute — planned 1.5: unlock 'planet-orbital-compute'; inert until 1.5: planetCargo x1.15 | Returnable cargo packaging: Freight shipments dispatched later cost 15% less. |
| `pc-orbit7` | 7 | Deep-orbit supply coordination | Orbital logistics and orbital compute — planned 1.7: inert until 1.5: planetCargo x1.18 | Long-term carrier contracts: Freight shipments dispatched later cost 15% less. |
| `pc-resilience2` | 2 | Campus thermal planning | Planetary network: cooling and resilience — planned 1.5: unlock 'planet-cooling'; inert until 1.5: planetCooling x1.05 | Airflow simulation: Owned sites gain 5% more cooling capacity. |
| `pc-resilience3` | 3 | Thermal telemetry networks | Planetary network: cooling and resilience — planned 1.5: inert until 1.5: planetCooling x1.1 | Thermal sensor telemetry: Owned sites gain 10% more cooling capacity. |
| `pc-resilience4` | 4 | Independent utility audits | Planetary network: cooling and resilience — planned 1.5: inert until 1.5: planetCooling x1.12 | Chiller plant tuning: Owned sites gain 12% more cooling capacity. |
| `pc-resilience5` | 5 | Automated thermal control | Planetary network: cooling and resilience — planned 1.5: inert until 1.5: planetCooling x1.15 | Adaptive cooling control: Owned sites gain 15% more cooling capacity. |
| `pc-resilience6` | 6 | Planetary heat accounting | Planetary network: cooling and resilience — planned 1.5: inert until 1.5: planetCooling x1.18 | Free-air economizers: Owned sites gain 18% more cooling capacity. |
| `pc-resilience7` | 7 | Orbital thermal systems | Planetary network: cooling and resilience — planned 1.7: inert until 1.5: planetCooling x1.2 | Two-phase immersion cooling: Owned sites gain 20% more cooling capacity. |
| `pc-robot2` | 2 | Construction task libraries | Planetary network: robotic construction — planned 1.5: inert until 1.5: planetBuild x1.05 | Fab recipe libraries: Owned fabrication lines complete 3% more work each week. |
| `pc-robot3` | 3 | Robotic construction works | Planetary network: robotic construction — planned 1.5: unlock 'planet-robotics'; inert until 1.5: planetBuild x1.08 | Robotic wafer sorting: Owned fabrication lines complete 4% more work each week. |
| `pc-robot5` | 5 | Automated maintenance inspection | Planetary network: robotic construction — planned 1.5: inert until 1.5: planetUpkeep x0.95 | Tool uptime monitoring: Owned fabrication lines complete 5% more work each week. |
| `pc-robot6` | 6 | Large-structure assembly | Planetary network: robotic construction — planned 1.5: inert until 1.5: planetBuild x1.12 | Multi-chamber process tools: Owned fabrication lines complete 6% more work each week. |
| `pc-robot7` | 7 | Off-world assembly plans | Planetary network: robotic construction — planned 1.7: inert until 1.5: planetBuild x1.14 | Cluster tool scheduling: Owned fabrication lines complete 6% more work each week. |
| `trial-hardware5` | 5 | Reversible execution scheduling | Original effect — planned 1.5: new designs: setup fee x0.9 | Activation recomputation scheduling: New designs need 5% less resident memory. |
| `trial-learn4` | 4 | Low-energy training trials | Original effect — planned 1.5: new designs: setup fee x0.9 | Training power profiling: Owned sites and fabs use 5% less electricity. |

Eight stand-ins kept their names because the names already describe the effect: `industrial-systems2`
Production line scheduling and `industrial-systems3` Chiplet packaging automation (fab work),
`autonomy-robot2` Supervised process automation, `autonomy-robot3` Robotic workcell coordination,
`autonomy-robot4` Optical assembly automation and `pc-robot4` Self-calibrating assembly (fab work),
`pc-lab4` Automated replication benches (trial uncertainty) and `reason5` Adaptive search budgets
(serving work and verified completion).

## Other technologies renamed (20)

These are not stand-ins: their effects are the planned ones, but the name promised a system that does not
exist or duplicated another name.

| Technology | Era | Retired name | New name | Effect | Why |
|---|---|---|---|---|---|
| `arch7` | 7 | Stellar-scale representations | Hyperscale representations | Raise the maximum size of a new Frontier design to 262,144 billion parameters. Each parameter above 500 billion costs 50% less memory, training compute, evidence, setup fee and serving work on new designs. | Promised a space, planetary or stellar system |
| `auto5` | 5 | Automated laboratory systems | Automated research pipelines | Discoveries and trials started later need 20% less Research work. Data preparation started later needs 10% less Data work. | Promised self-running systems |
| `auto6` | 6 | Planetary research coordination | Multi-site research coordination | Discoveries and trials started later need 20% less Research work. | Promised a space, planetary or stellar system |
| `auto7` | 7 | Self-directed scientific programs | Machine-assisted research programs | Discoveries and trials started later need 20% less Research work. | Promised self-running systems |
| `energy5` | 5 | Autonomous energy management | Automated energy management | Owned sites and fabs use 12% less electricity. | Promised self-running systems |
| `energy6` | 6 | Orbital power delivery | Superconducting power delivery | Owned sites and fabs use 10% less electricity. | Promised a space, planetary or stellar system |
| `energy7` | 7 | Speculative stellar energy | Near-lossless power conversion | Owned sites and fabs use 10% less electricity. | Promised a space, planetary or stellar system |
| `hardware6` | 6 | Planetary compute networks | Multi-site training fabrics | Qualify installed owned compute for hardware tier H6: 224 CU behind fast fabric at one location, 768 CU behind fast fabric in total and 256 CU of your own chip designs installed. Each parameter above 500 billion costs 30% less memory, training compute, evidence, setup fee and serving work on new designs. New designs need 20% less serving work. | Promised a space, planetary or stellar system |
| `hardware7` | 7 | Stellar compute prototypes | Exascale accelerator prototypes | Qualify installed owned compute for hardware tier H7: 224 CU behind fast fabric at one location, 960 CU behind fast fabric in total and 512 CU of your own chip designs installed. Each parameter above 500 billion costs 30% less memory, training compute, evidence, setup fee and serving work on new designs. New designs need 30% less resident memory. | Promised a space, planetary or stellar system |
| `industrial-yield5` | 5 | Reversible process control | Run-to-run process control | Fabrication batches ordered later gain 1.5 points of yield. | Promised a space, planetary or stellar system |
| `industrial-yield6` | 6 | Orbital assembly inspection | Hybrid bonding inspection | Fabrication batches ordered later gain 2 points of yield. | Promised a space, planetary or stellar system |
| `industrial-yield7` | 7 | Stellar defect analysis | Atomic-scale defect analysis | Fabrication batches ordered later gain 2.5 points of yield. | Promised a space, planetary or stellar system |
| `trial-arch7` | 7 | Stellar workload partitioning | Fine-grained workload partitioning | New designs need 10% less serving work. | Promised a space, planetary or stellar system |
| `trial-hardware6` | 6 | Planetary topology benchmarks | Multi-site topology benchmarks | New designs need 10% less serving work. | Promised a space, planetary or stellar system |
| `trial-learn5` | 5 | Autonomous curriculum generation | Automatic curriculum generation | New training projects get 12% more compute efficiency. New designs need 4% less training evidence. | Promised self-running systems |
| `trial-memory5` | 5 | Autonomous knowledge revision | Selective memory revision | Stateful designs gain 2 points of retention. | Promised self-running systems |
| `trial-vision5` | 5 | Robotic simulation coverage | Simulation coverage analysis | Data preparation started later needs 15.2% less Data work. | Promised self-running systems |
| `trial-vision7` | 7 | Interplanetary signal reconstruction | Sparse signal reconstruction | Data preparation started later needs 18% less Data work. | Promised a space, planetary or stellar system |
| `verify4` | 4 | Independent verification | Failure mode analysis | New designs fail 20% less often. New designs gain 5 points on the Reliability and control dimension of the Frontier capability suite. | Shared its name with discovery A11 |
| `verify5` | 5 | Autonomous experiment auditing | Automated evaluation audits | New designs gain 5 points on the Reliability and control dimension of the Frontier capability suite. Adaptive designs gain 3 points of verified completion. | Promised self-running systems |

Kept on purpose: the era names (Planetary computing, Beyond the frontier), the milestone `frontier6`
Planetary intelligence milestone, and the dataset technologies `vision6` Planetary observations and
`vision7` Stellar scientific corpora, which are named after the datasets they unlock.

`tests/research-technology-names.test.ts` fails if two discoveries or technologies share a name, or if a
technology whose effects only adjust existing systems uses orbit, orbital, space, planetary,
interplanetary, continental, megaproject, off-world or stellar in its name or description.
