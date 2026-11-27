// One small wrapper around fetch for every call to the Python backend.
// Set VITE_API_URL only when the frontend and backend are hosted on different addresses.
const BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "prisha_admin_token";
const CUSTOMER_TOKEN_KEY = "prisha_customer_token";

const readKey = (key) => { try { return localStorage.getItem(key) || ""; } catch { return ""; } };
const writeKey = (key, value) => {
  try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch { /* storage blocked */ }
};

// Staff login (admin panel) and customer login (shop) are separate and never mixed.
export const getToken = () => readKey(TOKEN_KEY);
export const setToken = (token) => writeKey(TOKEN_KEY, token);
export const getCustomerToken = () => readKey(CUSTOMER_TOKEN_KEY);
export const setCustomerToken = (token) => writeKey(CUSTOMER_TOKEN_KEY, token);

/**
 * api("/products")                                      GET
 * api("/account/login", { method: "POST", body: {} })   JSON body
 * api("/admin/orders", { auth: true })                  sends the staff login token
 * api("/orders", { ..., auth: "customer" })             sends the customer's login token (must be signed in)
 * api("/orders/PB1", { auth: "customer-if-any" })       sends it only when a customer is signed in
 * Throws an Error whose message is ready to show to the person using the site.
 */
export async function api(path, { method = "GET", body, auth = false } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const asCustomer = auth === "customer" || auth === "customer-if-any";
  const token = asCustomer ? getCustomerToken() : auth ? getToken() : "";
  if (token || auth === "customer" || auth === true) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${BASE}/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && auth === "customer") window.dispatchEvent(new Event("prisha:customer-signed-out"));
    else if (res.status === 401 && auth === true) window.dispatchEvent(new Event("prisha:signed-out"));
    const detail = data && typeof data.detail === "string" ? data.detail : `Something went wrong (error ${res.status}). Try again.`;
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }
  return data;
}
