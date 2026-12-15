import { modelCallCount } from "./evaluators.ts";
import type { Experiment, ExperimentRow } from "./harness.ts";

export type Change = "improved" | "regressed" | "mixed" | "same";

export interface RowComparison {
  id: string;
  before: Record<string, boolean>;
  after: Record<string, boolean>;
  modelCalls: [number, number];
  change: Change;
  answers: [string, string];
  /** Evaluator comments for failing scores: [baseline, candidate]. */
  notes: [string[], string[]];
}

export interface Comparison {
  baseline: string;
  candidate: string;
  keys: string[];
  rows: RowComparison[];
  /** Number of passing examples per evaluator: [baseline, candidate]. */
  passed: Record<string, [number, number]>;
}

/**
 * Pairs the two experiments by example id. A row is "improved" or "regressed"
 * if any evaluator flipped, and "mixed" if both happened, so a regression
 * stays visible even when the totals go up.
 */
export function compareExperiments(baseline: Experiment, candidate: Experiment): Comparison {
  const keys = baseline.rows[0]?.scores.map((s) => s.key) ?? [];
  const candidateRows = new Map(candidate.rows.map((row) => [row.example.id, row]));
  const rows = baseline.rows.map((b): RowComparison => {
    const c = candidateRows.get(b.example.id);
    if (!c) throw new Error(`${candidate.name} has no result for example ${b.example.id}`);
    const before = passMap(b);
    const after = passMap(c);
    const better = keys.some((k) => !before[k] && after[k]);
    const worse = keys.some((k) => before[k] && !after[k]);
    return {
      id: b.example.id,
      before,
      after,
      modelCalls: [modelCallCount(b.run.trace), modelCallCount(c.run.trace)],
      change: better && worse ? "mixed" : worse ? "regressed" : better ? "improved" : "same",
      answers: [b.run.error ?? b.run.answer, c.run.error ?? c.run.answer],
      notes: [failNotes(b), failNotes(c)],
    };
  });
  const count = (k: string, side: "before" | "after") => rows.filter((r) => r[side][k]).length;
  const passed = Object.fromEntries(
    keys.map((k): [string, [number, number]] => [k, [count(k, "before"), count(k, "after")]]),
  );
  return { baseline: baseline.name, candidate: candidate.name, keys, rows, passed };
}

const passMap = (row: ExperimentRow) => Object.fromEntries(row.scores.map((s) => [s.key, s.pass]));
const failNotes = (row: ExperimentRow) =>
  row.scores.filter((s) => !s.pass).map((s) => `${s.key}: ${s.comment ?? "failed"}`);

const mark = (pass: boolean) => (pass ? "pass" : "FAIL");

/** Plain-text table: one row per example, one "before->after" column per evaluator. */
export function renderTable(cmp: Comparison): string {
  const header = ["example", ...cmp.keys, "model_calls", "change"];
  const body = cmp.rows.map((r) => [
    r.id,
    ...cmp.keys.map((k) => `${mark(r.before[k])}->${mark(r.after[k])}`),
    `${r.modelCalls[0]}->${r.modelCalls[1]}`,
    r.change,
  ]);
  const calls = (i: 0 | 1) => cmp.rows.reduce((sum, r) => sum + r.modelCalls[i], 0);
  const totals = [
    `passed (of ${cmp.rows.length})`,
    ...cmp.keys.map((k) => `${cmp.passed[k][0]}->${cmp.passed[k][1]}`),
    `${calls(0)}->${calls(1)}`,
    "",
  ];
  const rows = [header, ...body, totals];
  const widths = header.map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd()).join("\n");
}

/** Before/after answers for every example whose scores changed, with the failing checks. */
export function renderChanges(cmp: Comparison): string {
  const changed = cmp.rows.filter((r) => r.change !== "same");
  if (changed.length === 0) return "No example changed.";
  return changed
    .map((r) => {
      const side = (label: string, i: 0 | 1) =>
        [`  ${label} ${r.answers[i]}`, ...r.notes[i].map((n) => `          ${n}`)].join("\n");
      return [`${r.id} (${r.change})`, side("before:", 0), side("after: ", 1)].join("\n");
    })
    .join("\n\n");
}
