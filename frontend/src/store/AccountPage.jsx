// Customer account: create an account, sign in, or (when signed in) see the account and sign out.
// Other pages send customers here with ?next=/where-to-go-back and ?for=cart|checkout|orders.
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Field } from "../components.jsx";
import { pendingAdd, useStore } from "./StoreContext.jsx";

const WHY = {
  cart: "Create an account or sign in to add items to your cart.",
  checkout: "Create an account or sign in to place your order.",
  orders: "Sign in to see your orders.",
};

// Only ever go back to a page of this site.
const safeNext = (next) => (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/account") ? next : "");

function check(mode, f) {
  if (mode === "create" && f.name.trim().length < 2) return "Enter your full name.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(f.email.trim())) return "Enter a valid email address, for example name@example.com.";
  if (mode === "create" && f.password.length < 8) return "Choose a password with at least 8 characters.";
  if (!f.password) return "Enter your password.";
  return "";
}

function SignedIn({ customer, onSignOut }) {
  const a = customer.address;
  return (
    <div className="wrap account">
      <h1 className="page-title">My account</h1>
      <div className="panel" style={{ marginTop: 18 }}>
        <dl className="account-facts">
          <dt>Name</dt><dd>{customer.name}</dd>
          <dt>Email</dt><dd>{customer.email}</dd>
          <dt>Delivery address</dt>
          <dd>{a ? <>{a.name}<br />{a.address}<br />{a.city}, {a.state} {a.pincode}<br />Mobile {a.phone}</> : "Saved when you place your first order."}</dd>
        </dl>
        <div className="account-actions">
          <Link className="btn" to="/orders">My orders</Link>
          <Link className="btn btn-line" to="/shop">Continue shopping</Link>
          <button type="button" className="btn btn-quiet" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}

export default function AccountPage() {
  const { config, customer, signIn, signUp, signOut, addToCart, notify } = useStore();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [mode, setMode] = useState(params.get("mode") === "signin" ? "signin" : "create");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (customer && !busy) {
    return <SignedIn customer={customer} onSignOut={() => { signOut(); notify("You have signed out."); navigate("/"); }} />;
  }

  const creating = mode === "create";
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const switchTo = (m) => { setMode(m); setError(""); };

  async function submit(e) {
    e.preventDefault();
    const problem = check(mode, form);
    if (problem) { setError(problem); return; }
    setError("");
    setBusy(true);
    try {
      const details = { email: form.email.trim(), password: form.password };
      const me = creating ? await signUp({ name: form.name.trim(), ...details }) : await signIn(details);
      const waiting = pendingAdd.take(); // the item they were adding when they were asked to sign in
      if (waiting) addToCart(waiting.product, waiting.size, waiting.qty);
      else notify(creating ? `Account created. Welcome, ${me.name.split(" ")[0]}.` : `Signed in. Welcome back, ${me.name.split(" ")[0]}.`);
      navigate(waiting?.thenCheckout ? "/checkout" : next || "/shop", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const demo = config?.demoCustomer;
  return (
    <div className="wrap account">
      <h1 className="page-title">{creating ? "Create your account" : "Sign in"}</h1>
      <p className="muted account-why">{WHY[params.get("for")] || (creating ? "You need an account to add items to your cart and to order." : "Sign in to shop and to see your orders.")}</p>

      <form className="panel" onSubmit={submit} noValidate>
        <div className="seg" role="group" aria-label="Account">
          <button type="button" className={creating ? "is-on" : ""} aria-pressed={creating} onClick={() => switchTo("create")}>Create account</button>
          <button type="button" className={creating ? "" : "is-on"} aria-pressed={!creating} onClick={() => switchTo("signin")}>Sign in</button>
        </div>

        <div className="account-fields">
          {creating && <Field label="Full name"><input value={form.name} onChange={set("name")} autoComplete="name" required /></Field>}
          <Field label="Email"><input value={form.email} onChange={set("email")} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" required /></Field>
          <Field label="Password" hint={creating ? "At least 8 characters." : undefined}>
            <input value={form.password} onChange={set("password")} type="password" autoComplete={creating ? "new-password" : "current-password"} required />
          </Field>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-block" type="submit" disabled={busy}>
          {busy ? (creating ? "Creating account" : "Signing in") : creating ? "Create account" : "Sign in"}
        </button>
        <p className="small muted account-switch">
          {creating ? "Already have an account? " : "New to Prisha Boutique? "}
          <button type="button" className="link-btn" onClick={() => switchTo(creating ? "signin" : "create")}>{creating ? "Sign in" : "Create an account"}</button>
        </p>

        {demo && !creating && (
          <div className="demo-logins">
            <b>Demo login</b>
            <span className="muted">A sample customer with two past orders. Click to fill the form, then sign in.</span>
            <button type="button" className="btn btn-sm btn-quiet" onClick={() => { setForm((f) => ({ ...f, email: demo.email, password: demo.password })); setError(""); }}>{demo.label}</button>
          </div>
        )}
      </form>
    </div>
  );
}
