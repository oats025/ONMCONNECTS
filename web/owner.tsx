import { api, useSession, Link, Form } from "./ui";

/** Shown only at the secret admin address. The address itself is never written into this code. */
export function OwnerGate({ setup }: { setup: boolean }) {
  const { refresh } = useSession();
  return <div className="wrap section auth"><p className="eyebrow">Owner only</p><h1>{setup ? "Create the owner account" : "Owner sign in"}</h1>
    <Form key={String(setup)} submit={setup ? "Create account" : "Sign in"} onSubmit={async (v) => {
      await api(setup ? "/owner/setup" : "/login", setup ? { ...v, path: location.pathname } : v);
      if (setup) document.querySelector('meta[name="owner-gate"]')?.setAttribute("content", "signin");
      await refresh();
    }}>
      {setup && <label><span>Your name</span><input name="full_name" autoComplete="name" required /></label>}
      <label><span>Email</span><input name="email" type="email" autoComplete="email" required /></label>
      <label><span>Password{setup ? " (12 characters or more)" : ""}</span><input name="password" type="password" autoComplete={setup ? "new-password" : "current-password"} minLength={setup ? 12 : undefined} required /></label>
      {setup && <label><span>Setup key (from your server settings)</span><input name="key" type="password" autoComplete="off" required /></label>}
    </Form>
    {!setup && <p><Link to="/forgot">Forgot your password?</Link></p>}</div>;
}
