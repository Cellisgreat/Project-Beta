import { createClient } from "@supabase/supabase-js";
import { projectUrl, publicKey } from "./public-project";
export const db = createClient(projectUrl, publicKey);
export async function result(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
const permitted = new Set([
  "/admin",
  "/dashboard",
  "/profile",
  "/courses",
  "/course",
  "/tests",
  "/cohort",
  "/checkout",
  "/free",
  "/waitlist",
  "/contact",
]);
export function destination(value) {
  try {
    const u = new URL(value || "/dashboard", location.origin);
    const path = u.pathname.replace(/\/$/, "").replace(/\.html$/, "");
    return u.origin === location.origin && permitted.has(path)
      ? path + u.search
      : "/dashboard";
  } catch {
    return "/dashboard";
  }
}
export function login() {
  location.replace(
    "/login?next=" + encodeURIComponent(location.pathname + location.search),
  );
}
export async function requireUser() {
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) {
    if (
      !error ||
      [400, 401, 403].includes(error.status) ||
      error.name === "AuthSessionMissingError"
    ) {
      login();
      return null;
    }
    throw error;
  }
  return data.user;
}
export const readable = (e) =>
  e?.message || "The request could not be completed. Please try again.";
export function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
