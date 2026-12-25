import { createHmac, timingSafeEqual } from "node:crypto";
import { env, production, limited } from "./config.js";
const {
  RAZORPAY_KEY_ID: key,
  RAZORPAY_KEY_SECRET: secret,
  RAZORPAY_WEBHOOK_SECRET: webhook,
  PAYMENT_MODE: mode = "test",
} = process.env;
const enabled =
  mode === "test" && key?.startsWith("rzp_test_") && secret && webhook;
const simulated = mode === "simulation" && (limited || !production);
if (
  (!simulated &&
    !["mock", "test"].includes(mode) &&
    !(limited && mode === "disabled")) ||
  (!simulated && !enabled && production && !(limited && mode === "disabled")) ||
  (env.NODE_ENV !== "test" &&
    mode === "test" &&
    (key || secret || webhook) &&
    !enabled)
)
  throw Error(
    "Configure all Razorpay test credentials or use development mock mode",
  );
export const gatewayMode = simulated
  ? "simulation"
  : enabled
    ? "razorpay"
    : limited
      ? "disabled"
      : "mock";
export const publicKey = enabled ? key : undefined;
export function signed(body: Buffer | string, signature: string, hook = false) {
  const signingKey = hook ? webhook : secret;
  if (!enabled || !signingKey || !/^[a-f0-9]{64}$/i.test(signature))
    return false;
  return timingSafeEqual(
    createHmac("sha256", signingKey).update(body).digest(),
    Buffer.from(signature, "hex"),
  );
}
type Payment = {
  id: string;
  order_id: string;
  status: string;
  amount: number;
  currency: string;
  captured: boolean;
};
type Refund = {
  id: string;
  status: string;
  amount: number;
  payment_id: string;
};
async function call<T>(
  path: string,
  data?: object,
  retryKey?: string,
): Promise<T> {
  if (!enabled) throw Error("Razorpay test mode unavailable");
  const response = await fetch("https://api.razorpay.com/v1/" + path, {
    method: data ? "POST" : "GET",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization:
        "Basic " + Buffer.from(key + ":" + secret).toString("base64"),
      "Content-Type": "application/json",
      ...(retryKey ? { "X-Refund-Idempotency": retryKey } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok)
    throw Object.assign(
      Error("Payment service unavailable. Check order status before retrying."),
      { status: 502 },
    );
  return response.json() as Promise<T>;
}
export const createIntent = (amount: number, receipt: string) =>
  call<{ id: string; amount: number; currency: string }>("orders", {
    amount,
    currency: "INR",
    receipt,
  });
export const fetchPayment = (id: string) =>
  call<Payment>("payments/" + encodeURIComponent(id));
export const payments = (order: string) =>
  call<{ items: Payment[] }>(
    "orders/" + encodeURIComponent(order) + "/payments",
  );
export const refund = (
  payment: string,
  amount: number,
  receipt: string,
  existing?: string,
) =>
  existing
    ? call<Refund>("refunds/" + encodeURIComponent(existing))
    : call<Refund>(
        "payments/" + encodeURIComponent(payment) + "/refund",
        { amount, receipt },
        receipt,
      );
