import type { RunnableConfig } from "@langchain/core/runnables";
import { RunCollectorCallbackHandler } from "@langchain/core/tracers/run_collector";
import { GraphRecursionError } from "@langchain/langgraph";
import { flattenRuns, type TraceRun } from "./trace.ts";

export interface Example {
  id: string;
  input: string;
  expected: {
    /** Facts the final answer must mention (case-insensitive). */
    mustInclude: string[];
    /** Tool names the model should call, in order. */
    tools: string[];
  };
}

/** The system under test: a question in, the final answer out. */
export type Target = (input: string, config: RunnableConfig) => Promise<string>;

export interface RunRecord {
  exampleId: string;
  answer: string;
  error?: string;
  trace: TraceRun[];
}

export interface Score {
  key: string;
  pass: boolean;
  comment?: string;
}

export type Evaluator = (run: RunRecord, example: Example) => Score;

export interface ExperimentRow {
  example: Example;
  run: RunRecord;
  scores: Score[];
}

export interface Experiment {
  name: string;
  rows: ExperimentRow[];
}

export interface ExperimentOptions {
  /** LangGraph superstep limit per run, so a looping agent fails one row instead of hanging. */
  recursionLimit?: number;
}

/**
 * Runs every example through the target with a run collector attached,
 * then scores the answer and the captured trace with each evaluator.
 */
export async function runExperiment(
  name: string,
  target: Target,
  examples: Example[],
  evaluators: Evaluator[],
  { recursionLimit = 12 }: ExperimentOptions = {},
): Promise<Experiment> {
  const rows: ExperimentRow[] = [];
  // Sequential on purpose: trace order and output stay reproducible.
  for (const example of examples) {
    const collector = new RunCollectorCallbackHandler({ exampleId: example.id });
    let answer = "";
    let error: string | undefined;
    try {
      answer = await target(example.input, {
        callbacks: [collector],
        recursionLimit,
        tags: [name],
        metadata: { experiment: name, example_id: example.id },
      });
    } catch (e) {
      // An exception fails this example; the rest of the experiment still runs.
      error =
        e instanceof GraphRecursionError
          ? `GraphRecursionError: no answer within recursionLimit=${recursionLimit}`
          : String(e).split("\n")[0];
    }
    const run: RunRecord = { exampleId: example.id, answer, error, trace: flattenRuns(collector.tracedRuns) };
    rows.push({ example, run, scores: evaluators.map((evaluate) => evaluate(run, example)) });
  }
  return { name, rows };
}
