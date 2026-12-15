import assert from "node:assert/strict";
import { test } from "node:test";
import { compareExperiments, renderTable } from "../src/compare.ts";
import { answerFacts, defaultEvaluators, noToolErrors, toolTrajectory } from "../src/evaluators.ts";
import type { Example, Experiment, RunRecord } from "../src/harness.ts";
import type { TraceRun } from "../src/trace.ts";

const example: Example = {
  id: "ex",
  input: "Where is order 1001?",
  expected: { mustInclude: ["shipped", "TRK-1001"], tools: ["get_order"] },
};

function span(runType: string, name: string, extra: Partial<TraceRun> = {}): TraceRun {
  return { id: name, parentId: null, traceId: "t", depth: 1, name, runType, startTime: "", durationMs: 0, ...extra };
}

function record(answer: string, trace: TraceRun[], error?: string): RunRecord {
  return { exampleId: "ex", answer, trace, error };
}

const cleanTrace = [
  span("llm", "model", { toolCalls: ["get_order"] }),
  span("tool", "get_order"),
  span("llm", "model", { toolCalls: [] }),
];

test("answerFacts is case-insensitive and names missing facts", () => {
  assert.equal(answerFacts(record("Order 1001 is SHIPPED, tracking trk-1001", []), example).pass, true);
  const miss = answerFacts(record("Order 1001 is shipped.", []), example);
  assert.equal(miss.pass, false);
  assert.equal(miss.comment, 'missing "TRK-1001"');
});

test("answerFacts fails a run that raised, whatever the answer", () => {
  const score = answerFacts(record("shipped TRK-1001", [], "boom"), example);
  assert.deepEqual(score, { key: "answer", pass: false, comment: "boom" });
});

test("toolTrajectory reads tool calls from llm runs and rejects retries", () => {
  assert.equal(toolTrajectory(record("", cleanTrace), example).pass, true);
  const retried = [span("llm", "m1", { toolCalls: ["get_order"] }), span("llm", "m2", { toolCalls: ["get_order"] })];
  const score = toolTrajectory(record("", retried), example);
  assert.equal(score.pass, false);
  assert.equal(score.comment, "called [get_order, get_order]");
  assert.equal(toolTrajectory(record("", []), example).pass, false);
});

test("noToolErrors counts errored tool runs even when the answer is fine", () => {
  assert.equal(noToolErrors(record("ok", cleanTrace), example).pass, true);
  const trace = [...cleanTrace, span("tool", "get_order", { error: "Order 9999 not found" })];
  assert.deepEqual(noToolErrors(record("ok", trace), example), {
    key: "tool_errors",
    pass: false,
    comment: "1 failed: Order 9999 not found",
  });
});

function experiment(name: string, answers: Record<string, string>): Experiment {
  const examples: Example[] = [
    { id: "a", input: "", expected: { mustInclude: ["x"], tools: ["get_order"] } },
    { id: "b", input: "", expected: { mustInclude: ["y"], tools: ["get_order"] } },
  ];
  return {
    name,
    rows: examples.map((ex) => {
      const run = record(answers[ex.id], cleanTrace);
      return { example: ex, run, scores: defaultEvaluators.map((e) => e(run, ex)) };
    }),
  };
}

test("compareExperiments flags a regression even when totals stay level", () => {
  const before = experiment("before", { a: "x", b: "nothing" });
  const after = experiment("after", { a: "nothing", b: "y" });
  const cmp = compareExperiments(before, after);
  assert.deepEqual(cmp.rows.map((r) => r.change), ["regressed", "improved"]);
  assert.deepEqual(cmp.passed.answer, [1, 1]);
  assert.match(renderTable(cmp), /^a\s+pass->FAIL\s+pass->pass\s+pass->pass\s+2->2\s+regressed$/m);
});

test("compareExperiments refuses experiments with different examples", () => {
  const before = experiment("before", { a: "x", b: "y" });
  const after = { ...experiment("after", { a: "x", b: "y" }), rows: [] };
  assert.throws(() => compareExperiments(before, after), /after has no result for example a/);
});
