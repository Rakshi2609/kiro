export const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
export const WA_GATEWAY_URL =
  process.env.NEXT_PUBLIC_WA_GATEWAY_URL || "http://localhost:3001";

export interface AuthUser {
  id: string;
  name: string;
  business_name: string;
  phone_number: string;
  phone_jid: string;
  is_verified: boolean;
  wa_session_id: string;
}

const AUTH_TOKEN_KEY = "kiro_auth_token";
const AUTH_USER_KEY = "kiro_auth_user";

export function getStoredAuthToken(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(AUTH_TOKEN_KEY) || "";
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(AUTH_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function setStoredAuth(token: string, user: AuthUser) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(AUTH_TOKEN_KEY, token);
  window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event("kiro-auth-changed"));
}

export function clearStoredAuth() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(AUTH_TOKEN_KEY);
  window.localStorage.removeItem(AUTH_USER_KEY);
  window.dispatchEvent(new Event("kiro-auth-changed"));
}

function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getStoredAuthToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(url, { ...init, headers });
}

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
  cost_price?: number;
  margin_pct?: number;
  stock_qty: number;
  aliases: string[];
}

export interface DemandStockAlert {
  sku_code: string;
  name: string;
  category: string;
  unit: string;
  stock_qty: number;
  unit_cost: number;
  unit_price: number;
  recent_buyers_count: number;
  recent_orders_count: number;
  recent_units_requested: number;
  shortage_hits: number;
  lookback_days: number;
  severity: "critical" | "high_demand" | "low_stock";
  suggested_reorder_qty: number;
  estimated_reorder_cost: number;
  owner_alert_message: string;
}

export interface PurchaseBillItem {
  status: string;
  raw_name: string;
  sku_code: string | null;
  name: string;
  qty: number;
  unit: string;
  current_stock: number;
  projected_stock: number;
  unit_cost: number;
  line_cost: number;
  sell_price: number;
  line_retail_value: number;
  line_margin: number;
  cost_source: string;
  confidence: number;
}

export interface PurchaseBill {
  id: string;
  supplier_name: string;
  bill_number: string;
  bill_date: string;
  input_format: string;
  raw_text: string;
  status: string;
  items: PurchaseBillItem[];
  estimated_cost: number;
  estimated_retail_value: number;
  estimated_margin: number;
  margin_pct: number;
  provider: string;
  created_at: string | null;
  committed_at: string | null;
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

export interface DailySummary {
  date: string;
  scope: "day" | "all";
  timezone_offset_minutes: number;
  generated_at: string;
  metrics: {
    inbound_messages: number;
    outbound_messages: number;
    unique_buyers: number;
    total_buyers: number;
    total_orders: number;
    superseded_orders: number;
    total_order_value: number;
    approved_count: number;
    approved_value: number;
    pending_approval_count: number;
    pending_approval_value: number;
    held_credit_count: number;
    held_credit_value: number;
    clarification_count: number;
    rejected_count: number;
    avg_pipeline_latency_ms: number;
  };
  breakdowns: {
    by_format: Record<string, number>;
    by_language: Record<string, number>;
    by_status: Record<string, number>;
    gatekeeper: {
      CONTINUE_THREAD: number;
      NEW_CHAT: number;
      avg_confidence: number;
    };
    guard: {
      PASS: number;
      BLOCKED: number;
    };
    providers: Record<string, number>;
  };
  incoming_feed: Array<{
    message_id: string;
    thread_id: string;
    buyer_name: string;
    business_name: string;
    city: string;
    input_format: string;
    detected_language: string;
    gatekeeper_decision: string | null;
    preview: string;
    order_id: string | null;
    order_status: string | null;
    total_amount: number;
    guard_status: string | null;
    items_summary: string;
    created_at: string;
  }>;
  top_skus: Array<{
    sku_code: string;
    name: string;
    unit: string;
    requested_qty: number;
    filled_qty: number;
    total_amount: number;
    order_count: number;
  }>;
  alerts: {
    pending_approvals: Array<{
      order_id: string;
      thread_id: string;
      business_name: string;
      total_amount: number;
      created_at: string;
    }>;
    credit_holds: Array<{
      order_id: string;
      thread_id: string;
      business_name: string;
      total_amount: number;
      rule_explanation: string;
    }>;
    clarifications_open: Array<{
      order_id: string;
      thread_id: string;
      business_name: string;
      clarifications: string[];
    }>;
    low_stock_skus: Array<{
      sku_code: string;
      name: string;
      stock_qty: number;
      unit: string;
      category: string;
    }>;
    demand_stock_alerts?: DemandStockAlert[];
    high_credit_buyers: Array<{
      id: string;
      name: string;
      business_name: string;
      city: string;
      credit_limit: number;
      outstanding_balance: number;
      available_credit: number;
      utilization_pct: number;
    }>;
  };
  purchase_bills?: {
    count: number;
    committed_count: number;
    total_estimated_cost: number;
    recent: PurchaseBill[];
  };
  eod_digest: string;
  digest_provider: string;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/health`, { cache: "no-store" });
  if (!res.ok) throw new Error("Backend offline");
  return res.json();
}

export async function fetchThreads(): Promise<ThreadSummary[]> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/threads`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load threads");
  return res.json();
}

export async function fetchThreadDetail(threadId: string): Promise<ThreadDetail> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/threads/${threadId}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to load thread detail");
  return res.json();
}

