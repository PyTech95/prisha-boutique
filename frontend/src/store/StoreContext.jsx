// Shop-wide state: store settings from the backend, the signed-in customer, the cart, and a small toast message.
// A customer needs an account to add to the cart and to order. The login token and the cart are kept in this
// browser (localStorage); the account itself, its orders and its last delivery address live in the backend.
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, getCustomerToken, setCustomerToken } from "../lib/api.js";

const read = (key, fallback) => {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked: state still works for this visit */ }
};

// What the customer was adding when they were asked to sign in. Added to the cart once they have signed in.
const PENDING_KEY = "prisha_pending_add";
export const pendingAdd = {
  set(product, size, qty, thenCheckout) {
    try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ product: { id: product.id, name: product.name, stock: product.stock }, size, qty, thenCheckout })); } catch { /* storage blocked */ }
  },
  take() {
    try {
      const v = JSON.parse(sessionStorage.getItem(PENDING_KEY));
      sessionStorage.removeItem(PENDING_KEY);
      return v && v.product && v.size ? v : null;
    } catch { return null; }
  },
  clear() { try { sessionStorage.removeItem(PENDING_KEY); } catch { /* storage blocked */ } },
};

const WHY = ["cart", "checkout", "orders"];
/** Link to the account page that comes back to `next` after the customer has signed in. */
export const accountLink = (next, why, mode) =>
  `/account?next=${encodeURIComponent(next)}${WHY.includes(why) ? `&for=${why}` : ""}${mode === "signin" ? "&mode=signin" : ""}`;

const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);

/** Returns ask(why): true when a customer is signed in, otherwise sends them to the account page and returns false. */
export function useAccountGate() {
  const { customer } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  return (why) => {
    if (customer) return true;
    navigate(accountLink(location.pathname + location.search, why));
    return false;
  };
}

export function StoreProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [customer, setCustomer] = useState(() => (getCustomerToken() ? read("prisha_account", null) : null)); // { id, name, email, address }
  const [cart, setCart] = useState(() => read("prisha_cart", [])); // [{ productId, size, qty }]
  const [coupon, setCoupon] = useState(() => read("prisha_coupon", ""));
  const [toast, setToast] = useState("");

  useEffect(() => { api("/config").then(setConfig).catch(() => setConfig({ categories: [], offerText: "", freeShipAbove: 999, demo: false })); }, []);
  useEffect(() => {
    // Check the saved login once per visit. A rejected login fires "prisha:customer-signed-out" (below).
    if (getCustomerToken()) api("/account/me", { auth: "customer" }).then(setCustomer).catch(() => {});
  }, []);
  useEffect(() => {
    const signedOut = () => { // fired by api() when the backend no longer accepts the saved login
      setCustomerToken("");
      setCustomer(null);
      setToast("Sign in again to continue.");
    };
    window.addEventListener("prisha:customer-signed-out", signedOut);
    return () => { window.removeEventListener("prisha:customer-signed-out", signedOut); };
  }, []);
  useEffect(() => { write("prisha_account", customer); }, [customer]);
  useEffect(() => { write("prisha_cart", cart); }, [cart]);
  useEffect(() => { write("prisha_coupon", coupon); }, [coupon]);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const value = useMemo(() => {
    const same = (x, id, size) => x.productId === id && x.size === size;
    const startSession = (session) => { setCustomerToken(session.token); setCustomer(session.customer); return session.customer; };
    return {
      config, customer, cart, coupon, setCoupon,
      count: cart.reduce((n, x) => n + x.qty, 0),
      notify: setToast,
      signUp: async (details) => startSession(await api("/account/register", { method: "POST", body: details })),
      signIn: async (details) => startSession(await api("/account/login", { method: "POST", body: details })),
      signOut() { // the cart goes too, so the next person on a shared phone or computer starts clean
        setCustomerToken("");
        setCustomer(null);
        setCart([]);
        setCoupon("");
        pendingAdd.clear();
      },
      rememberAddress: (address) => setCustomer((c) => (c ? { ...c, address } : c)),
      addToCart(product, size, qty) {
        setCart((c) => {
          const have = (c.find((x) => same(x, product.id, size)) || { qty: 0 }).qty;
          const next = Math.min(product.stock, have + qty); // never more than is in stock
          return have ? c.map((x) => (same(x, product.id, size) ? { ...x, qty: next } : x)) : [...c, { productId: product.id, size, qty: next }];
        });
        setToast(`${product.name} added to cart`);
      },
      setQty: (id, size, qty) => setCart((c) => c.map((x) => (same(x, id, size) ? { ...x, qty } : x)).filter((x) => x.qty > 0)),
      removeItem: (id, size) => setCart((c) => c.filter((x) => !same(x, id, size))),
      clearCart() { setCart([]); setCoupon(""); },
    };
  }, [config, customer, cart, coupon]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {toast && <div className="toast" role="status">{toast}</div>}
    </Ctx.Provider>
  );
}
