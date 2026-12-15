import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgent, fakeModel } from "langchain";
import { supportAgentTarget } from "../src/agent.ts";
import { loadExamples, runDemo } from "../src/demo.ts";
import { defaultEvaluators, modelCallCount, requestedTools } from "../src/evaluators.ts";
import { runExperiment, type Target } from "../src/harness.ts";
import { getPolicy } from "../src/tools.ts";

const byId = (id: string) => {
  const example = loadExamples().find((e) => e.id === id);
  assert.ok(example, `no example ${id}`);
  return example;
};

test("baseline agent: the trace records both failed get_order calls", async () => {
  const exp = await runExperiment("baseline", supportAgentTarget("v1"), [byId("unknown-order")], defaultEvaluators);
  const { run, scores } = exp.rows[0];

  const root = run.trace[0];
  assert.equal(root.name, "support_agent_v1");
  assert.equal(root.parentId, null);
  assert.ok(run.trace.every((r) => r.traceId === root.id));

  const toolRuns = run.trace.filter((r) => r.runType === "tool");
  assert.deepEqual(toolRuns.map((r) => [r.name, r.error]), [
    ["get_order", "Order 9999 not found"],
    ["get_order", "Order 9999 not found"],
  ]);
  assert.deepEqual(toolRuns[0].toolArgs, { order_id: "9999" });
  assert.deepEqual(requestedTools(run.trace), ["get_order", "get_order"]);
  assert.equal(modelCallCount(run.trace), 3);

  assert.equal(run.answer, "I could not look that up (Error: Order 9999 not found).");
  assert.deepEqual(scores.map((s) => [s.key, s.pass]), [
    ["answer", true],
    ["trajectory", false],
    ["tool_errors", false],
  ]);
});

test("candidate agent: same question, one clean tool call", async () => {
  const exp = await runExperiment("candidate", supportAgentTarget("v2"), [byId("unknown-order")], defaultEvaluators);
  const { run, scores } = exp.rows[0];
  assert.equal(run.answer, "Order 9999 was not found.");
  assert.deepEqual(requestedTools(run.trace), ["get_order"]);
  assert.ok(scores.every((s) => s.pass));
});

test("demo: candidate improves three examples and regresses one", async () => {
  const { comparison } = await runDemo();
  const changes = Object.fromEntries(comparison.rows.map((r) => [r.id, r.change]));
  assert.deepEqual(changes, {
    "order-status": "regressed",
    "order-total": "improved",
    "return-policy": "same",
    "return-eligibility": "same",
    "unknown-order": "improved",
    greeting: "same",
    "refund-status": "improved",
    "shipping-time": "same",
  });
  assert.deepEqual(comparison.passed, {
    answer: [6, 7],
    trajectory: [7, 8],
    tool_errors: [7, 8],
  });
  const regressed = comparison.rows.find((r) => r.id === "order-status");
  assert.deepEqual(regressed?.notes[1], ['answer: missing "TRK-1001"']);
});

test("a looping agent fails its own row and the experiment continues", async () => {
  const model = fakeModel();
  for (let i = 0; i < 20; i++) model.respondWithTools([{ name: "get_policy", args: { topic: "returns" } }]);
  const looping = createAgent({ model, tools: [getPolicy] });
  const target: Target = async (input, config) => {
    if (input !== "loop") return "fine";
    const state = await looping.invoke({ messages: [{ role: "user", content: input }] }, config);
    return state.messages.at(-1)?.text ?? "";
  };
  const examples = [
    { id: "loops", input: "loop", expected: { mustInclude: [], tools: [] } },
    { id: "ok", input: "hello", expected: { mustInclude: ["fine"], tools: [] } },
  ];

  const exp = await runExperiment("looping", target, examples, defaultEvaluators, { recursionLimit: 5 });

  const [loops, ok] = exp.rows;
  assert.match(loops.run.error ?? "", /^GraphRecursionError: no answer within recursionLimit=5/);
  assert.equal(loops.scores[0].pass, false);
  assert.ok(loops.run.trace.length > 0, "trace is kept for the failed run");
  assert.ok(loops.run.trace[0].error, "root run records the error");
  assert.equal(ok.run.answer, "fine");
  assert.equal(ok.scores[0].pass, true);
});