export async function fetchCatalog(): Promise<CatalogItem[]> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/catalog`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load catalog");
  return res.json();
}

export async function updateCatalogSellPrice(
  skuCode: string,
  unitPrice: number
): Promise<CatalogItem> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/catalog/${encodeURIComponent(skuCode)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ unit_price: unitPrice }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function fetchCustomers(): Promise<CustomerLedger[]> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/customers`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load customers");
  return res.json();
}

export async function runDemoCase(caseId: string) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/demo-cases/${caseId}`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function simulateMessage(formData: FormData) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/simulate`, {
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
  const res = await apiFetch(`${BACKEND_URL}/api/v1/orders/${orderId}/approve`, {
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

export async function dispatchOrder(
  orderId: string,
  stage: "dispatched" | "delivered" = "dispatched",
  dispatchNote = "",
  overrideReply?: string,
  dispatchedBy = "Distributor Ops"
) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/orders/${orderId}/dispatch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      stage,
      dispatch_note: dispatchNote,
      override_reply: overrideReply,
      dispatched_by: dispatchedBy,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Dispatch update failed" }));
    throw new Error(err.detail || "Dispatch update failed");
  }
  return res.json();
}

export async function rejectOrder(orderId: string) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/orders/${orderId}/reject`, {
    method: "POST",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Reject failed" }));
    throw new Error(err.detail || "Reject failed");
  }
  return res.json();
}

export async function fetchDailySummary(params?: {
  date?: string;
  tzOffsetMinutes?: number;
  scope?: "day" | "all";
}): Promise<DailySummary> {
  const q = new URLSearchParams();
  if (params?.date) q.set("date", params.date);
  if (params?.tzOffsetMinutes !== undefined) {
    q.set("tz_offset_minutes", String(params.tzOffsetMinutes));
  }
  if (params?.scope) q.set("scope", params.scope);
  const qs = q.toString();
  const res = await apiFetch(`${BACKEND_URL}/api/v1/daily-summary${qs ? `?${qs}` : ""}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to load daily summary");
  return res.json();
}

export async function fetchInventoryAlerts(lookbackDays = 7): Promise<{
  lookback_days: number;
  alert_count: number;
  total_estimated_reorder_cost: number;
  alerts: DemandStockAlert[];
}> {
  const res = await fetch(
    `${BACKEND_URL}/api/v1/inventory/alerts?lookback_days=${lookbackDays}`,
    { cache: "no-store" }
  );
  if (!res.ok) throw new Error("Failed to load inventory alerts");
  return res.json();
}

export async function fetchPurchaseBills(): Promise<PurchaseBill[]> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/purchase-bills`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load purchase bills");
  return res.json();
}

export async function analyzePurchaseBill(formData: FormData): Promise<PurchaseBill> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/purchase-bills/analyze`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Bill analysis failed" }));
    throw new Error(err.detail || "Bill analysis failed");
  }
  return res.json();
}

export async function confirmPurchaseBill(
  billId: string,
  items?: PurchaseBillItem[]
): Promise<PurchaseBill> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/purchase-bills/${billId}/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(items ? { items } : {}),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Bill confirmation failed" }));
    throw new Error(err.detail || "Bill confirmation failed");
  }
  return res.json();
}

export async function deleteDraftPurchaseBill(billId: string) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/purchase-bills/${billId}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Delete failed" }));
    throw new Error(err.detail || "Delete failed");
  }
  return res.json();
}

export async function resolveOrderItems(
  orderId: string,
  resolutions: Array<{ index: number; sku_code: string; qty?: number }>
) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/orders/${orderId}/resolve-items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resolutions }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Resolution failed" }));
    throw new Error(err.detail || "Resolution failed");
  }
  return res.json();
}

export async function recordCustomerPayment(
  customerId: string,
  payload: { amount: number; method?: string; reference?: string; note?: string }
) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/customers/${customerId}/payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Payment recording failed" }));
    throw new Error(err.detail || "Payment recording failed");
  }
  return res.json();
}

export interface OwnerSettings {
  owner_whatsapp_jid: string;
  auto_notify_owner_alerts: boolean;
  auto_reply_whatsapp: boolean;
}

