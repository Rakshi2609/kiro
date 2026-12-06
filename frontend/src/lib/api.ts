export const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
export const WA_GATEWAY_URL =
  process.env.NEXT_PUBLIC_WA_GATEWAY_URL || "http://localhost:3001";

export interface ThreadSummary {
  id: string;
  title: string;
  status: string;
  summary: string;
  last_activity_at: string;
  customer: {
    id: string;
    name: string;
    business_name: string;
    phone_jid: string;
    preferred_language: string;
    credit_limit: number;
    outstanding_balance: number;
  } | null;
  latest_order: {
    id: string;
    status: string;
    total_amount: number;
    guard_status: string;
  } | null;
  latest_message: {
    input_format: string;
    gatekeeper_decision: string | null;
    detected_language: string;
    preview: string;
  } | null;
}

export interface ThreadDetail {
  thread: {
    id: string;
    title: string;
    status: string;
    summary: string;
    last_activity_at: string;
  };
  customer: {
    id: string;
    name: string;
    business_name: string;
    phone_jid: string;
    city: string;
    preferred_language: string;
    credit_limit: number;
    outstanding_balance: number;
  } | null;
  messages: Array<{
    id: string;
    direction: string;
    input_format: string;
    detected_language: string;
    raw_text: string;
    normalized_text: string;
    gatekeeper_decision: string | null;
    gatekeeper_confidence: number | null;
    gatekeeper_reason: string | null;
    created_at: string;
  }>;
  orders: Array<{
    id: string;
    status: string;
    total_amount: number;
    structured_json: {
      items?: Array<{
        status: string;
        raw_name: string;
        sku_code?: string;
        name?: string;
        pack_size?: string;
        qty: number;
        filled_qty?: number;
        fill_status?: string;
        unit?: string;
        unit_price?: number;
        line_total?: number;
        confidence: number;
        clarification_question?: string;
        candidates?: Array<{ sku_code: string; name: string; confidence: number }>;
      }>;
      credit_check?: {
        credit_limit: number;
        outstanding_balance: number;
        available_credit: number;
        passed: boolean;
      };
      clarifications?: string[];
      detected_language?: string;
      gatekeeper_decision?: string;
    };
    rule_explanation: string;
    guard_status: string;
    guard_reason: string;
    draft_reply: string;
    approved_by: string | null;
    approved_at: string | null;
    created_at: string;
  }>;
  traces: Array<{
    id: string;
    step_name: string;
    provider: string;
    latency_ms: number;
    payload: Record<string, unknown>;
    created_at: string;
  }>;
}

export interface HealthStatus {
  status: string;
  sie_configured: boolean;
  gemini_configured: boolean;
  gemini_decision_model: string;
  demo_fallback_mode: boolean;
  database_backend: string;
  whatsapp_gateway: {
    status: string;
    sessionId?: string;
    connectedUser?: { id?: string; name?: string } | null;
  };
}

export interface CatalogItem {
  sku_code: string;
  name: string;
  category: string;
  pack_size: string;
  unit: string;
  unit_price: number;
  stock_qty: number;
  aliases: string[];
}

export interface CustomerLedger {
  id: string;
  name: string;
  business_name: string;
  phone_jid: string;
  city: string;
  preferred_language: string;
  credit_limit: number;
  outstanding_balance: number;
  available_credit: number;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch(`${BACKEND_URL}/api/v1/health`, { cache: "no-store" });
  if (!res.ok) throw new Error("Backend offline");
  return res.json();
}

export async function fetchThreads(): Promise<ThreadSummary[]> {
  const res = await fetch(`${BACKEND_URL}/api/v1/threads`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load threads");
  return res.json();
}

export async function fetchThreadDetail(threadId: string): Promise<ThreadDetail> {
  const res = await fetch(`${BACKEND_URL}/api/v1/threads/${threadId}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to load thread detail");
  return res.json();
}

export async function fetchCatalog(): Promise<CatalogItem[]> {
  const res = await fetch(`${BACKEND_URL}/api/v1/catalog`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load catalog");
  return res.json();
}

export async function fetchCustomers(): Promise<CustomerLedger[]> {
  const res = await fetch(`${BACKEND_URL}/api/v1/customers`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load customers");
  return res.json();
}

export async function runDemoCase(caseId: string) {
  const res = await fetch(`${BACKEND_URL}/api/v1/demo-cases/${caseId}`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function simulateMessage(formData: FormData) {
  const res = await fetch(`${BACKEND_URL}/api/v1/simulate`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function approveOrder(
  orderId: string,
  overrideReply?: string,
  approvedBy = "Distributor Ops"
) {
  const res = await fetch(`${BACKEND_URL}/api/v1/orders/${orderId}/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      approved_by: approvedBy,
      override_reply: overrideReply,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Approval failed" }));
    throw new Error(err.detail || "Approval failed");
  }
  return res.json();
}

export async function rejectOrder(orderId: string) {
  const res = await fetch(`${BACKEND_URL}/api/v1/orders/${orderId}/reject`, {
    method: "POST",
  });
  if (!res.ok) throw new Error("Reject failed");
  return res.json();
}
