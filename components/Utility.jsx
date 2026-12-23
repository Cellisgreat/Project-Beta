import { useState, useEffect } from "react";
import { Brand } from "./Auth";
import { Heading, Action, Notice, useTask } from "./Member";
import { db, result, requireUser, readable, httpsUrl } from "../lib/client";
import { projectUrl, publicKey } from "../lib/public-project";
import { products } from "../lib/catalog";
const titles = {
  free: "Your free placement roadmap.",
  waitlist: "Join the cohort waitlist.",
  contact: "Contact Project Beta.",
  checkout: "Course checkout.",
};
export default function Utility({ kind }) {
  const [user, setUser] = useState(null),
    [sku, setSku] = useState(null),
    [registered, setRegistered] = useState(false),
    [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [order, setOrder] = useState(null),
    [rev, reload] = useState(0),
    [draft, setDraft] = useState("");
  const task = useTask();
  useEffect(() => {
    let active = true;
    async function load() {
      const u = await requireUser();
      if (!active || !u) return;
      setUser(u);
      setSku(new URLSearchParams(location.search).get("product"));
      if (kind !== "checkout") {
        const row = await result(
          db
            .from("member_requests")
            .select("kind,message")
            .eq("kind", kind)
            .eq("user_id", u.id)
            .maybeSingle(),
        );
        if (active) {
          setRegistered(!!row);
          setDraft(row?.message || "");
        }
      }
      if (active) {
        setReady(true);
        setError("");
      }
    }
    load().catch((e) => {
      if (active) setError(readable(e));
    });
    return () => {
      active = false;
    };
  }, [kind, rev]);
  function register(e) {
    e.preventDefault();
    task.run(async () => {
      await result(
        db.rpc("register_interest", {
          request_kind: kind,
          request_message: kind === "contact" ? draft : "",
        }),
      );
      setRegistered(true);
      return kind === "contact"
        ? "Your message has been saved for the Project Beta team."
        : "";
    });
  }
  function checkout() {
    task.run(async () => {
      const { session } = await result(db.auth.getSession());
      if (!session) throw Error("Sign in again to start checkout.");
      const url =
        process.env.NEXT_PUBLIC_STATIC_HOST === "1"
          ? projectUrl + "/functions/v1/billing?action=checkout"
          : "/api/billing?action=checkout";
      const r = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.access_token,
          apikey: publicKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ product: sku }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !httpsUrl(data.url))
        throw Error(
          data.error ||
            "Checkout is currently unavailable. Please try again later.",
        );
      setOrder(data);
    });
  }
  return (
    <main className="utility">
      <Brand />
      <Heading label="Project Beta" title={titles[kind]} />
      {error ? (
        <div className="card">
          <Notice text={error} />
          <Action onClick={() => reload((n) => n + 1)}>Try again</Action>
        </div>
      ) : !ready ? (
        <p role="status">Loading your account…</p>
      ) : (
        <div className="card">
          {kind === "checkout" ? (
            Object.hasOwn(products, sku) && sku !== "cohort" ? (
              <>
                <h2 className="card-title">{products[sku]}</h2>
                <p className="card-meta">One-time payment · {user.email}</p>
                <p className="feedback">
                  Your price includes any eligible early-bird or member
                  discount. Course access appears in your dashboard after
                  payment is confirmed.
                </p>
                {order ? (
                  <Action href={order.url}>
                    Pay ₹{order.amount / 100} with Razorpay
                  </Action>
                ) : (
                  <Action disabled={task.busy} onClick={checkout}>
                    {task.busy
                      ? "Preparing checkout…"
                      : "Check price and continue"}
                  </Action>
                )}
              </>
            ) : (
              <>
                <p>Choose a course or bundle to continue.</p>
                <Action href="/#courses">See the courses</Action>
              </>
            )
          ) : (
            <form onSubmit={register}>
              {kind === "contact" ? (
                <>
                  <label className="field-label" htmlFor="message">
                    Your message
                  </label>
                  <textarea
                    className="input"
                    id="message"
                    rows="5"
                    required
                    minLength="5"
                    maxLength="2000"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <p className="card-meta">Reply address · {user.email}</p>
                  <Action disabled={task.busy}>
                    {registered
                      ? "Update support request"
                      : "Send support request"}
                  </Action>
                </>
              ) : kind === "waitlist" ? (
                <>
                  <p className="card-title">
                    {registered
                      ? "You’re on the waitlist."
                      : "Be first to hear about the next cohort."}
                  </p>
                  <p className="card-meta">
                    {user.email} · Course buyers get first access.
                  </p>
                  {!registered && (
                    <Action disabled={task.busy}>Join the waitlist</Action>
                  )}
                </>
              ) : (
                <>
                  <p className="card-title">Placement roadmap</p>
                  <p className="card-meta">
                    A four-week plan for preparing, practising and applying.
                  </p>
                  {registered ? (
                    <div className="card-actions">
                      <Action href="/placement-roadmap.pdf" download>
                        Download the PDF
                      </Action>
                      {httpsUrl(process.env.NEXT_PUBLIC_FREE_INTERVIEW_URL) ? (
                        <Action
                          quiet
                          href={process.env.NEXT_PUBLIC_FREE_INTERVIEW_URL}
                        >
                          Watch the interview breakdown
                        </Action>
                      ) : (
                        <p className="row-meta">
                          The interview breakdown is awaiting publication.
                        </p>
                      )}
                    </div>
                  ) : (
                    <Action disabled={task.busy}>Get my free roadmap</Action>
                  )}
                </>
              )}
            </form>
          )}
          <Notice text={task.notice} />
        </div>
      )}
      <button
        type="button"
        className="crumb"
        onClick={() => {
          if (window.navigation?.canGoBack ?? window.history.length > 1) {
            window.history.back();
          } else {
            window.location.replace("/");
          }
        }}
      >
        ← Back
      </button>
    </main>
  );
}
