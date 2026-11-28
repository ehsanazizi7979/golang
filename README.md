# golang

## Cloud Native Go — Chapters 1–13 study guide

`index.html` is a self-contained study guide for Chapters 1–13 of *Cloud Native Go* by
Matthew A. Titmus:

- Chapter 1 — “What Is a ‘Cloud Native’ Application?”: summary, both figures, Go examples, and a service-behavior simulation.
- Chapter 2 — “Why Go Rules the Cloud Native World”: summary, Figure 2-1, the chapter's printed code listings, benchmark table, and a goroutine/channel plus structural-typing lab.
- Chapter 3 — “Go Language Foundations”: summary, Figures 3-1 and 3-2, a curated set of the chapter's printed code listings, and a live slice/map/channel playground.
- Chapter 4 — “Cloud Native Patterns”: summary of `context` plus all 11 stability/concurrency patterns, Figures 4-1 through 4-5, selected sample code, and a live pattern-chain simulator.
- Chapter 5 — “Building a Cloud Native Service”: summary of the key-value service, Figures 5-1 through 5-3, selected book code, and a browser-based key-value store and transaction-log replay simulation. The simulation does not persist data across page refreshes.
- Chapter 6 — “Cloud Native Design Principles”: summary of dependability, fault-handling techniques, and the twelve-factor principles; Figures 6-1 through 6-4; the chapter’s configuration snippets; and a simulated dependability lab.
- Chapter 7 — “Scalability”: summary of scaling, bottlenecks, state, efficiency, and architecture; Figures 7-1 through 7-6; selected book code; and an interactive browser-based LRU cache simulation.
- Chapter 8 — “Loose Coupling”: summary of service discovery, messaging, plug-ins, and hexagonal architecture; Figures 8-1 through 8-4; selected book code; and a request-response versus pub-sub browser simulation. Its queues exist only in page memory.
- Chapter 9 — “Resilience”: summary of cascading failures, retries, health checks, redundancy and graceful shutdown; Figures 9-1 through 9-5 and two redundancy diagrams; selected book code; and a retry-schedule simulation.
- Chapter 10 — “Manageability”: summary of configuration and feature flags, selected book code, and a configuration-precedence and feature-flag simulation. This chapter has no numbered figures or chapter-specific diagrams.
- Chapter 11 — “Observability”: summary of traces, metrics, logs and OpenTelemetry; Figures 11-1 through 11-6; selected book code; and a correlated-telemetry browser simulation.
- Chapter 12 — “Security”: summary of input handling, identity, cryptography, transport and database security; selected book code; and an inert SQL parameterization and HTML text-encoding browser simulation. This chapter has no numbered figures or chapter-specific diagrams. The simulation does not execute SQL or Go, and is not a security tool.
- Chapter 13 — “Distributed State”: summary of CAP, consistency, replication, consensus and status dissemination; Figures 13-1 through 13-4; selected book code excerpts; and a fixed-leader majority/partition simulation. The simulation is not a Raft implementation and does not execute Go.

All forty-four book figures and diagrams are embedded as base64 data URIs, so the page has no external dependencies.

Open `index.html` directly in a browser, or serve it locally:

```bash
python3 -m http.server 8000 --bind 0.0.0.0
# then visit http://localhost:8000/index.html
```

The extracted figures are also kept in `assets/` for reference.
