import { readFileSync } from "node:fs";
import { tool } from "langchain";
import * as z from "zod";

interface Order {
  status: string;
  carrier?: string;
  tracking?: string;
  delivered_on?: string;
  total_cents?: number;
  refund_cents?: number;
}

const store = JSON.parse(
  readFileSync(new URL("../data/sample-store.json", import.meta.url), "utf8"),
) as { orders: Record<string, Order>; policies: Record<string, string> };

const orderSchema = z.object({
  order_id: z.string().describe("The 4-digit order id"),
});
const orderToolInfo = {
  name: "get_order",
  description: "Look up an order by its id.",
  schema: orderSchema,
};

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

// v1: returns the raw record and throws on unknown ids.
export const getOrderV1 = tool(({ order_id }) => {
  const order = store.orders[order_id];
  if (!order) throw new Error(`Order ${order_id} not found`);
  return JSON.stringify({ id: order_id, ...order });
}, orderToolInfo);

// v2: returns a readable summary with dollar amounts and reports unknown ids
// as a normal result. It no longer includes the carrier or tracking number.
export const getOrderV2 = tool(({ order_id }) => {
  const order = store.orders[order_id];
  if (!order) return `Order ${order_id} was not found.`;
  const parts = [`Order ${order_id} is ${order.status}.`];
  if (order.delivered_on) parts.push(`Delivered on ${order.delivered_on}.`);
  if (order.total_cents !== undefined) parts.push(`Total paid: ${usd(order.total_cents)}.`);
  if (order.refund_cents !== undefined) parts.push(`Refunded: ${usd(order.refund_cents)}.`);
  return parts.join(" ");
}, orderToolInfo);

export const getPolicy = tool(
  ({ topic }) => store.policies[topic] ?? `No policy found for "${topic}".`,
  {
    name: "get_policy",
    description: "Read a store policy.",
    schema: z.object({ topic: z.enum(["returns", "shipping"]) }),
  },
);
