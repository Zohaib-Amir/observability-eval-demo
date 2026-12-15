# observability-eval-demo

An eval harness that runs two versions of a toy order-support agent on the same sample questions, records each run's trace, scores the answers and the traces, and prints a before/after table.

Built on [LangChain.js](https://github.com/langchain-ai/langchainjs): `createAgent` ([docs](https://js.langchain.com/docs/get_started/quickstart); it runs on [LangGraph.js](https://github.com/langchain-ai/langgraphjs)), the `fakeModel` test model ([docs](https://docs.langchain.com/oss/javascript/langchain/test/unit-testing)), and `RunCollectorCallbackHandler` from `@langchain/core`. No API keys or network calls.

## Run

```sh
npm install
npm test
npm run start
```

## What the output shows

The baseline uses `get_order` v1, which returns raw JSON and throws on unknown ids. The candidate uses v2, which returns a summary in dollars but drops the tracking number. Each example gets three checks: the answer contains the reference facts, the tool calls in the trace match the reference, and no tool run errored. Excerpt from `npm run start`:

```text
example             answer      trajectory  tool_errors  model_calls  change
order-status        pass->FAIL  pass->pass  pass->pass   2->2         regressed
order-total         FAIL->pass  pass->pass  pass->pass   2->2         improved
unknown-order       pass->pass  FAIL->pass  FAIL->pass   3->2         improved
refund-status       FAIL->pass  pass->pass  pass->pass   2->2         improved
passed (of 8)       6->7        7->8        7->8         16->15
```

The totals go up, but the row-by-row diff still shows a regression. `out/<experiment>/traces.jsonl` has one line per run (agent, model call, tool call), linked by `parentId`. `out/comparison.md` has the full table and the before/after answers.

## Rough edges

- The model is `fakeModel` with a keyword-based reply function (`src/agent.ts`). It ignores prompts, so every difference comes from the tool code. All data in `data/` is made up.
- The checks are string and tool-sequence matches. There is no LLM judge.
- A real model would need repeated runs per version and pass rates, not one pass/fail.
- Traces are only written locally.
