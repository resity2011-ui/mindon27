import cfg from "./calendar.json" with { type: "json" };
import template from "./template.ts";
import { getDomain, parse } from "tldts";
export type Env = {
  DB: D1Database;
  LIVE: string;
  BOT_TOKEN: string;
  OWNER: string;
  CHAT: string;
  HOOK_SECRET: string;
  CLIENT_ID: string;
  CLIENT_SECRET: string;
  REFRESH_TOKEN: string;
  DRIVE_URL: string;
  VERIFIED_URL: string;
  SIGNATURE: string;
  CONTACT: string;
  PERMISSIONS?: string;
  FEED?: string;
  HOLDS?: string;
};
export type Row = {
  id: number;
  company: string;
  name: string;
  domain: string;
  email: string;
  source: string;
  origin: string;
  day: string;
  status: string;
};
type Permit = {
  name: string;
  domain: string;
  url: string;
  allowed?: boolean; // Legacy explicit exclusions remain in effect.
  crawl: boolean;
  sme: boolean;
};
export const sql = (e: Env, q: string, ...a: any[]) =>
  a.length ? e.DB.prepare(q).bind(...a) : e.DB.prepare(q);
export const get = (e: Env, k: string) =>
  sql(e, "SELECT v FROM settings WHERE k=?", k).first<string>("v");
export const set = (e: Env, k: string, v: string) =>
  sql(e, "INSERT OR REPLACE INTO settings VALUES(?,?)", k, v).run();
export const once = async (e: Env, id: string) =>
  (await sql(e, "INSERT OR IGNORE INTO actions VALUES(?)", id).run()).meta
    .changes > 0;
export const root = (s: string) =>
  getDomain(s, { allowPrivateDomains: true })?.toLowerCase() || "";
export function key(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ı", "i")
    .replace(
      /\b(anonim|limited|ltd|sti|sirketi|sanayi|ticaret|san|tic|ve|a\.?\s*s)\b/g,
      "",
    )
    .replace(/[^a-z0-9]/g, "");
}
export function near(a: string, b: string) {
  if (a === b || a.startsWith(b) || b.startsWith(a)) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i)
  );
}
export function permits(e: Env): Permit[] {
  try {
    let a = JSON.parse(e.PERMISSIONS ?? "[]");
    if (!Array.isArray(a)) return [];
    for (let i = 1; i <= 24; i++) {
      let v = (e as any)["PERMISSIONS_" + i];
      if (v) a.push(...JSON.parse(v));
    }
    return a;
  } catch {
    return [];
  }
}
export function permit(
  e: Env,
  d: string,
  n: string,
  day: string,
  records = permits(e),
  fallback?: string,
) {
  if (e.HOLDS) {
    try {
      const held: string[] = JSON.parse(e.HOLDS);
      if (held.some((k) => near(k, key(n)))) return;
    } catch {
      return;
    }
  }
  let a = records.filter((p) => p.domain === d);
  const p =
    a[0] ??
    (fallback ? { name: n, domain: d, url: fallback, sme: false } : undefined);
  if (a.length > 1 || (a[0] && (a[0].allowed === false || a[0].crawl !== true)))
    return;
  if (
    !parse(d).isIcann ||
    /(?:bahis|casino|kumar|tütün|tobacco|alkol|vodka|whisky|vape|betting|poker|sigara|silah)/iu.test(
      n + " " + d,
    )
  )
    return;
  if (!p || !d || key(n).length < 3 || key(p.name) !== key(n) || !active(day))
    return;
  try {
    let u = new URL(p.url);
    if (
      u.protocol === "https:" &&
      !u.port &&
      !u.hostname.endsWith(".local") &&
      !/\.(pdf|zip|docx?|xlsx?|exe)$/i.test(u.pathname) &&
      !u.username &&
      !u.password &&
      root(u.hostname) === d &&
      u.hostname.match(/^[a-z0-9.-]+$/)
    )
      return p;
  } catch {}
}
export const roles = [
  "sponsorluk",
  "sponsorship",
  "kurumsaliletisim",
  "kurumsal.iletisim",
  "pazarlama",
  "marketing",
  "halklailiskiler",
  "pr",
  "iletisim",
  "info",
  "bilgi",
  "contact",
];
export const valid = (e: Env, r: Row, day: string) =>
  permit(e, r.domain, r.name, day, permits(e), r.source)?.url === r.source &&
  roles.some((x) => r.email === x + "@" + r.domain) &&
  key(r.name) === r.company;
