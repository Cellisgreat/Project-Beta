import { useEffect, useState } from "react";
import { db, result, readable, currentDeviceLabel } from "../lib/client";
import { Brand } from "./Auth";
import { Action } from "./Member";

function sessionIdFromToken(token) {
  try {
    const payload = token.split(".")[1];
    const encoded = payload.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(
      atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")),
    ).session_id;
  } catch {
    return null;
  }
}

function deviceName(device) {
  return device.device_label?.trim() || "Unlabelled device";
}

export default function DeviceLimit() {
  const [devices, setDevices] = useState([]),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const { data, error: sessionError } = await db.auth.getSession();
      if (sessionError || !data.session) {
        location.replace("/login");
        return;
      }
      const currentId = sessionIdFromToken(data.session.access_token);
      try {
        await result(
          db.rpc("register_device_label", { label: currentDeviceLabel() }),
        );
      } catch {}
      const rows = await result(
        db
          .from("user_devices")
          .select("session_id, created_at, device_label")
          .eq("pending", false)
          .order("created_at", { ascending: true }),
      );
      setDevices(
        rows
          .filter((device) => device.session_id !== currentId)
          .map((device) => ({
            ...device,
            name: deviceName(device),
          })),
      );
    } catch (e) {
      setError(readable(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function remove(device) {
    if (busy) return;
    setBusy(device.session_id);
    setError("");
    try {
      await result(
        db.rpc("remove_user_device", { target_session_id: device.session_id }),
      );
      setDevices((current) =>
        current.filter((item) => item.session_id !== device.session_id),
      );
    } catch (e) {
      setError(readable(e));
    } finally {
      setBusy("");
    }
  }

  async function cancel() {
    if (busy) return;
    setBusy("current");
    setError("");
    try {
      await result(db.rpc("logout_current_device"));
      await result(db.auth.signOut({ scope: "local" }));
      location.assign("/");
    } catch (e) {
      setError(readable(e));
      setBusy("");
    }
  }

  return (
    <div className="device-limit">
      <aside className="device-limit-side band-dark">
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
          <p className="auth-side-text">
            Your account is protected by a three-device limit.
          </p>
        </div>
        <p className="label">Member access · Device security</p>
      </aside>
      <main className="device-limit-main" id="main">
        <div className="device-limit-card">
          <div className="auth-top">
            <Brand />
          </div>
          <div className="device-limit-mark" aria-hidden="true">
            <span>3</span>
          </div>
          <p className="eyebrow">Device limit reached</p>
          <h1 className="device-limit-title">Make room to continue.</h1>
          <p className="device-limit-sub">
            Project Beta allows access on up to three devices. Log out one of
            the devices below, then continue here.
          </p>
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          <section className="device-list" aria-labelledby="device-list-title">
            <div className="device-list-head">
              <h2 id="device-list-title">Signed-in devices</h2>
              <span className="pill">{devices.length} other</span>
            </div>
            {loading ? (
              <div className="device-list-loading" aria-busy="true">
                Loading your devices…
              </div>
            ) : devices.length ? (
              <div className="device-rows">
                {devices.map((device, index) => (
                  <div className="device-row" key={device.session_id}>
                    <div className="device-icon" aria-hidden="true">
                      {index + 1}
                    </div>
                    <div className="device-row-copy">
                      <p className="row-title">{device.name}</p>
                      <p className="row-meta">
                        Signed in{" "}
                        {new Date(device.created_at).toLocaleDateString(
                          "en-IN",
                          {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          },
                        )}
                      </p>
                    </div>
                    <Action
                      small
                      quiet
                      disabled={busy === device.session_id}
                      onClick={() => remove(device)}
                    >
                      {busy === device.session_id ? "Logging out…" : "Log out"}
                    </Action>
                  </div>
                ))}
              </div>
            ) : (
              <p className="device-list-loading">
                No other active devices found.
              </p>
            )}
          </section>
          <div className="device-limit-actions">
            <button
              className="button button--buy"
              onClick={cancel}
              disabled={busy}
            >
              {busy === "current" ? "Logging out…" : "Back to site"}
            </button>
            <button
              className="button button--quiet"
              onClick={load}
              disabled={loading}
            >
              Refresh list
            </button>
          </div>
          <p className="device-limit-note">
            Logging out a device only ends its Project Beta session. It does not
            delete the account or its progress.
          </p>
        </div>
      </main>
    </div>
  );
}
