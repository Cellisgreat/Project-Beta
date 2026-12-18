import { useState, useEffect } from "react";
import { db, result, destination, readable } from "../lib/client";
import { projectUrl, publicKey } from "../lib/public-project";
const copy = {
  login: [
    "Log in",
    "Welcome back. Pick up where you left off.",
    "Pick up where you left off: your interviews, practice tests and the job hunt system are waiting.",
    "Log in",
  ],
  signup: [
    "Create an account",
    "Start your Project Beta journey.",
    "Your courses, practice tests and cohort, all in one place.",
    "Create account",
  ],
  forgot: [
    "Reset your password",
    "Enter your email and we’ll send you a reset link.",
    "A fresh link gets you back to your courses.",
    "Send reset link",
  ],
  reset: [
    "Set a new password",
    "Choose a password with at least 8 characters.",
    "Almost there. Choose a new password and you’re back in.",
    "Save new password",
  ],
};
export function Brand() {
  return (
    <a className="auth-brand" href="/" aria-label="Project Beta home">
      Project
      <br />
      Beta
    </a>
  );
}
export default function Auth({ kind }) {
  const [google, setGoogle] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false),
    [email, setEmail] = useState(""),
    [show, setShow] = useState(false),
    [next, setNext] = useState("/dashboard"),
    [message, setMessage] = useState(""),
    [ready, setReady] = useState(kind !== "reset"),
    [leaving, setLeaving] = useState(false);
  const [title, sub, side, submit] = copy[kind],
    signup = kind === "signup",
    login = kind === "login",
    reset = kind === "reset";
  useEffect(() => {
    let active = true;
    setNext(destination(new URLSearchParams(location.search).get("next")));
    if (reset)
      db.auth.getSession().then(({ data, error }) => {
        if (active) {
          setReady(!!data.session);
          if (!data.session || error)
            setError(
              "This link is invalid or has expired. Request a new reset email.",
            );
        }
      });
    return () => {
      active = false;
    };
  }, [reset]);
  useEffect(() => {
    if (!login && !signup) return;
    const controller = new AbortController();
    fetch(projectUrl + "/auth/v1/settings", {
      headers: { apikey: publicKey },
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setGoogle(Boolean(data.external?.google));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [login, signup]);
  useEffect(() => {
    if (!login && !signup) return;
    let active = true;
    async function leaveIfSignedIn() {
      const { data } = await db.auth.getUser();
      if (active && data?.user) {
        setLeaving(true);
        location.replace(
          destination(new URLSearchParams(location.search).get("next")),
        );
      }
    }
    leaveIfSignedIn();
    const onShow = (e) => {
      if (e.persisted) leaveIfSignedIn();
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onShow);
    };
  }, [login, signup]);
  function authUrl(page) {
    return "/" + page + "?next=" + encodeURIComponent(next);
  }
  async function run(work) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (e) {
      setError(readable(e));
    } finally {
      setBusy(false);
    }
  }
  async function send(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      password = form.get("password"),
      address = String(form.get("email") || "").trim();
    setEmail(address);
    await run(async () => {
      if (login) {
        await result(db.auth.signInWithPassword({ email: address, password }));
        location.replace(next);
        return;
      }
      if (signup) {
        const name = String(form.get("name")).trim();
        if (!name) throw Error("Enter your full name.");
        const data = await result(
          db.auth.signUp({
            email: address,
            password,
            options: {
              data: { full_name: name },
              emailRedirectTo: location.origin + next,
            },
          }),
        );
        if (data.session) {
          location.replace(next);
          return;
        }
      }
      if (kind === "forgot")
        await result(
          db.auth.resetPasswordForEmail(address, {
            redirectTo: location.origin + "/reset",
          }),
        );
      if (reset) {
        if (password !== form.get("confirm"))
          throw Error("The passwords must match.");
        await result(db.auth.updateUser({ password }));
      }
      setDone(true);
    });
  }
  function resend() {
    run(async () => {
      if (signup)
        await result(
          db.auth.resend({
            type: "signup",
            email,
            options: { emailRedirectTo: location.origin + next },
          }),
        );
      else
        await result(
          db.auth.resetPasswordForEmail(email, {
            redirectTo: location.origin + "/reset",
          }),
        );
      setMessage("Email requested. Check your inbox and spam folder.");
    });
  }
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to the form
      </a>
      <div className="auth">
        <aside className="auth-side band-dark">
          <Brand />
          <div>
            <p className="auth-wordmark" aria-hidden="true">
              Project
              <br />
              <span>Beta</span>
            </p>
            <blockquote className="hero-quote">
              <p>Learn from the pros.</p>
            </blockquote>
            <p className="auth-side-text">{side}</p>
          </div>
          <p className="label">Self-paced courses · One-time price</p>
        </aside>
        <main className="auth-main" id="main">
          <div className="auth-card">
            <div className="auth-top">
              <Brand />
              <a className="auth-back" href="/">
                ← Back to site
              </a>
            </div>
            {error && (
              <div className="form-alert" role="alert">
                {error}
              </div>
            )}
            {leaving ? (
                <p role="status">You’re already signed in. Taking you there…</p>
              ) : done ? (
              <section className="auth-done">
                <div className="done-mark" />
                <h1 className="auth-title">
                  {reset ? "Password updated." : "Check your inbox."}
                </h1>
                <p className="auth-sub">
                  {reset
                    ? "Your new password is saved."
                    : "If your address is eligible, an email will arrive at " +
                      email +
                      "."}
                </p>
                <div className="done-actions">
                  <a
                    className="button button--buy"
                    href={reset ? next : authUrl("login")}
                  >
                    {reset ? "Your dashboard" : "Back to log in"}
                  </a>
                  {!reset && (
                    <>
                      <button
                        className="button button--quiet"
                        disabled={busy}
                        onClick={resend}
                      >
                        Resend email
                      </button>
                      <button
                        className="button button--quiet"
                        onClick={() => setDone(false)}
                      >
                        Change email
                      </button>
                    </>
                  )}
                </div>
                <p role="status">{message}</p>
              </section>
            ) : (
              <>
                <h1 className="auth-title">{title}</h1>
                <p className="auth-sub">{sub}</p>
                <form className="auth-form" onSubmit={send}>
                  {(login || signup) && (
                    <>
                      <button
                        type="button"
                        className="button button--google button--full"
                        disabled={busy || google === false}
                        onClick={() =>
                          run(() =>
                            result(
                              db.auth.signInWithOAuth({
                                provider: "google",
                                options: { redirectTo: location.origin + next },
                              }),
                            ),
                          )
                        }
                      >
                        <span className="g">G</span>{" "}
                        {google === false
                          ? "Google sign-in unavailable"
                          : "Continue with Google"}
                      </button>
                      <p className="divider">or</p>
                    </>
                  )}
                  {signup && (
                    <Field
                      id="name"
                      label="Full name"
                      autoComplete="name"
                      maxLength={120}
                    />
                  )}
                  {!reset && (
                    <Field
                      id="email"
                      type="email"
                      label="Email"
                      autoComplete="email"
                      defaultValue={email}
                    />
                  )}
                  {kind !== "forgot" && (
                    <div className="field">
                      <div className="field-row">
                        <label className="field-label" htmlFor="password">
                          {reset ? "New password" : "Password"}
                        </label>
                        {login && (
                          <a className="field-link" href="/forgot">
                            Forgot password?
                          </a>
                        )}
                      </div>
                      <div className="pw-wrap">
                        <input
                          className="input"
                          name="password"
                          id="password"
                          type={show ? "text" : "password"}
                          autoComplete={
                            login ? "current-password" : "new-password"
                          }
                          minLength={login ? 1 : 8}
                          required
                        />
                        <button
                          type="button"
                          className="pw-toggle"
                          aria-pressed={show}
                          aria-label={show ? "Hide password" : "Show password"}
                          onClick={() => setShow(!show)}
                        >
                          {show ? "Hide" : "Show"}
                        </button>
                      </div>
                      {!login && (
                        <p className="field-hint">At least 8 characters</p>
                      )}
                    </div>
                  )}
                  {reset && (
                    <Field
                      id="confirm"
                      label="New password, again"
                      type="password"
                      autoComplete="new-password"
                    />
                  )}
                  {signup && (
                    <label className="check">
                      <input type="checkbox" required />
                      <span className="check-text">
                        I agree to the{" "}
                        <a
                          href={
                            process.env.NEXT_PUBLIC_TERMS_URL ||
                            "/policies#terms"
                          }
                        >
                          Terms
                        </a>{" "}
                        and{" "}
                        <a
                          href={
                            process.env.NEXT_PUBLIC_PRIVACY_URL ||
                            "/policies#privacy"
                          }
                        >
                          Privacy policy
                        </a>
                        .
                      </span>
                    </label>
                  )}
                  <button
                    className="button button--buy button--full auth-submit"
                    disabled={busy || !ready}
                  >
                    {busy ? "Please wait…" : submit}
                  </button>
                </form>
                <p className="auth-switch">
                  {login ? (
                    <>
                      New to Project Beta?{" "}
                      <a href={authUrl("signup")}>Create an account</a>
                    </>
                  ) : reset ? (
                    <a href="/forgot">Ask for a new link</a>
                  ) : (
                    <a href={authUrl("login")}>Back to log in</a>
                  )}
                </p>
              </>
            )}
          </div>
        </main>
      </div>
    </>
  );
}
export function Field({ id, label, type = "text", ...props }) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        className="input"
        name={id}
        id={id}
        type={type}
        required
        {...props}
      />
    </div>
  );
}