export const daily = Math.max(0, Math.min(90, Math.floor(cfg.daily)));
export const hourly = Math.max(0, Math.min(15, Math.floor(cfg.hourly)));
export const gap = Math.max(240, cfg.interval) * 1000;
// UTC+3 throughout the two supported calendar years
export function clock(ms: number) {
  let iso = new Date(ms + 10800000).toISOString();
  return {
    day: iso.slice(0, 10),
    min: +iso.slice(11, 13) * 60 + +iso.slice(14, 16),
  };
}
export const active = (day: string) =>
  day >= "2026-01-01" && day < cfg.stop && day < "2027-03-20";
export function eligible(d: string, min = 120) {
  let half = (cfg.half as Record<string, string>)[d];
  return (
    active(d) &&
    new Date(d).getUTCDay() !== 0 &&
    !cfg.full.includes(d) &&
    (!half || min < Number(half.slice(0, 2)) * 60 + Number(half.slice(3)))
  );
}
export function target(ms: number) {
  let { day, min } = clock(ms);
  if (eligible(day) && min < 115) return day;
  if (eligible(day) && min < 480) return "";
  for (let i = 1; i <= 9; i++) {
    let d = clock(ms + i * 86400000).day;
    if (eligible(d)) return d;
  }
  return "";
}
export const windowOpen = (ms: number) => {
  let { day, min } = clock(ms);
  return eligible(day, min) && min >= 120 && min < 480;
};
export const subject =
  "MindOn ’27 Girişimcilik Zirvesi – Sponsorluk ve İş Birliği Daveti";
export function body(e: Env, t: string | null) {
  let s = (t ?? template).trim();
  if (
    !/^https:\/\/drive\.google\.com\/(?:file\/d\/[\w-]+\/view|drive\/folders\/[\w-]+)(?:\?[\w=&%-]+)?$/.test(
      e.DRIVE_URL,
    ) ||
    e.VERIFIED_URL !== e.DRIVE_URL ||
    !e.SIGNATURE?.trim() ||
    s.split("{{drive_url}}").length !== 2 ||
    s.split("{{signature}}").length !== 2
  )
    return "";
  s = s
    .replace("{{drive_url}}", () => e.DRIVE_URL)
    .replace("{{signature}}", () => e.SIGNATURE.replaceAll("\\n", "\n"));
  return /[{}]|\[\[|%%|<%/.test(s) ? "" : s;
}
export function ready(e: Env) {
  return (
    e.LIVE === "true" &&
    [
      e.CLIENT_ID,
      e.CLIENT_SECRET,
      e.REFRESH_TOKEN,
      e.CONTACT,
      e.BOT_TOKEN,
      e.HOOK_SECRET,
      e.OWNER,
      e.CHAT,
    ].every((x) => x?.trim()) &&
    e.HOOK_SECRET.length >= 24 &&
    /^[1-9]\d*$/.test(e.OWNER) &&
    e.CHAT === e.OWNER
  );
}
export async function telegram(e: Env, msg: string) {
  for (let i = 0; i < msg.length;) {
    let end = Math.min(i + 3900, msg.length);
    if (end < msg.length)
      end = Math.max(
        i + 1,
        msg.lastIndexOf("\n", end) > i ? msg.lastIndexOf("\n", end) + 1 : end,
      );
    let res = await fetch(
      "https://api.telegram.org/bot" + e.BOT_TOKEN + "/sendMessage",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: e.CHAT,
          text: msg.slice(i, end),
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) throw Error("Telegram");
    i = end;
    if (i < msg.length) await new Promise((r) => setTimeout(r, 1100));
  }
}
