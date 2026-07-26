export type StrategyId = "unkeyed" | "cache" | "unique" | "transactional";

export interface SimulationConfig {
  operationsPerMinute: number;
  responseLossPercent: number;
  maxRetries: number;
  retryDelaySeconds: number;
  concurrentReplayPercent: number;
  idempotencyTtlSeconds: number;
  commitLatencyMs: number;
  idempotencyWriteMs: number;
  operationValueDollars: number;
  runMinutes: number;
  seed: number;
}

export interface TimelinePoint {
  minute: number;
  attempts: number;
  retryAttempts: number;
  duplicateSideEffects: number;
  dedupeHits: number;
  conflictAttempts: number;
  clientFailures: number;
  p99OperationLatencyMs: number;
}

export type StrategyAction =
  | "committed"
  | "duplicate_commit"
  | "cache_hit"
  | "unique_conflict"
  | "idempotency_replay";

export interface AttemptEvent {
  traceId: string;
  operationId: string;
  idempotencyKey: string;
  attempt: number;
  offsetMs: number;
  action: StrategyAction;
  responseOutcome: "delivered" | "lost" | "parallel-replay";
  sideEffectId: string | null;
  latencyMs: number;
  valueDollars: number;
}

export interface StrategyResult {
  id: StrategyId;
  name: string;
  shortName: string;
  description: string;
  totalOperations: number;
  totalAttempts: number;
  retryAttempts: number;
  concurrentReplays: number;
  duplicateSideEffects: number;
  duplicateOperations: number;
  duplicateValueDollars: number;
  dedupeHits: number;
  conflictAttempts: number;
  clientFailures: number;
  apparentSuccessPercent: number;
  p99OperationLatencyMs: number;
  maxSideEffectsPerOperation: number;
  timeline: TimelinePoint[];
  events: AttemptEvent[];
}

export interface SimulationResult {
  config: SimulationConfig;
  strategies: StrategyResult[];
}

interface StrategyDefinition {
  id: StrategyId;
  name: string;
  shortName: string;
  description: string;
}

interface BaseOperation {
  index: number;
  traceId: string;
  operationId: string;
  idempotencyKey: string;
  responseLosses: boolean[];
  sequentialAttempts: number;
  concurrentReplay: boolean;
  clientFailure: boolean;
}

interface AttemptPlan {
  attempt: number;
  offsetMs: number;
  responseOutcome: AttemptEvent["responseOutcome"];
  action: StrategyAction;
  sideEffectId: string | null;
  latencyMs: number;
}

interface EvaluatedOperation {
  base: BaseOperation;
  plans: AttemptPlan[];
  committedCount: number;
  retryAttempts: number;
  dedupeHits: number;
  conflictAttempts: number;
  clientLatencyMs: number;
}

export const STRATEGIES: StrategyDefinition[] = [
  {
    id: "unkeyed",
    name: "Unkeyed side effect",
    shortName: "Commit every attempt",
    description:
      "Treat every retry as new work. A lost success response turns one logical operation into multiple committed side effects.",
  },
  {
    id: "cache",
    name: "Idempotency response cache",
    shortName: "Cache the result",
    description:
      "Return a stored response for retries inside the TTL. Concurrent requests can still race before the cache entry exists.",
  },
  {
    id: "unique",
    name: "Unique operation constraint",
    shortName: "Reject duplicates",
    description:
      "Put the operation key beside the side effect and let the database reject every duplicate commit attempt.",
  },
  {
    id: "transactional",
    name: "Transactional idempotency record",
    shortName: "Record + replay",
    description:
      "Atomically claim the key with the side effect, persist the response, and replay it for every later attempt.",
  },
];

