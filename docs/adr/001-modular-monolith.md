# ADR-001: Capability-Driven Modular Monolith

- **Status:** Accepted
- **Context:** Vertical SaaS businesses (GST billing, C&F depots, PTL transport, Abhyasika/PG, plot layouts) traditionally fork codebases per client, multiplying security and upgrade costs.
- **Decision:** Build OBAF as a single Next.js 16.5 modular monolith where each vertical capability is an isolated module (`src/modules/<key>`) governed by DB-backed `tenant_modules`, enforced across 4 gates and coupled solely through an InnoDB-transactional Hook Bus.
- **Consequences:** Zero forks, atomic cross-module transactions (e.g., `invoice.finalized` → stock deduction), and instant module toggles via `updateTag(...)`.
