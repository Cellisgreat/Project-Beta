import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/router";
import {
  db,
  result,
  requireUser,
  readable,
  isDeviceLimitError,
  currentDeviceLabel,
} from "../lib/client";
import { Brand } from "./Auth";
import Icon from "./Icon";
import { courseCatalog, courses } from "../lib/catalog";
const tabs = [
  ["home", "dashboard", "Home"],
  ["courses", "courses", "Courses"],
  ["tests", "tests", "Tests"],
  ["cohort", "cohort", "Cohort"],
  ["profile", "profile", "Profile"],
];
const adminTabs = [
  ["courses", "courses", "Courses"],
  ["tests", "tests", "Tests"],
  ["cohort", "users", "Users"],
  ["doc", "purchases", "Purchases"],
  ["profile", "profile", "Profile"],
];
export function Heading({ label, title, children }) {
  return (
    <header className="page-head">
      <p className="eyebrow">{label}</p>
      <h1 className="page-title">{title}</h1>
      {children && <p className="page-sub">{children}</p>}
    </header>
  );
}
export function Action({
  href,
  children,
  quiet = false,
  small = false,
  className: extra = "",
  ...rest
}) {
  const className =
    "button " +
    (quiet ? "button--quiet" : "button--buy") +
    (small ? " button--sm" : "") + 
    (extra ? " " + extra : "");
  return href ? (
    <a href={href} className={className} {...rest}>
      {children}
    </a>
  ) : (
    <button className={className} {...rest}>
      {children}
    </button>
  );
}
export function Empty({ icon = "lock", title, children }) {
  return (
    <div className="state">
      <div className="state-mark">
        <Icon name={icon} />
      </div>
      <p className="state-title">{title}</p>
      {children}
    </div>
  );
}
export function useTask() {
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [noticeType, setNoticeType] = useState("");

  function clear() {
    setNotice("");
    setNoticeType("");
  }

  async function run(fn) {
    if (busy) return;
    setBusy(true);
    clear();
    try {
      const message = (await fn()) || "";
      setNotice(message);
      setNoticeType(message ? "success" : "");
    } catch (error) {
      setNotice(readable(error));
      setNoticeType("error");
    } finally {
      setBusy(false);
    }
  }

  return { run, busy, notice, noticeType, clear };
}

export function Notice({ text, type }) {
  if (!text) return null;

  const isError = type === "error";
  const isSuccess = type === "success";
  const style = isError
    ? {
        color: "#991b1b",
        background: "#fef2f2",
        border: "1px solid #fecaca",
        borderRadius: "10px",
        padding: "12px 16px",
        lineHeight: 1.5,
      }
    : isSuccess
      ? {
          color: "#166534",
          background: "#f0fdf4",
          border: "1px solid #bbf7d0",
          borderRadius: "10px",
          padding: "12px 16px",
          lineHeight: 1.5,
        }
      : undefined;

  return (
    <p
      className={"feedback" + (isError ? " feedback--error" : isSuccess ? " feedback--success" : "")}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      style={style}
    >
      {text}
    </p>
  );
}
export default function Member({ page, View }) {
  const router = useRouter();
  const [state, setState] = useState(null),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((r) => r + 1), []);
  useEffect(() => {
    let active = true;
    async function load() {
      setError("");
      const u = await requireUser();
      if (!u || !active) return;
      try {
        await result(
          db.rpc("register_device_label", { label: currentDeviceLabel() }),
        );
      } catch {}
      await result(db.rpc("check_device_limit"));
      const [purchases, progress, outline, isAdmin] = await Promise.all([
        result(
          db
            .from("purchases")
            .select("product,amount_inr,created_at,reference")
            .eq("user_id", u.id)
            .order("created_at", { ascending: false }),
        ),
        result(
          db.from("lesson_progress").select("lesson_id").eq("user_id", u.id),
        ),
        ["course", "courses", "dashboard"].includes(page)
          ? result(db.rpc("course_outline"))
          : null,
        ["profile", "admin"].includes(page)
          ? result(db.rpc("is_site_admin"))
          : false,
      ]);
      if (active)
        setState({
          user: u,
          catalog: outline ? courseCatalog(outline) : courses,
          isAdmin,
          purchases,
          owned: purchases.map((p) => p.product),
          done: progress.map((p) => p.lesson_id),
        });
    }
    load().catch((e) => {
      if (!active) return;
      if (isDeviceLimitError(e)) {
        location.replace(
          "/devices?next=" +
            encodeURIComponent(location.pathname + location.search),
        );
        return;
      }
      setError(readable(e));
    });
    const {
      data: { subscription },
    } = db.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") location.replace("/login");
    });
    const onShow = (e) => {
      if (e.persisted) load().catch(() => {});
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onShow);
      subscription.unsubscribe();
    };
  }, [revision, page]);
  const name =
    state?.user.user_metadata?.full_name ||
    state?.user.email?.split("@")[0] ||
    "Member";
  const avatar = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  const avatarUrl = state?.user.user_metadata?.avatar_url;
  const avatarNode = avatarUrl ? (
    <img className="avatar avatar--img" src={avatarUrl} alt={name} />
  ) : (
    <span className="avatar">{avatar}</span>
  );
  const inAdmin = page === "admin" && state?.isAdmin;
  const section = inAdmin
    ? (router.isReady && typeof router.query.tab === "string"
        ? router.query.tab
        : "courses")
    : page;
  const nav = (inAdmin ? adminTabs : tabs).map(([icon, path, label]) => (
    <a
      key={path}
      href={inAdmin ? "/admin?tab=" + path : "/" + path}
      aria-current={
        (section === "course" ? "courses" : section) === path
          ? "page"
          : undefined
      }
    >
      <Icon name={icon} />
      <span>{label}</span>
    </a>
  ));
  return (
    <div className="app-page">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="app">
        <aside className="app-side band-dark">
          <Brand />
          <nav
            className="app-nav"
            aria-label={inAdmin ? "Administration" : "Member area"}
          >
            {nav}
          </nav>
          <div className="app-user">
            <a className="avatar-link" href={inAdmin ? "/admin?tab=profile" : "/profile"} aria-label="Your profile">
              <span className="avatar">{avatar}</span>
            </a>
            <span>
              <strong>{name}</strong>
              <small>{state?.user.email}</small>
            </span>
          </div>
        </aside>
        <header className="app-topbar band-dark">
          <Brand />
          <a
            className="avatar-link"
            href={inAdmin ? "/admin?tab=profile" : "/profile"}
            aria-label="Your profile"
          >
            {avatarNode}
          </a>
        </header>
        <main id="main" className="app-main" tabIndex="-1">
          {error ? (
            <Empty title="We couldn’t load this page.">
              <p>{error}</p>
              <Action onClick={refresh}>Try again</Action>
            </Empty>
          ) : state ? (
            <View {...state} name={name} refresh={refresh} />
          ) : (
            <div aria-busy="true">
              <div className="skel skel--title" />
              <div className="skel skel--line" />
              <p role="status">Loading your page…</p>
            </div>
          )}
        </main>
        <nav
          className="app-tabbar band-dark"
          aria-label={inAdmin ? "Administration" : "Member area"}
        >
          {nav}
        </nav>
      </div>
    </div>
  );
}