export const PRESETS: Record<string, SimulationConfig> = {
  "lost-ack": {
    operationsPerMinute: 1_000,
    responseLossPercent: 4,
    maxRetries: 2,
    retryDelaySeconds: 2,
    concurrentReplayPercent: 1,
    idempotencyTtlSeconds: 30,
    commitLatencyMs: 18,
    idempotencyWriteMs: 5,
    operationValueDollars: 85,
    runMinutes: 10,
    seed: 3197,
  },
  "mobile-flap": {
    operationsPerMinute: 1_400,
    responseLossPercent: 9,
    maxRetries: 3,
    retryDelaySeconds: 3,
    concurrentReplayPercent: 0.5,
    idempotencyTtlSeconds: 45,
    commitLatencyMs: 21,
    idempotencyWriteMs: 5,
    operationValueDollars: 62,
    runMinutes: 10,
    seed: 7711,
  },
  "double-submit": {
    operationsPerMinute: 850,
    responseLossPercent: 1.5,
    maxRetries: 1,
    retryDelaySeconds: 1,
    concurrentReplayPercent: 8,
    idempotencyTtlSeconds: 30,
    commitLatencyMs: 16,
    idempotencyWriteMs: 4,
    operationValueDollars: 110,
    runMinutes: 10,
    seed: 4889,
  },
  "expired-key": {
    operationsPerMinute: 1_000,
    responseLossPercent: 5,
    maxRetries: 2,
    retryDelaySeconds: 8,
    concurrentReplayPercent: 1,
    idempotencyTtlSeconds: 5,
    commitLatencyMs: 18,
    idempotencyWriteMs: 5,
    operationValueDollars: 85,
    runMinutes: 10,
    seed: 6241,
  },
};

export const DEFAULT_CONFIG = PRESETS["lost-ack"];

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const round = (value: number, digits = 1) => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

function hash(value: number) {
  let current = value | 0;
  current = Math.imul(current ^ (current >>> 16), 0x45d9f3b);
  current = Math.imul(current ^ (current >>> 16), 0x45d9f3b);
  return ((current ^ (current >>> 16)) >>> 0) / 4_294_967_296;
}

function percentile(values: number[], percentileValue: number) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.ceil((percentileValue / 100) * sorted.length) - 1,
  );
  return sorted[Math.max(0, index)];
}

function sanitize(config: SimulationConfig): SimulationConfig {
  return {
    operationsPerMinute: clamp(
      Math.round(config.operationsPerMinute),
      50,
      5_000,
    ),
    responseLossPercent: clamp(config.responseLossPercent, 0, 30),
    maxRetries: clamp(Math.round(config.maxRetries), 0, 5),
    retryDelaySeconds: clamp(config.retryDelaySeconds, 0.1, 30),
    concurrentReplayPercent: clamp(
      config.concurrentReplayPercent,
      0,
      20,
    ),
    idempotencyTtlSeconds: clamp(
      config.idempotencyTtlSeconds,
      0.5,
      300,
    ),
    commitLatencyMs: clamp(config.commitLatencyMs, 1, 250),
    idempotencyWriteMs: clamp(config.idempotencyWriteMs, 0, 50),
    operationValueDollars: clamp(
      config.operationValueDollars,
      1,
      10_000,
    ),
    runMinutes: clamp(Math.round(config.runMinutes), 1, 30),
    seed: Number.isFinite(config.seed) ? Math.round(config.seed) : 3197,
  };
}

function idFor(prefix: string, seed: number) {
  return `${prefix}_${Math.floor(hash(seed) * 0xffffffffffff)
    .toString(16)
    .padStart(12, "0")}`;
}

function buildOperations(config: SimulationConfig): BaseOperation[] {
  const operationCount = config.operationsPerMinute * config.runMinutes;

  return Array.from({ length: operationCount }, (_, index) => {
    const responseLosses: boolean[] = [];
    let delivered = false;
    let sequentialAttempts = 0;

    while (
      !delivered &&
      sequentialAttempts < config.maxRetries + 1
    ) {
      const lost =
        hash(config.seed + index * 97 + sequentialAttempts * 43 + 11) <
        config.responseLossPercent / 100;
      responseLosses.push(lost);
      sequentialAttempts += 1;
      delivered = !lost;
    }

    return {
      index,
      traceId: idFor("tr", config.seed + index * 131 + 19),
      operationId: idFor("op", config.seed + index * 173 + 29),
      idempotencyKey: idFor("idem", config.seed + index * 211 + 41),
      responseLosses,
      sequentialAttempts,
      concurrentReplay:
        hash(config.seed + index * 251 + 53) <
        config.concurrentReplayPercent / 100,
      clientFailure: responseLosses.every(Boolean),
    };
  });
}

