import type { Evaluator } from "./harness.ts";
import type { TraceRun } from "./trace.ts";

/** Tool names the model asked for, in order, read from the llm runs in the trace. */
export function requestedTools(trace: TraceRun[]): string[] {
  return trace.filter((r) => r.runType === "llm").flatMap((r) => r.toolCalls ?? []);
}

export function modelCallCount(trace: TraceRun[]): number {
  return trace.filter((r) => r.runType === "llm").length;
}

/** The final answer mentions every reference fact. */
export const answerFacts: Evaluator = (run, example) => {
  if (run.error) return { key: "answer", pass: false, comment: run.error };
  const answer = run.answer.toLowerCase();
  const missing = example.expected.mustInclude.filter((fact) => !answer.includes(fact.toLowerCase()));
  return {
    key: "answer",
    pass: missing.length === 0,
    comment: missing.length ? `missing ${missing.map((f) => JSON.stringify(f)).join(", ")}` : undefined,
  };
};

/**
 * The model asked for exactly the reference tools, in order. Read from the
 * trace, so a retry or an extra call fails it even when the answer is right.
 */
export const toolTrajectory: Evaluator = (run, example) => {
  const actual = requestedTools(run.trace);
  const pass = actual.join(",") === example.expected.tools.join(",");
  return { key: "trajectory", pass, comment: pass ? undefined : `called [${actual.join(", ")}]` };
};

/** No tool run in the trace ended in an error, even if the agent recovered afterwards. */
export const noToolErrors: Evaluator = (run) => {
  const failed = run.trace.filter((r) => r.runType === "tool" && r.error);
  return {
    key: "tool_errors",
    pass: failed.length === 0,
    comment: failed.length ? `${failed.length} failed: ${failed[0].error}` : undefined,
  };
};

export const defaultEvaluators: Evaluator[] = [answerFacts, toolTrajectory, noToolErrors];
