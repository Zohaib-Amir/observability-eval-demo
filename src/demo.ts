import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { supportAgentTarget } from "./agent.ts";
import { compareExperiments } from "./compare.ts";
import { defaultEvaluators } from "./evaluators.ts";
import { runExperiment, type Example, type Experiment } from "./harness.ts";

export function loadExamples(): Example[] {
  const url = new URL("../data/sample-dataset.json", import.meta.url);
  return (JSON.parse(readFileSync(url, "utf8")) as { examples: Example[] }).examples;
}

/** baseline: the agent with get_order v1. candidate: the same agent with get_order v2. */
export async function runDemo() {
  const examples = loadExamples();
  const baseline = await runExperiment("baseline", supportAgentTarget("v1"), examples, defaultEvaluators);
  const candidate = await runExperiment("candidate", supportAgentTarget("v2"), examples, defaultEvaluators);
  return { baseline, candidate, comparison: compareExperiments(baseline, candidate) };
}

/**
 * Writes, per experiment, traces.jsonl (one run per line, linked by parentId)
 * and results.json (answer and scores per example), plus the comparison report.
 */
export function writeOutputs(dir: string, experiments: Experiment[], report: string): void {
  rmSync(dir, { recursive: true, force: true });
  for (const { name, rows } of experiments) {
    const expDir = join(dir, name);
    mkdirSync(expDir, { recursive: true });
    const lines = rows.flatMap(({ run }) =>
      run.trace.map((span) => JSON.stringify({ experiment: name, exampleId: run.exampleId, ...span })),
    );
    writeFileSync(join(expDir, "traces.jsonl"), lines.join("\n") + "\n");
    const results = rows.map(({ example, run, scores }) => ({
      exampleId: example.id,
      input: example.input,
      answer: run.answer,
      error: run.error,
      scores,
    }));
    writeFileSync(join(expDir, "results.json"), JSON.stringify(results, null, 2) + "\n");
  }
  writeFileSync(join(dir, "comparison.md"), report);
}
