# Version-vector clash report

Each hotel machine owns one counter in a version vector. A special room request increments that machine only.

1. Accepted: the request carries a new counter and is newer than the known resource version.
2. Refused: the request does not increment its claimed machine counter.
3. Clash: two machines wrote concurrent versions, or a request is older than the known version. The row remains in `clashes` for front-desk review.

```sql
SELECT resource, request_id, machine, version, outcome, detail, created_at
FROM clashes
ORDER BY created_at, resource, request_id;
```

Merge concurrent values by taking the maximum counter from every machine. Merge does not decide application policy; it preserves evidence and lets the front desk choose the authoritative result.
