"use client";

import { useMemo, useState, type CSSProperties } from "react";
import {
  DEFAULT_CONFIG,
  PRESETS,
  simulate,
  type SimulationConfig,
  type StrategyId,
} from "@/lib/simulation";

const PRESET_LABELS: Record<string, string> = {
  "lost-ack": "Lost success response",
  "mobile-flap": "Flapping mobile network",
  "double-submit": "Concurrent double-submit",
  "expired-key": "Expired idempotency key",
};

const STRATEGY_COLORS: Record<StrategyId, string> = {
  unkeyed: "#f05a45",
  cache: "#f0b84b",
  unique: "#64c8ff",
  transactional: "#72dfad",
};

const QUERY = `SELECT
  operation_id,
  idempotency_key,
  count(*) AS attempts,
  count_distinct(side_effect_id) AS side_effects,
  array_agg(commit_outcome ORDER BY attempt) AS outcomes,
  sum(side_effect_value_usd) AS committed_value
FROM payment_attempts
WHERE timestamp > now() - interval '10 minutes'
GROUP BY operation_id, idempotency_key
HAVING count_distinct(side_effect_id) > 1
ORDER BY side_effects DESC;`;

function compact(value: number) {
  return new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function money(value: number) {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: "USD",
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 0,
  }).format(value);
}

function duration(value: number) {
  if (value < 1_000) return `${Math.round(value)} ms`;
  return `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)} s`;
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="slider">
      <span className="slider-label">
        <span>{label}</span>
        <strong>
          {value.toLocaleString()}
          {unit}
        </strong>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="slider-bounds">
        <span>{min.toLocaleString()}</span>
        <span>
          {max.toLocaleString()}
          {unit}
        </span>
      </span>
    </label>
  );
}

