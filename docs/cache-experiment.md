# Cache experiment: the free-room search

PostgreSQL is the source of truth. Redis keeps copies of search answers for 30 seconds.

## Measurements

Run 1,000 searches for 12–14 Nov sequentially with the measurement tool.

| Run | Searches | Database queries | Cache hits | Average | p95 |
|---|---|---|---|---|---|
| No cache yet | 1,000 | 2,000 | 0 | Measure locally | Measure locally |
