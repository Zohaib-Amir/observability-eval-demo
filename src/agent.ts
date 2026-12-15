import { AIMessage, ToolMessage, createAgent, fakeModel, type BaseMessage } from "langchain";
import type { Target } from "./harness.ts";
import { getOrderV1, getOrderV2, getPolicy } from "./tools.ts";

export type AgentVersion = "v1" | "v2";

// fakeModel consumes one queued response per model call; this caps the turns.
const MAX_MODEL_TURNS = 6;
const ORDER_ID = /\b\d{4}\b/g;

type PlannedCall = { name: string; args: Record<string, unknown> };

/**
 * Deterministic stand-in for an LLM, so that every difference between two
 * runs comes from the agent code, not from sampling. Rules:
 * 1. On a user question, pick tools by keyword (order ids, "return", "shipping").
 * 2. If a tool call failed, retry it once with the same arguments.
 * 3. Otherwise answer by restating the tool results.
 */
export function scriptedReply(messages: BaseMessage[]): AIMessage {
  const last = messages.at(-1);
  if (last && ToolMessage.isInstance(last)) return replyToToolResults(messages);

  const question = last?.text ?? "";
  const calls: PlannedCall[] = [];
  for (const [orderId] of question.matchAll(ORDER_ID)) {
    calls.push({ name: "get_order", args: { order_id: orderId } });
  }
  if (/\breturn/i.test(question)) calls.push({ name: "get_policy", args: { topic: "returns" } });
  if (/\bshipping\b/i.test(question)) calls.push({ name: "get_policy", args: { topic: "shipping" } });

  if (calls.length === 0) {
    return new AIMessage("I can help with orders and store policies. Please include your order number.");
  }
  return withToolCalls(calls, messages.length);
}

function replyToToolResults(messages: BaseMessage[]): AIMessage {
  const lastAiIndex = messages.findLastIndex((m) => AIMessage.isInstance(m));
  const lastAi = messages[lastAiIndex] as AIMessage;
  const results = messages.slice(lastAiIndex + 1).filter((m) => ToolMessage.isInstance(m));
  const toolTurns = messages.filter((m) => AIMessage.isInstance(m) && m.tool_calls?.length).length;

  const failedIds = new Set(results.filter((r) => r.status === "error").map((r) => r.tool_call_id));
  if (failedIds.size > 0 && toolTurns < 2) {
    const retries = (lastAi.tool_calls ?? []).filter((c) => c.id && failedIds.has(c.id));
    return withToolCalls(retries.map(({ name, args }) => ({ name, args })), messages.length);
  }

  const parts = results.map((r) =>
    r.status === "error" ? `I could not look that up (${r.text.split("\n")[0]}).` : restate(r.text),
  );
  return new AIMessage(parts.join(" "));
}

// Tool results that are JSON objects are restated as "key: value" pairs.
function restate(text: string): string {
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object") {
      return Object.entries(value).map(([k, v]) => `${k}: ${v}`).join(", ") + ".";
    }
  } catch {
    // not JSON, use as is
  }
  return text;
}

function withToolCalls(calls: PlannedCall[], turn: number): AIMessage {
  return new AIMessage({
    content: "",
    tool_calls: calls.map((c, i) => ({ ...c, id: `call_${turn}_${i}`, type: "tool_call" as const })),
  });
}

export function createSupportAgent(version: AgentVersion) {
  const model = fakeModel();
  for (let i = 0; i < MAX_MODEL_TURNS; i++) model.respond((messages) => scriptedReply(messages));
  return createAgent({
    model,
    tools: [version === "v1" ? getOrderV1 : getOrderV2, getPolicy],
    name: `support_agent_${version}`,
  });
}

/** Wraps an agent version as an eval target: question in, final answer out. */
export function supportAgentTarget(version: AgentVersion): Target {
  return async (input, config) => {
    // A fresh agent per example, because the fake model's response queue is single-use.
    const agent = createSupportAgent(version);
    const state = await agent.invoke({ messages: [{ role: "user", content: input }] }, config);
    return state.messages.at(-1)?.text ?? "";
  };
}
