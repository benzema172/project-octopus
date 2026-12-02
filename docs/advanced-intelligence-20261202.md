# Octopus intelligence and quality lab

No UI or schema changes. The existing document quality response now includes source coverage and version ID. It distinguishes verified evidence from a merely supported model quote. Finance Council sends moderate cases to an independent provider first, escalating unresolved or high-risk cases. A deterministic fallback is not a provider vote. Persisted original context is retained. The existing approval mechanisms remain authoritative.

Authenticated read-only diagnostics:
- GET /api/company/intelligence?workspaceId=...&projectId=... — investment document checklist, outstanding source requirements, links audit and deadline/cost scenario. Finance and warehouse sections are separately permission checked. The check is bounded; incomplete reads fail explicitly. No financial record is changed. Missing BOQ assignment is advisory, not proof of corruption.
- GET /api/company/intelligence?workspaceId=...&days=30 — observed AI quality metrics with company reports permission.

Cost scenario is a heuristic (accepted value / planned BOQ value), not a physical progress or ML prediction. It is suppressed with unknown currency, incomplete inputs, critical link findings or insufficient progress. Actual source coverage varies with data and permissions. Closeout completeness is based on explicit recorded requirements, not inferred DTR compliance.

Quality lab: node scripts/ai-quality-lab.mjs path/to/manifest.json. Each row has documentId, model, humanVerified:true, expected and actual flat field maps, optional requiresHuman, latencyMs and costPln. Strict canonical values required; compare same documents across models. A model requires >=100 distinct verified documents. Synthetic regression cases do not count as real model performance. Cost is null if missing. The existing report:ai-quality script includes observed latency.

Structured Vercel logs: operation.timing (native extraction, R2 request, primary AI, visual verification, invoice readiness, warehouse reconciliation, Multi-AI and accounting), ai.council.completed. No source text or credentials in timing records. Timings are wall-clock operations, not token usage or cost. No new scheduled job or automatic posting/deletion.