function evaluateOperation(
  config: SimulationConfig,
  definition: StrategyDefinition,
  base: BaseOperation,
): EvaluatedOperation {
  const plans: AttemptPlan[] = [];
  let committedCount = 0;
  let dedupeHits = 0;
  let conflictAttempts = 0;
  let lastCacheCommitSeconds = 0;

  const addPlan = (
    attempt: number,
    offsetMs: number,
    responseOutcome: AttemptEvent["responseOutcome"],
    isConcurrent = false,
  ) => {
    let action: StrategyAction = "committed";
    let sideEffectId: string | null = null;
    let latencyMs = config.commitLatencyMs;

    if (attempt === 1) {
      committedCount += 1;
      sideEffectId = idFor(
        "side",
        config.seed + base.index * 307 + committedCount * 17,
      );
    } else if (definition.id === "unkeyed") {
      committedCount += 1;
      action = "duplicate_commit";
      sideEffectId = idFor(
        "side",
        config.seed + base.index * 307 + committedCount * 17,
      );
    } else if (definition.id === "cache") {
      const attemptSeconds = offsetMs / 1_000;
      const cacheExpired =
        attemptSeconds - lastCacheCommitSeconds >
        config.idempotencyTtlSeconds;
      const racedBeforeWrite =
        isConcurrent &&
        offsetMs < config.commitLatencyMs + config.idempotencyWriteMs;

      if (cacheExpired || racedBeforeWrite) {
        committedCount += 1;
        action = "duplicate_commit";
        lastCacheCommitSeconds = attemptSeconds;
        sideEffectId = idFor(
          "side",
          config.seed + base.index * 307 + committedCount * 17,
        );
      } else {
        dedupeHits += 1;
        action = "cache_hit";
        latencyMs = 3;
        sideEffectId = idFor(
          "side",
          config.seed + base.index * 307 + 17,
        );
      }
    } else if (definition.id === "unique") {
      conflictAttempts += 1;
      action = "unique_conflict";
      latencyMs = config.commitLatencyMs * 0.55;
      sideEffectId = idFor(
        "side",
        config.seed + base.index * 307 + 17,
      );
    } else {
      dedupeHits += 1;
      action = "idempotency_replay";
      latencyMs = 4 + config.idempotencyWriteMs * 0.2;
      sideEffectId = idFor(
        "side",
        config.seed + base.index * 307 + 17,
      );
    }

    if (attempt === 1 && definition.id === "transactional") {
      latencyMs += config.idempotencyWriteMs;
    }

    plans.push({
      attempt,
      offsetMs,
      responseOutcome,
      action,
      sideEffectId,
      latencyMs: round(latencyMs, 1),
    });
  };

  for (
    let attemptIndex = 0;
    attemptIndex < base.sequentialAttempts;
    attemptIndex += 1
  ) {
    const attempt = attemptIndex + 1;
    addPlan(
      attempt,
      attemptIndex * config.retryDelaySeconds * 1_000,
      base.responseLosses[attemptIndex] ? "lost" : "delivered",
    );
  }

  if (base.concurrentReplay) {
    addPlan(
      base.sequentialAttempts + 1,
      Math.max(1, config.commitLatencyMs * 0.55),
      "parallel-replay",
      true,
    );
  }

  const lastSequential = plans
    .filter((plan) => plan.responseOutcome !== "parallel-replay")
    .at(-1)!;
  const clientLatencyMs =
    lastSequential.offsetMs + lastSequential.latencyMs;

  return {
    base,
    plans,
    committedCount,
    retryAttempts: Math.max(0, base.sequentialAttempts - 1),
    dedupeHits,
    conflictAttempts,
    clientLatencyMs,
  };
}

