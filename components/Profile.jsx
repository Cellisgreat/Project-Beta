import { useEffect, useState } from "react";
import { db, result, readable } from "../lib/client";
import { products } from "../lib/catalog";
import { Field } from "./Auth";
import { Heading, Action, useTask, Notice } from "./Member";
export default function Profile({
  user,
  name,
  purchases,
  refresh,
  isAdmin,
  inAdmin,
}) {
  const task = useTask(),
    [receipt, setReceipt] = useState(null),
    [confirmDelete, setConfirm] = useState(false),
    [history, setHistory] = useState([]),
    [err, setErr] = useState(""),
    [photoFile, setPhotoFile] = useState(null),
    [photoPreview, setPhotoPreview] = useState(""),
    [photoErr, setPhotoErr] = useState(""),
    [removePhoto, setRemovePhoto] = useState(false);
  const currentAvatar = removePhoto
    ? ""
    : photoPreview || user.user_metadata?.avatar_url || "";
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);
  useEffect(() => {
    let active = true;
    result(
      db
        .from("checkout_orders")
        .select("id,sku,amount_paise,paid_at")
        .not("paid_at", "is", null)
        .eq("user_id", user.id),
    )
      .then((data) => {
        if (active) setHistory(data);
      })
      .catch((e) => {
        if (active) setErr(readable(e));
      });
    return () => {
      active = false;
    };
  }, [user.id, purchases]);
  function pickPhoto(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setPhotoErr("Choose an image file (PNG, JPG, or WebP).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoErr("Profile photo must be 2 MB or smaller.");
      return;
    }
    setPhotoErr("");
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setRemovePhoto(false);
  }
  async function save(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      full_name = f.get("name").trim(),
      username = f.get("username").trim(),
      phone = f.get("phone").trim(),
      email = f.get("email").trim();
    task.run(async () => {
      if (!full_name) throw Error("Enter your full name.");
      if (phone && !/^[+\d\s()-]{7,20}$/.test(phone))
        throw Error("Enter a valid phone number.");
      let avatar_url = removePhoto ? "" : user.user_metadata?.avatar_url || "";
      if (photoFile) {
        const path = `${user.id}/avatar`;
        await result(
          db.storage.from("avatars").upload(path, photoFile, {
            upsert: true,
            contentType: photoFile.type,
          }),
        );
        const { data } = db.storage.from("avatars").getPublicUrl(path);
        avatar_url = `${data.publicUrl}?v=${Date.now()}`;
      } else if (removePhoto && user.user_metadata?.avatar_url) {
        await db.storage.from("avatars").remove([`${user.id}/avatar`]);
      }
      await result(
        db.auth.updateUser({
          data: { full_name, username, phone, avatar_url },
          ...(email !== user.email ? { email } : {}),
        }),
      );
      setPhotoFile(null);
      setPhotoPreview("");
      setRemovePhoto(false);
      refresh();
      return email !== user.email
        ? "Check your email to confirm the address change."
        : "Profile saved.";
    });
  }
  return (
    <>
      <Heading label={inAdmin ? "Administration" : "Profile"} title={name} />
      {isAdmin && !inAdmin && <Action href="/admin?tab=profile" className="admin-panel-button">Open admin panel</Action>}
      {location.search.includes("payment=returned") && (
        <div className="card">
          <p className="card-title">Payment status</p>
          <p>
            Confirmed purchases appear below once the payment provider sends
            confirmation.
          </p>
          <Action small quiet onClick={refresh}>
            Refresh purchases
          </Action>
        </div>
      )}
      <div className="profile-grid">
        <form className="card" onSubmit={save}>
          <p className="label">Your details</p>
          <div className="profile-photo">
            {currentAvatar ? (
              <img
                className="profile-photo-img"
                src={currentAvatar}
                alt={name}
              />
            ) : (
              <span className="profile-photo-fallback" aria-hidden="true">
                {initials}
              </span>
            )}
            <div className="profile-photo-actions">
              <label className="button button--quiet button--sm profile-photo-upload">
                {currentAvatar ? "Change photo" : "Upload photo"}
                <input
                  type="file"
                  accept="image/*"
                  onChange={pickPhoto}
                  hidden
                />
              </label>
              {currentAvatar && (
                <Action
                  type="button"
                  small
                  quiet
                  onClick={() => {
                    if (photoPreview) URL.revokeObjectURL(photoPreview);
                    setPhotoFile(null);
                    setPhotoPreview("");
                    setRemovePhoto(true);
                  }}
                >
                  Remove
                </Action>
              )}
            </div>
          </div>
          <Notice text={photoErr} />
          <Field
            id="name"
            label="Full name"
            defaultValue={name}
            maxLength={120}
          />
          <Field
            id="username"
            label="Username"
            defaultValue={user.user_metadata?.username || ""}
            placeholder="Choose a username"
            maxLength={60}
          />
          <Field
            id="phone"
            label="Phone number"
            type="tel"
            defaultValue={user.user_metadata?.phone || ""}
            placeholder="+91 98765 43210"
            maxLength={20}
          />
          <Field
            id="email"
            label="Email"
            type="email"
            defaultValue={user.email}
          />
          <Notice text={task.notice} />
          <div className="card-actions">
            <Action disabled={task.busy}>Save changes</Action>
            <Action quiet href="/forgot?loggedIn=yes">
              Change password
            </Action>
          </div>
        </form>
        <div className="card">
          <p className="label">Purchases</p>
          {!purchases.length ? (
            <p className="card-meta">No purchases yet.</p>
          ) : (
            <div className="rows">
              {purchases.map((p) => (
                <div
                  className="row"
                  key={p.product}
                  style={{ gridTemplateColumns: "1fr auto" }}
                >
                  <div>
                    <p className="row-title">{products[p.product]}</p>
                    <p className="row-meta">
                      {p.amount_inr != null ? "₹" + p.amount_inr + " · " : ""}
                      {new Date(p.created_at).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                  <Action small quiet onClick={() => setReceipt(p)}>
                    Receipt
                  </Action>
                </div>
              ))}
            </div>
          )}
          <Notice text={err} />
        </div>
      </div>
      {receipt && (
        <section className="card" aria-live="polite">
          <h2 className="card-title">Purchase record</h2>
          {(() => {
            const order = history.find((o) => o.id === receipt.reference);
            return (
              <>
                <p>
                  {products[order?.sku || receipt.product]} · {user.email}
                </p>
                <p>
                  {order
                    ? "Order total ₹" + order.amount_paise / 100
                    : receipt.amount_inr != null
                      ? "Amount ₹" + receipt.amount_inr
                      : "Amount recorded by your course provider"}
                </p>
                <p className="row-meta">
                  Reference · {receipt.reference || "Manual enrolment"} ·{" "}
                  {new Date(receipt.created_at).toLocaleDateString("en-IN")}
                </p>
              </>
            );
          })()}
          <div className="card-actions">
            <Action small quiet onClick={() => print()}>
              Print
            </Action>
            <Action small quiet onClick={() => setReceipt(null)}>
              Close
            </Action>
          </div>
        </section>
      )}
      <h2 className="section-title">Account</h2>
      <div className="cards cards--2">
        <div className="card">
          <p className="card-title">Log out</p>
          <p className="card-meta">You can log back in any time.</p>
          <div className="card-actions">
            <Action
              small
              quiet
              disabled={task.busy}
              onClick={() =>
                task.run(async () => {
                  await result(db.auth.signOut());
                  sessionStorage.setItem("loggedOut", "loggedOutValue");
                  location.assign("/");
                })
              }
            >
              Log out
            </Action>
          </div>
        </div>
        <div className="card danger-zone">
          <p className="card-title">Delete account</p>
          <p className="card-meta">
            Removes your account, progress and course access. This cannot be
            undone.
          </p>
          <div className="card-actions">
            <Action quiet small onClick={() => setConfirm(true)}>
              Delete account
            </Action>
          </div>
        </div>
      </div>
      {confirmDelete && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            const value = new FormData(e.currentTarget).get("confirm");
            task.run(async () => {
              if (value !== user.email)
                throw Error("Enter your current email to confirm.");
              await result(db.rpc("delete_my_account"));
              await db.auth.signOut({ scope: "local" });
              location.replace("/");
            });
          }}
        >
          <Field
            id="confirm"
            type="email"
            label="Confirm deletion by entering your account email"
          />
          <div className="card-actions">
            <Action quiet type="button" onClick={() => setConfirm(false)}>
              Cancel
            </Action>
            <Action disabled={task.busy}>Permanently delete my account</Action>
          </div>
        </form>
      )}
      <Notice text={task.notice} />
    </>
  );
}
