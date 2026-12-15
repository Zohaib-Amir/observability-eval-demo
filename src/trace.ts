import { AIMessage, ToolMessage } from "langchain";
import type { RunCollectorCallbackHandler } from "@langchain/core/tracers/run_collector";

type Run = RunCollectorCallbackHandler["tracedRuns"][number];

/** One run (span) from a LangChain run tree, flattened for JSONL output and evaluators. */
export interface TraceRun {
  id: string;
  parentId: string | null;
  traceId: string;
  depth: number;
  name: string;
  runType: string;
  startTime: string;
  durationMs: number | null;
  error?: string;
  /** llm runs: names of the tools the model asked for. */
  toolCalls?: string[];
  /** tool runs: the arguments the tool received. */
  toolArgs?: unknown;
  /** llm runs: message text. tool runs: the tool result. */
  output?: string;
}

/** Depth-first flatten, so runs appear in the order they started under each parent. */
export function flattenRuns(roots: Run[]): TraceRun[] {
  const out: TraceRun[] = [];
  const visit = (run: Run, parentId: string | null, traceId: string, depth: number) => {
    const start = new Date(run.start_time ?? 0).getTime();
    out.push({
      id: run.id,
      parentId,
      traceId,
      depth,
      name: run.name,
      runType: run.run_type,
      startTime: new Date(start).toISOString(),
      durationMs: run.end_time === undefined ? null : new Date(run.end_time).getTime() - start,
      ...runDetails(run),
    });
    for (const child of run.child_runs ?? []) visit(child, run.id, traceId, depth + 1);
  };
  for (const root of roots) visit(root, null, root.id, 0);
  return out;
}

function runDetails(run: Run): Partial<TraceRun> {
  const details: Partial<TraceRun> = {};
  if (run.error) details.error = String(run.error).split("\n")[0];
  if (run.run_type === "llm") {
    const message: unknown = run.outputs?.generations?.[0]?.[0]?.message;
    if (AIMessage.isInstance(message)) {
      details.toolCalls = (message.tool_calls ?? []).map((c) => c.name);
      details.output = message.text;
    }
  }
  if (run.run_type === "tool") {
    details.toolArgs = run.inputs;
    const result: unknown = run.outputs?.output;
    if (ToolMessage.isInstance(result)) details.output = result.text;
    else if (result !== undefined) details.output = String(result);
  }
  return details;
}