function buildTimeline(
  config: SimulationConfig,
  evaluated: EvaluatedOperation[],
): TimelinePoint[] {
  return Array.from({ length: config.runMinutes }, (_, minute) => {
    const start = minute * config.operationsPerMinute;
    const end = start + config.operationsPerMinute;
    const operations = evaluated.slice(start, end);

    return {
      minute: minute + 1,
      attempts: operations.reduce(
        (sum, operation) => sum + operation.plans.length,
        0,
      ),
      retryAttempts: operations.reduce(
        (sum, operation) => sum + operation.retryAttempts,
        0,
      ),
      duplicateSideEffects: operations.reduce(
        (sum, operation) =>
          sum + Math.max(0, operation.committedCount - 1),
        0,
      ),
      dedupeHits: operations.reduce(
        (sum, operation) => sum + operation.dedupeHits,
        0,
      ),
      conflictAttempts: operations.reduce(
        (sum, operation) => sum + operation.conflictAttempts,
        0,
      ),
      clientFailures: operations.filter(
        (operation) => operation.base.clientFailure,
      ).length,
      p99OperationLatencyMs: round(
        percentile(
          operations.map((operation) => operation.clientLatencyMs),
          99,
        ),
        1,
      ),
    };
  });
}

function buildEvents(
  config: SimulationConfig,
  evaluated: EvaluatedOperation[],
): AttemptEvent[] {
  const interesting = evaluated
    .filter((operation) => operation.plans.length > 1)
    .sort(
      (a, b) =>
        b.committedCount - a.committedCount ||
        b.plans.length - a.plans.length ||
        a.base.index - b.base.index,
    )
    .slice(0, 6);

  return interesting
    .flatMap((operation) =>
      operation.plans.map((plan) => ({
        traceId: operation.base.traceId,
        operationId: operation.base.operationId,
        idempotencyKey: operation.base.idempotencyKey,
        attempt: plan.attempt,
        offsetMs: round(plan.offsetMs, 1),
        action: plan.action,
        responseOutcome: plan.responseOutcome,
        sideEffectId: plan.sideEffectId,
        latencyMs: plan.latencyMs,
        valueDollars: config.operationValueDollars,
      })),
    )
    .slice(0, 20);
}

function runStrategy(
  config: SimulationConfig,
  operations: BaseOperation[],
  definition: StrategyDefinition,
): StrategyResult {
  const evaluated = operations.map((operation) =>
    evaluateOperation(config, definition, operation),
  );
  const duplicateSideEffects = evaluated.reduce(
    (sum, operation) =>
      sum + Math.max(0, operation.committedCount - 1),
    0,
  );
  const clientFailures = evaluated.filter(
    (operation) => operation.base.clientFailure,
  ).length;

  return {
    id: definition.id,
    name: definition.name,
    shortName: definition.shortName,
    description: definition.description,
    totalOperations: operations.length,
    totalAttempts: evaluated.reduce(
      (sum, operation) => sum + operation.plans.length,
      0,
    ),
    retryAttempts: evaluated.reduce(
      (sum, operation) => sum + operation.retryAttempts,
      0,
    ),
    concurrentReplays: operations.filter(
      (operation) => operation.concurrentReplay,
    ).length,
    duplicateSideEffects,
    duplicateOperations: evaluated.filter(
      (operation) => operation.committedCount > 1,
    ).length,
    duplicateValueDollars:
      duplicateSideEffects * config.operationValueDollars,
    dedupeHits: evaluated.reduce(
      (sum, operation) => sum + operation.dedupeHits,
      0,
    ),
    conflictAttempts: evaluated.reduce(
      (sum, operation) => sum + operation.conflictAttempts,
      0,
    ),
    clientFailures,
    apparentSuccessPercent: round(
      ((operations.length - clientFailures) /
        Math.max(1, operations.length)) *
        100,
      3,
    ),
    p99OperationLatencyMs: round(
      percentile(
        evaluated.map((operation) => operation.clientLatencyMs),
        99,
      ),
      1,
    ),
    maxSideEffectsPerOperation: Math.max(
      1,
      ...evaluated.map((operation) => operation.committedCount),
    ),
    timeline: buildTimeline(config, evaluated),
    events: buildEvents(config, evaluated),
  };
}

export function simulate(
  input: SimulationConfig = DEFAULT_CONFIG,
): SimulationResult {
  const config = sanitize(input);
  const operations = buildOperations(config);
  return {
    config,
    strategies: STRATEGIES.map((definition) =>
      runStrategy(config, operations, definition),
    ),
  };
}
