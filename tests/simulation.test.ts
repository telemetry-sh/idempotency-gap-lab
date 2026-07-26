import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CONFIG,
  PRESETS,
  simulate,
  type StrategyResult,
} from "../lib/simulation";

const byId = (
  result: ReturnType<typeof simulate>,
  id: StrategyResult["id"],
) => result.strategies.find((strategy) => strategy.id === id)!;

test("the same seed produces the same run", () => {
  assert.deepEqual(simulate(), simulate({ ...DEFAULT_CONFIG }));
});

test("unkeyed retries quietly duplicate committed side effects", () => {
  const result = simulate();
  const unkeyed = byId(result, "unkeyed");

  assert.equal(unkeyed.totalOperations, 10_000);
  assert.ok(unkeyed.duplicateSideEffects > 400);
  assert.ok(unkeyed.duplicateValueDollars > 30_000);
  assert.ok(unkeyed.apparentSuccessPercent > 99.8);
  assert.ok(unkeyed.p99OperationLatencyMs >= 2_000);
});

test("response caching helps retries but leaves a concurrent race", () => {
  const result = simulate();
  const unkeyed = byId(result, "unkeyed");
  const cache = byId(result, "cache");

  assert.ok(cache.duplicateSideEffects > 50);
  assert.ok(cache.duplicateSideEffects < unkeyed.duplicateSideEffects / 3);
  assert.ok(cache.dedupeHits > 300);
});

test("database-backed policies preserve one side effect", () => {
  const result = simulate();
  const unique = byId(result, "unique");
  const transactional = byId(result, "transactional");

  assert.equal(unique.duplicateSideEffects, 0);
  assert.ok(unique.conflictAttempts > 400);
  assert.equal(transactional.duplicateSideEffects, 0);
  assert.ok(transactional.dedupeHits > 400);
  assert.equal(transactional.maxSideEffectsPerOperation, 1);
});

test("an expired cache key admits delayed duplicate commits", () => {
  const expired = byId(simulate(PRESETS["expired-key"]), "cache");
  const longLived = byId(
    simulate({
      ...PRESETS["expired-key"],
      idempotencyTtlSeconds: 120,
    }),
    "cache",
  );

  assert.ok(expired.duplicateSideEffects > longLived.duplicateSideEffects);
});

test("more response loss creates more attempts and unkeyed duplicates", () => {
  const lowLoss = byId(
    simulate({ ...DEFAULT_CONFIG, responseLossPercent: 1 }),
    "unkeyed",
  );
  const highLoss = byId(
    simulate({ ...DEFAULT_CONFIG, responseLossPercent: 15 }),
    "unkeyed",
  );

  assert.ok(highLoss.totalAttempts > lowLoss.totalAttempts);
  assert.ok(highLoss.duplicateSideEffects > lowLoss.duplicateSideEffects);
});

test("attempt evidence preserves operation and side-effect identity", () => {
  const event = byId(simulate(), "unkeyed").events.find(
    (candidate) => candidate.action === "duplicate_commit",
  );

  assert.ok(event);
  assert.match(event.operationId, /^op_/);
  assert.match(event.idempotencyKey, /^idem_/);
  assert.match(event.traceId, /^tr_/);
  assert.match(event.sideEffectId ?? "", /^side_/);
  assert.ok(event.attempt > 1);
});

test("unsafe inputs are clamped before allocating the run", () => {
  const result = simulate({
    ...DEFAULT_CONFIG,
    operationsPerMinute: -100,
    responseLossPercent: 80,
    maxRetries: 100,
    runMinutes: 0,
  });

  assert.equal(result.config.operationsPerMinute, 50);
  assert.equal(result.config.responseLossPercent, 30);
  assert.equal(result.config.maxRetries, 5);
  assert.equal(result.config.runMinutes, 1);
  assert.equal(result.strategies[0].totalOperations, 50);
});
