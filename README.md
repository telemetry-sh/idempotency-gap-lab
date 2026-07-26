# Idempotency Gap Lab

An interactive, deterministic model of a deceptively ordinary production
failure: a side effect commits, its success response is lost, and a reasonable
retry commits the same logical operation again.

The lab compares four policies under identical delivery conditions:

- **Commit every attempt** — every retry creates another side effect.
- **Cache the result** — delayed retries are replayed, but concurrent requests
  can race before the cache entry exists.
- **Reject duplicates** — a unique operation constraint preserves one commit
  and exposes later attempts as conflicts.
- **Record + replay** — the idempotency claim, side effect, and response are
  persisted atomically.

## Why telemetry matters

An HTTP success rate describes attempts. It cannot prove that one logical
operation produced exactly one side effect. The useful evidence is the join
between:

- `operation_id`
- `idempotency_key`
- `attempt`
- `response_outcome`
- `commit_outcome`
- `side_effect_id`
- `side_effect_value_usd`

That operation-level event shape makes duplicate money movement visible even
when ordinary request telemetry looks healthy.

## Run locally

Node.js 22.13 or newer is required.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>.

## Verify

```bash
npm run check
```

The check runs TypeScript, ESLint, deterministic simulator tests, a production
build, and server-rendered HTML/API tests.

## Model boundaries

This is a teaching simulator, not a payment processor or capacity-planning
tool. The pseudo-random delivery schedule is seeded, every strategy receives
the same input, and no real payments or external APIs are used.

Built to demonstrate event-native investigation with
[telemetry.sh](https://telemetry.sh).
