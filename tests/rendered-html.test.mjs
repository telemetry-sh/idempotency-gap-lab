import assert from "node:assert/strict";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, {
      headers: {
        accept: path.startsWith("/api/") ? "application/json" : "text/html",
      },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the complete lab and metadata", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(
    html,
    /<title>Idempotency Gap Lab — Retries without duplicate effects<\/title>/i,
  );
  assert.match(html, /RETRIED ONCE\./);
  assert.match(html, /CHARGED TWICE\./);
  assert.match(html, /Lost success response/);
  assert.match(html, /Commit every attempt/);
  assert.match(html, /Cache the result/);
  assert.match(html, /Reject duplicates/);
  assert.match(html, /Record \+ replay/);
  assert.match(html, /Count distinct side effects per operation/);
  assert.match(html, /At-least-once delivery needs/);
  assert.match(html, /og\.png/);
  assert.doesNotMatch(html, /Your site is taking shape|Building your site/);
});

test("serves a seeded simulation API", async () => {
  const response = await render("/api/simulate");
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.config.seed, 3197);
  assert.equal(body.strategies.length, 4);
  assert.equal(body.strategies[0].id, "unkeyed");
  assert.ok(body.strategies[0].duplicateSideEffects > 0);
  assert.equal(body.strategies[3].duplicateSideEffects, 0);
});
