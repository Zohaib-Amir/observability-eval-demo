import { renderChanges, renderTable } from "./compare.ts";
import { runDemo, writeOutputs } from "./demo.ts";

const OUT_DIR = "out";

const { baseline, candidate, comparison } = await runDemo();
const table = renderTable(comparison);
const changes = renderChanges(comparison);

console.log("Support agent eval on sample data (fake model, no API calls)");
console.log(`baseline = get_order v1, candidate = get_order v2, ${comparison.rows.length} examples\n`);
console.log(table);
console.log(`\n${changes}\n`);

writeOutputs(
  OUT_DIR,
  [baseline, candidate],
  `# ${comparison.baseline} -> ${comparison.candidate}\n\n\`\`\`text\n${table}\n\n${changes}\n\`\`\`\n`,
);
console.log(`Wrote ${OUT_DIR}/comparison.md and ${OUT_DIR}/<experiment>/{traces.jsonl,results.json}`);