export async function fetchOwnerSettings(): Promise<OwnerSettings> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/owner-settings`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load owner settings");
  return res.json();
}

export async function updateOwnerSettings(payload: Partial<OwnerSettings>): Promise<OwnerSettings> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/owner-settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Failed to save owner settings");
  return res.json();
}

export async function sendDailySummaryWhatsApp(params?: {
  date?: string;
  tzOffsetMinutes?: number;
  scope?: "day" | "all";
}) {
  const q = new URLSearchParams();
  if (params?.date) q.set("date", params.date);
  if (params?.tzOffsetMinutes !== undefined) q.set("tz_offset_minutes", String(params.tzOffsetMinutes));
  if (params?.scope) q.set("scope", params.scope);
  const qs = q.toString();
  const res = await apiFetch(`${BACKEND_URL}/api/v1/daily-summary/send-whatsapp${qs ? `?${qs}` : ""}`, {
    method: "POST",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "WhatsApp send failed" }));
    throw new Error(err.detail || "WhatsApp send failed");
  }
  return res.json();
}

export async function sendInventoryAlertsWhatsApp(lookbackDays = 7) {
  const res = await fetch(
    `${BACKEND_URL}/api/v1/inventory/alerts/send-whatsapp?lookback_days=${lookbackDays}`,
    { method: "POST" }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "WhatsApp alert send failed" }));
    throw new Error(err.detail || "WhatsApp alert send failed");
  }
  return res.json();
}

export function getOrdersCsvUrl(status?: string) {
  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  const token = getStoredAuthToken();
  if (token) qs.set("token", token);
  const qStr = qs.toString();
  return `${BACKEND_URL}/api/v1/export/orders.csv${qStr ? `?${qStr}` : ""}`;
}

export function getOrdersExcelUrl(params?: {
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  period?: "all" | "daily" | "weekly" | "monthly";
  tzOffsetMinutes?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.dateFrom) qs.set("date_from", params.dateFrom);
  if (params?.dateTo) qs.set("date_to", params.dateTo);
  if (params?.period) qs.set("period", params.period);
  if (params?.tzOffsetMinutes !== undefined) {
    qs.set("tz_offset_minutes", String(params.tzOffsetMinutes));
  }
  const token = getStoredAuthToken();
  if (token) qs.set("token", token);
  const qStr = qs.toString();
  return `${BACKEND_URL}/api/v1/export/orders.xlsx${qStr ? `?${qStr}` : ""}`;
}

export async function sendExcelReportWhatsApp(params?: {
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  period?: "all" | "daily" | "weekly" | "monthly";
  tzOffsetMinutes?: number;
  ownerJid?: string;
}) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/export/orders/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      status: params?.status || undefined,
      date_from: params?.dateFrom || undefined,
      date_to: params?.dateTo || undefined,
      period: params?.period || "daily",
      tz_offset_minutes: params?.tzOffsetMinutes ?? 330,
      owner_jid: params?.ownerJid || undefined,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export function getPurchaseBillsCsvUrl() {
  return `${BACKEND_URL}/api/v1/export/purchase-bills.csv`;
}

export async function registerAccount(payload: {
  name: string;
  business_name: string;
  phone_number: string;
  password: string;
}) {
  const res = await fetch(`${BACKEND_URL}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || "Registration failed");
  }
  return res.json();
}

export async function requestOtp(phone_number: string) {
  const res = await fetch(`${BACKEND_URL}/api/v1/auth/request-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone_number }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || "Failed to send OTP");
  }
  return res.json();
}

export async function verifyOtp(payload: { phone_number: string; code: string }): Promise<{
  token: string;
  user: AuthUser;
}> {
  const res = await fetch(`${BACKEND_URL}/api/v1/auth/verify-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || "Invalid OTP");
  }
  return res.json();
}

export async function loginAccount(payload: { phone_number: string; password: string }) {
  const res = await fetch(`${BACKEND_URL}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || "Invalid credentials");
  }
  return res.json();
}

export async function logoutAccount() {
  await apiFetch(`${BACKEND_URL}/api/v1/auth/logout`, { method: "POST" }).catch(() => {});
  clearStoredAuth();
}

export async function createCatalogItem(payload: {
  sku_code?: string;
  name: string;
  category: string;
  pack_size: string;
  unit: string;
  unit_price: number;
  cost_price?: number;
  stock_qty: number;
  aliases: string[];
}): Promise<CatalogItem> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/catalog`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || "Failed to add product");
  }
  return res.json();
}

export async function seedStarterCatalog(): Promise<{ added: number; total: number }> {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/catalog/seed-starter`, {
    method: "POST",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || "Failed to load starter catalog");
  }
  return res.json();
}

export async function deleteCatalogItem(skuCode: string) {
  const res = await apiFetch(`${BACKEND_URL}/api/v1/catalog/${encodeURIComponent(skuCode)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
