# ADR-002: Redis cache with PostgreSQL availability

Status: Accepted

## Context
Free-room searches are repeated and PostgreSQL has an impact on cost and latency.

## Decision
Redis keeps short-lived copies of availability answers. PostgreSQL remains the source of truth, and a cache failure falls back to PostgreSQL.

## Consequences
+ Repeated searches can be answered faster and with fewer database questions.
- Cached answers can lag briefly; writes invalidate the availability cache.