export default function IdempotencyGapLab() {
  const [config, setConfig] = useState<SimulationConfig>({
    ...DEFAULT_CONFIG,
  });
  const [preset, setPreset] = useState("lost-ack");
  const [selectedId, setSelectedId] =
    useState<StrategyId>("unkeyed");
  const result = useMemo(() => simulate(config), [config]);
  const unkeyed = result.strategies[0];
  const transactional = result.strategies[3];
  const selected =
    result.strategies.find((strategy) => strategy.id === selectedId) ??
    unkeyed;
  const prevented = Math.max(
    0,
    unkeyed.duplicateSideEffects -
      transactional.duplicateSideEffects,
  );
  const chartMax = Math.max(
    1,
    ...selected.timeline.map((point) =>
      Math.max(
        point.duplicateSideEffects,
        point.dedupeHits,
        point.conflictAttempts,
      ),
    ),
  );

  const update = (key: keyof SimulationConfig, value: number) => {
    setPreset("custom");
    setConfig((current) => ({ ...current, [key]: value }));
  };

  const choosePreset = (value: string) => {
    setPreset(value);
    if (PRESETS[value]) setConfig({ ...PRESETS[value] });
  };

  const heroEvents = unkeyed.events.slice(0, 3);

  return (
    <main>
      <nav className="topbar" aria-label="Primary navigation">
        <a className="brand" href="#top">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
          </span>
          <span>IDEMPOTENCY GAP LAB</span>
        </a>
        <div className="nav-links">
          <a href="#model">Simulator</a>
          <a href="#evidence">Evidence</a>
          <a
            href="https://github.com/telemetry-sh/idempotency-gap-lab"
            target="_blank"
            rel="noreferrer"
          >
            Source ↗
          </a>
          <a
            className="telemetry-link"
            href="https://telemetry.sh"
            target="_blank"
            rel="noreferrer"
          >
            telemetry.sh ↗
          </a>
        </div>
      </nav>

      <section className="hero" id="top">
        <div className="hero-copy">
          <p className="eyebrow">SIDE-EFFECT SAFETY / SEEDED MODEL</p>
          <h1>
            RETRIED ONCE.
            <br />
            <em>CHARGED TWICE.</em>
          </h1>
          <p className="hero-lede">
            The first payment commits, but its success response disappears.
            The client retries. Both attempts look reasonable in isolation;
            together they create two side effects for one operation.
          </p>
          <a className="primary-action" href="#model">
            Lose the success response <span>↓</span>
          </a>
        </div>

        <div className="ledger-panel" aria-label="Duplicate payment attempt ledger">
          <div className="ledger-head">
            <span>OPERATION LEDGER / PAYMENT</span>
            <span><i /> DUPLICATE DETECTED</span>
          </div>
          <div className="operation-card">
            <div>
              <span>LOGICAL OPERATION</span>
              <strong>{heroEvents[0]?.operationId ?? "op_seeded"}</strong>
            </div>
            <div>
              <span>VALUE</span>
              <strong>{money(config.operationValueDollars)}</strong>
            </div>
          </div>
          <div className="attempt-flow">
            <div className="attempt-card">
              <span className="attempt-number">01</span>
              <div>
                <small>COMMIT OUTCOME</small>
                <strong>SIDE EFFECT CREATED</strong>
              </div>
              <b>{heroEvents[0]?.sideEffectId?.slice(-7) ?? "side_01"}</b>
            </div>
            <div className="lost-response">
              <i />
              <div>
                <span>200 OK</span>
                <strong>RESPONSE LOST</strong>
              </div>
              <i />
            </div>
            <div className="attempt-card duplicate-attempt">
              <span className="attempt-number">02</span>
              <div>
                <small>RETRY OUTCOME</small>
                <strong>SECOND SIDE EFFECT</strong>
              </div>
              <b>{heroEvents[1]?.sideEffectId?.slice(-7) ?? "side_02"}</b>
            </div>
          </div>
          <div className="duplicate-stamp">
            <span>DUPLICATE</span>
            <strong>ONE OPERATION / TWO COMMITS</strong>
          </div>
          <div className="ledger-total">
            <div>
              <span>APPARENT SUCCESS</span>
              <strong>{unkeyed.apparentSuccessPercent.toFixed(2)}%</strong>
            </div>
            <div>
              <span>DUPLICATE SIDE EFFECTS</span>
              <strong>{compact(unkeyed.duplicateSideEffects)}</strong>
            </div>
            <div>
              <span>EXTRA VALUE COMMITTED</span>
              <strong>{money(unkeyed.duplicateValueDollars)}</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="ticker" aria-label="Key lesson">
        <span>HTTP STATUS DESCRIBES AN ATTEMPT</span>
        <i />
        <span>CORRECTNESS BELONGS TO THE OPERATION</span>
        <i />
        <span>COUNT DISTINCT SIDE EFFECTS</span>
      </section>

      <section className="model-section" id="model">
        <header className="section-heading">
          <div>
            <span className="section-index">01 / DELIVERY MODEL</span>
            <h2>Make the response unreliable. Keep the operation correct.</h2>
          </div>
          <p>
            Every policy sees the same logical operations, response loss,
            retry schedule, and concurrent replays. Change the delivery
            conditions; attempts and committed outcomes recompute together.
          </p>
        </header>

        <div className="simulator">
          <aside className="controls">
            <div className="controls-head">
              <span>DELIVERY INPUTS</span>
              <span>SEED {config.seed}</span>
            </div>
            <label className="preset">
              <span>Scenario</span>
              <select
                value={preset}
                onChange={(event) => choosePreset(event.target.value)}
              >
                {Object.entries(PRESET_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
                {preset === "custom" && (
                  <option value="custom">Custom delivery</option>
                )}
              </select>
            </label>
            <Slider
              label="Operations"
              value={config.operationsPerMinute}
              min={100}
              max={3_000}
              step={100}
              unit="/min"
              onChange={(value) =>
                update("operationsPerMinute", value)
              }
            />
            <Slider
              label="Success response loss"
              value={config.responseLossPercent}
              min={0}
              max={20}
              step={0.5}
              unit="%"
              onChange={(value) =>
                update("responseLossPercent", value)
              }
            />
            <Slider
              label="Maximum retries"
              value={config.maxRetries}
              min={0}
              max={5}
              step={1}
              unit=""
              onChange={(value) => update("maxRetries", value)}
            />
            <Slider
              label="Retry delay"
              value={config.retryDelaySeconds}
              min={0.5}
              max={15}
              step={0.5}
              unit=" s"
              onChange={(value) =>
                update("retryDelaySeconds", value)
              }
            />
            <Slider
              label="Concurrent replay"
              value={config.concurrentReplayPercent}
              min={0}
              max={15}
              step={0.5}
              unit="%"
              onChange={(value) =>
                update("concurrentReplayPercent", value)
              }
            />
            <Slider
              label="Idempotency TTL"
              value={config.idempotencyTtlSeconds}
              min={1}
              max={120}
              step={1}
              unit=" s"
              onChange={(value) =>
                update("idempotencyTtlSeconds", value)
              }
            />
          </aside>

          <div className="results">
            <div className="strategy-tabs" role="tablist" aria-label="Idempotency policies">
              {result.strategies.map((strategy, index) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={strategy.id === selectedId}
                  className={strategy.id === selectedId ? "active" : ""}
                  key={strategy.id}
                  onClick={() => setSelectedId(strategy.id)}
                  style={
                    {
                      "--strategy": STRATEGY_COLORS[strategy.id],
                    } as CSSProperties
                  }
                >
                  <span>0{index + 1}</span>
                  <strong>{strategy.shortName}</strong>
                </button>
              ))}
            </div>

            <div className="selected-summary">
              <div>
                <span>SELECTED POLICY</span>
                <h3>{selected.name}</h3>
                <p>{selected.description}</p>
              </div>
              <span
                className="policy-chip"
                style={
                  {
                    "--strategy": STRATEGY_COLORS[selected.id],
                  } as CSSProperties
                }
              >
                {selected.duplicateSideEffects
                  ? `${selected.duplicateSideEffects} DUPLICATES`
                  : "ZERO DUPLICATES"}
              </span>
            </div>

            <div className="metric-grid">
              <div className="metric-card primary-metric">
                <span>DUPLICATE SIDE EFFECTS</span>
                <strong>{compact(selected.duplicateSideEffects)}</strong>
                <small>
                  across {compact(selected.totalOperations)} operations
                </small>
              </div>
              <div className="metric-card">
                <span>EXTRA COMMITTED VALUE</span>
                <strong>{money(selected.duplicateValueDollars)}</strong>
                <small>{selected.duplicateOperations} operations affected</small>
              </div>
              <div className="metric-card">
                <span>APPARENT SUCCESS</span>
                <strong>{selected.apparentSuccessPercent.toFixed(2)}%</strong>
                <small>{selected.clientFailures} exhausted retries</small>
              </div>
              <div className="metric-card">
                <span>OPERATION P99</span>
                <strong>{duration(selected.p99OperationLatencyMs)}</strong>
                <small>{compact(selected.retryAttempts)} retry attempts</small>
              </div>
            </div>

            <div className="timeline-card">
              <div className="timeline-head">
                <div>
                  <span>OUTCOMES / MINUTE</span>
                  <strong>
                    {selected.id === "unique"
                      ? "duplicate attempts rejected"
                      : selected.id === "transactional" ||
                          selected.id === "cache"
                        ? "repeated results replayed"
                        : "duplicate commits"}
                  </strong>
                </div>
                <div className="legend">
                  <span><i /> Duplicates</span>
                  <span><i /> Dedupe / conflict</span>
                </div>
              </div>
              <div className="outcome-chart" aria-label="Idempotency outcomes by minute">
                {selected.timeline.map((point) => {
                  const protectedOutcomes =
                    point.dedupeHits + point.conflictAttempts;
                  return (
                    <div
                      className="outcome-column"
                      key={`${selected.id}-${point.minute}`}
                      title={`minute ${point.minute}: ${point.duplicateSideEffects} duplicates, ${protectedOutcomes} protected`}
                    >
                      <div className="outcome-bars">
                        <i
                          className="duplicate-bar"
                          style={
                            {
                              "--bar-height": `${Math.max(
                                point.duplicateSideEffects ? 3 : 0,
                                (point.duplicateSideEffects / chartMax) *
                                  100,
                              )}%`,
                            } as CSSProperties
                          }
                        />
                        <i
                          className="protected-bar"
                          style={
                            {
                              "--bar-height": `${Math.max(
                                protectedOutcomes ? 3 : 0,
                                (protectedOutcomes / chartMax) * 100,
                              )}%`,
                              "--strategy": STRATEGY_COLORS[selected.id],
                            } as CSSProperties
                          }
                        />
                      </div>
                      <span>{point.minute}m</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="comparison">
          {result.strategies.map((strategy, index) => (
            <button
              type="button"
              key={strategy.id}
              className={strategy.id === selectedId ? "active" : ""}
              onClick={() => setSelectedId(strategy.id)}
              style={
                {
                  "--strategy": STRATEGY_COLORS[strategy.id],
                } as CSSProperties
              }
            >
              <span>POLICY 0{index + 1}</span>
              <strong>{strategy.shortName}</strong>
              <div>
                <span>
                  <b>{compact(strategy.duplicateSideEffects)}</b>
                  DUPLICATES
                </span>
                <span>
                  <b>{compact(strategy.dedupeHits)}</b>
                  REPLAYS
                </span>
                <span>
                  <b>{compact(strategy.conflictAttempts)}</b>
                  CONFLICTS
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="evidence-section" id="evidence">
        <header className="section-heading inverse">
          <div>
            <span className="section-index">02 / OPERATION EVIDENCE</span>
            <h2>Join attempts to the side effects they created.</h2>
          </div>
          <p>
            Attempt-level success cannot prove operation-level correctness.
            Preserve the operation ID, idempotency key, attempt number, commit
            outcome, response outcome, and side-effect identity together.
          </p>
        </header>

        <div className="attempt-console">
          <div className="console-head">
            <div>
              <span>ATTEMPT LEDGER</span>
              <strong>{selected.shortName}</strong>
            </div>
            <span><i /> SEEDED RUN</span>
          </div>
          <div className="attempt-row attempt-labels">
            <span>OPERATION</span>
            <span>TRY</span>
            <span>RESPONSE</span>
            <span>COMMIT OUTCOME</span>
            <span>SIDE EFFECT</span>
          </div>
          {selected.events.slice(0, 10).map((event, index) => (
            <div
              className={`attempt-row ${
                event.action === "duplicate_commit" ? "danger-row" : ""
              }`}
              key={`${event.operationId}-${event.attempt}-${index}`}
            >
              <span>{event.operationId.slice(-8)}</span>
              <strong>#{event.attempt}</strong>
              <span>{event.responseOutcome}</span>
              <strong>{event.action.replaceAll("_", " ")}</strong>
              <span>{event.sideEffectId?.slice(-8) ?? "—"}</span>
            </div>
          ))}
        </div>

        <div className="evidence-grid">
          <div className="attempt-chain">
            <div className="chain-head">
              <span>ONE OPERATION / ATTEMPT CHAIN</span>
              <strong>
                {selected.events[0]?.operationId ?? "seeded operation"}
              </strong>
            </div>
            <div className="chain-track">
              {selected.events
                .filter(
                  (event) =>
                    event.operationId === selected.events[0]?.operationId,
                )
                .map((event, index) => (
                  <div className="chain-attempt" key={`${event.attempt}-${index}`}>
                    <span>{event.attempt}</span>
                    <div>
                      <small>+{duration(event.offsetMs)}</small>
                      <strong>{event.action.replaceAll("_", " ")}</strong>
                      <em>{event.responseOutcome}</em>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          <div className="finding-card">
            <span className="finding-label">RUN FINDING</span>
            <h3>{compact(prevented)} duplicate commits become replays.</h3>
            <p>
              A transactional idempotency record preserves exactly one side
              effect for every logical operation in this run, even when the
              response path is unreliable.
            </p>
            <div className="finding-rule" />
            <p className="finding-note">
              Response caching helps delayed retries, but concurrent requests
              can race before the cached result exists.
            </p>
          </div>
        </div>

        <div className="query-section">
          <div className="query-copy">
            <span className="section-index">03 / QUERY CORRECTNESS</span>
            <h2>Count distinct side effects per operation.</h2>
            <p>
              Group by <code>operation_id</code>, not request ID. One
              high-cardinality join exposes duplicate money movement even when
              every attempt looks valid alone.
            </p>
            <a
              href="https://telemetry.sh"
              target="_blank"
              rel="noreferrer"
            >
              Explore event-native telemetry <span>↗</span>
            </a>
          </div>
          <div className="query-window">
            <div className="query-title">
              <span>DUPLICATE SIDE-EFFECT DETECTOR</span>
              <span>SQL</span>
            </div>
            <pre><code>{QUERY}</code></pre>
            <div className="query-output">
              <span>DUPLICATE OPERATIONS</span>
              <strong>{selected.duplicateOperations}</strong>
              <span>{money(selected.duplicateValueDollars)} extra value</span>
            </div>
          </div>
        </div>
      </section>

      <section className="lesson">
        <span>THE LESSON</span>
        <h2>
          At-least-once delivery needs
          <br />
          <em>exactly-once effects.</em>
        </h2>
        <p>
          Retries are a transport decision. Correctness is a data-model
          decision. Carry one logical operation identity across every attempt
          and make the side effect claim atomic.
        </p>
        <a
          href="https://telemetry.sh"
          target="_blank"
          rel="noreferrer"
        >
          Observe operations across attempts <span>↗</span>
        </a>
      </section>

      <footer>
        <a className="brand" href="#top">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
          </span>
          <span>IDEMPOTENCY GAP LAB</span>
        </a>
        <p>
          Deterministic teaching model. No real payments. Every strategy sees
          the same delivery failures.
        </p>
        <div>
          <a
            href="https://github.com/telemetry-sh/idempotency-gap-lab"
            target="_blank"
            rel="noreferrer"
          >
            GitHub ↗
          </a>
          <a href="https://telemetry.sh" target="_blank" rel="noreferrer">
            telemetry.sh ↗
          </a>
        </div>
      </footer>
    </main>
  );
}
