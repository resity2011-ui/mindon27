import {
  type Env,
  type Row,
  sql,
  set,
  get,
  once,
  clock,
  active,
  eligible,
  windowOpen,
  target,
  ready,
  body,
  subject,
  root,
  key,
  valid,
  daily,
  hourly,
  gap,
  telegram,
} from "./core.ts";
import { research } from "./research.ts";
import template from "./template.ts";
const enc = (s: string) =>
  btoa(
    Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(
      "",
    ),
  );
export function mime(email: string, text: string) {
  let parts = subject
    .match(/.{1,27}/gu)!
    .map((s) => "=?UTF-8?B?" + enc(s) + "?=")
    .join("\r\n ");
  return enc(
    [
      "To: " + email,
      "Subject: " + parts,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      enc(text.replace(/\r?\n/g, "\r\n"))
        .match(/.{1,76}/g)!
        .join("\r\n"),
    ].join("\r\n"),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
async function token(e: Env) {
  let r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: e.CLIENT_ID,
      client_secret: e.CLIENT_SECRET,
      refresh_token: e.REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(10000),
  });
  let a: any = await r.json();
  if (
    !r.ok ||
    !a.access_token ||
    (a.scope && a.scope !== "https://www.googleapis.com/auth/gmail.send")
  )
    throw Error("OAuth");
  return a.access_token;
}
const blocked =
  "NOT EXISTS(SELECT 1 FROM blocks WHERE k IN (queue.company,queue.domain,queue.email))";
const running = "(SELECT v FROM settings WHERE k='paused')='0'";
const budget = `(SELECT count(*) FROM queue WHERE stamp>?)<? AND (SELECT count(*) FROM queue WHERE stamp>?)<? AND (SELECT count(*) FROM queue WHERE day=? AND stamp IS NOT NULL)<?`;
const args = (now: number, d: string) => [
  now - gap,
  1,
  now - 3600000,
  hourly,
  d,
  daily,
];
async function send(e: Env, d: string) {
  let now = Date.now();
  let r = await sql(
    e,
    `SELECT * FROM queue WHERE status='pending' AND day=? AND ${running} AND ${blocked} AND ${budget} ORDER BY id LIMIT 1`,
    d,
    ...args(now, d),
  ).first<Row>();
  if (!r) return;
  if (!valid(e, r, d)) {
    await sql(
      e,
      "UPDATE queue SET status='invalid' WHERE id=? AND status='pending'",
      r.id,
    ).run();
    return;
  }
  let auth;
  try {
    auth = await token(e);
  } catch {
    await set(e, "issue" + d, "OAuth doğrulanamadı");
    return;
  }
  let t = (await get(e, "template")) ?? template;
  let msg = body(e, t);
  if (!msg) return;
  let raw = mime(r.email, msg);
  now = Date.now();
  if (!windowOpen(now) || clock(now).day !== d) return;
  // Reserve before any external effect. A crash leaves an uncertain result.
  let claim = await sql(
    e,
    `UPDATE queue SET status='unknown',stamp=? WHERE id=? AND day=? AND status='pending' AND ${running} AND ${blocked} AND ${budget}
 AND NOT EXISTS (SELECT 1 FROM queue other WHERE other.id<>queue.id AND (other.company=queue.company OR other.domain=queue.domain OR other.email=queue.email))`,
    now,
    r.id,
    d,
    ...args(now, d),
  ).run();
  if (!claim.meta.changes) return;
  let ok = await sql(
    e,
    `SELECT id FROM queue WHERE id=? AND status='unknown' AND ${running} AND ${blocked}`,
    r.id,
  ).first();
  if (
    !ok ||
    !ready(e) ||
    !valid(e, r, d) ||
    !windowOpen(Date.now()) ||
    clock(Date.now()).day !== d
  ) {
    await sql(
      e,
      `UPDATE queue SET status=CASE WHEN ${blocked} THEN 'pending' ELSE 'blocked' END,stamp=NULL WHERE id=?`,
      r.id,
    ).run();
    return;
  }
  let stamp = Date.now(),
    status = "unknown",
    reason = "manuel kontrol gerekli";
  try {
    if (!windowOpen(stamp)) return;
    let res = await fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + auth,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(20000),
      },
    );
    reason = "HTTP " + res.status;
    if (res.ok) status = "accepted";
    else if (res.status >= 400 && res.status < 500 && res.status !== 408)
      status = "error";
    if ([401, 403, 429].includes(res.status)) await set(e, "paused", "1");
  } catch {}
  await sql(
    e,
    "UPDATE queue SET status=?,stamp=?,reason=? WHERE id=?",
    status,
    stamp,
    reason,
    r.id,
  ).run();
}
async function summary(e: Env, d: string) {
  if (await get(e, "summary" + d)) return;
  await sql(
    e,
    "INSERT OR IGNORE INTO deferred SELECT day,id FROM queue WHERE day=? AND status='pending'",
    d,
  ).run();
  let rows = await sql(
    e,
    "SELECT status,count(*) n FROM queue WHERE day=? GROUP BY status",
    d,
  ).all<{ status: string; n: number }>();
  let m = Object.fromEntries(rows.results.map((x) => [x.status, x.n]));
  let why = [
    await get(e, "issue" + d),
    (await get(e, "paused")) === "1" ? "duraklatıldı" : "",
    m.pending ? "süre veya kota doldu" : "",
    m.blocked ? "engel" : "",
    m.invalid ? "kaynak veya şirket kontrolü başarısız" : "",
    rows.results.reduce((n, r) => n + r.n, 0) < daily
      ? "yeterli doğrulanmış şirket bulunamadı"
      : "",
  ].filter(Boolean);
  if (!(await once(e, "summary" + d))) return;
  await telegram(
    e,
    `${d} • Gmail kabulü ${m.accepted || 0} (teslimat teyidi değildir). Hatalı ${m.error || 0}, belirsiz ${m.unknown || 0} (manuel kontrol gerekli), ertelenen ${m.pending || 0}. ${why.join(", ")}`,
  );
  await set(e, "summary" + d, "1");
}
export async function tick(e: Env) {
  let now = Date.now(),
    { day, min } = clock(now);
  if (!active(day) || !ready(e) || !body(e, await get(e, "template"))) return;
  if (windowOpen(now)) return send(e, day);
  if (eligible(day) && min >= 480) await summary(e, day);
  if ((await get(e, "paused")) === "0") await research(e, target(Date.now()));
}
export async function command(e: Env, u: any) {
  let m = u?.message;
  if (
    !m ||
    m.chat?.type !== "private" ||
    String(m.chat.id) !== e.CHAT ||
    String(m.from?.id) !== e.OWNER ||
    !Number.isSafeInteger(u.update_id) ||
    !m.text
  )
    return "";
  if (!(await once(e, "tg" + u.update_id))) return "";
  let cmd = m.text.trim().split(/\s/)[0],
    a = m.text.trim().slice(cmd.length).trim();
  if (cmd === "/durdur" || cmd === "/devam") {
    await set(e, "paused", cmd === "/durdur" ? "1" : "0");
    return cmd === "/durdur"
      ? "Duraklatıldı."
      : "Duraklatma kaldırıldı. Saat ve kota sınırları geçerli.";
  }
  if (cmd === "/engelle" || cmd === "/cikar") {
    let r = /^\d+$/.test(a)
      ? await sql(e, "SELECT * FROM queue WHERE id=?", Number(a)).first<Row>()
      : null;
    let k =
      r?.domain ??
      (a.includes(".") && !a.includes(" ")
        ? root(a.split("@").pop()!)
        : key(a));
    if (!k || (!r && /^\d+$/.test(a)))
      return "Şirket numarası, alan adı veya unvan girin.";
    let ops = [
      sql(
        e,
        "UPDATE queue SET status='blocked' WHERE status='pending' AND ? IN (company,domain,email)",
        k,
      ),
    ];
    if (cmd === "/engelle")
      ops.unshift(sql(e, "INSERT OR IGNORE INTO blocks VALUES(?)", k));
    await e.DB.batch(ops);
    return "İşlendi • " + k;
  }
  if (cmd === "/metin") {
    if (!a) return (await get(e, "template")) ?? template;
    if (!body(e, a))
      return "Drive doğrulamasını ve {{drive_url}} ile {{signature}} alanlarını kontrol edin.";
    if (windowOpen(Date.now()))
      return "Metni gönderim saatleri dışında düzenleyin.";
    await set(e, "template", a);
    return "Ortak metin kaydedildi.";
  }
  if (cmd === "/liste" && /^aday( \d+)?$/.test(a)) {
    const start = Math.max(0, Number(a.split(" ")[1] || 1) - 1) * 20;
    const list = await sql(
      e,
      "SELECT name,domain,source FROM candidates c WHERE NOT EXISTS (SELECT 1 FROM queue q WHERE q.domain=c.domain) AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.k=c.domain) ORDER BY rowid LIMIT 20 OFFSET ?",
      start,
    ).all<Row>();
    return (
      "Gönderime alınmayan adaylar\n" +
      (list.results
        .map((x) => x.name + " • " + x.domain + "\n" + x.source)
        .join("\n") || "Liste boş.")
    );
  }
  if (cmd === "/liste") {
    let d = /^\d{4}-\d\d-\d\d$/.test(a)
      ? a
      : target(Date.now()) || clock(Date.now()).day;
    let rows = await sql(
      e,
      "SELECT * FROM queue WHERE day=? ORDER BY id LIMIT 90",
      d,
    ).all<Row>();
    return (
      d +
      "\n" +
      (rows.results
        .map(
          (r) =>
            `#${r.id} ${r.name} • ${r.email} • ${({ pending: "bekliyor", unknown: "manuel kontrol gerekli", accepted: "Gmail kabul etti", error: "hata", blocked: "çıkarıldı", invalid: "geçersiz" } as any)[r.status]}\n${r.source}\n${r.origin}`,
        )
        .join("\n") || "Liste boş.")
    );
  }
  if (cmd === "/durum") {
    const total = await sql(
      e,
      "SELECT COUNT(*) n FROM candidates",
    ).first<number>("n");
    const pending = await sql(
      e,
      "SELECT COUNT(*) n FROM queue WHERE status='pending'",
    ).first<number>("n");
    const details =
      "Aday " +
      total +
      " • Gönderim bekleyen " +
      pending +
      " • Drive " +
      (body(e, await get(e, "template")) ? "doğrulandı" : "doğrulama gerekli");
    return `${!active(clock(Date.now()).day) ? "Kampanya kapalı" : ready(e) && body(e, await get(e, "template")) ? "Canlı" : "Test"} • ${(await get(e, "paused")) === "1" ? "duraklatıldı" : "duraklatma yok"} • Günlük ${daily}, saatlik ${hourly}.${(await get(e, "issue" + (target(Date.now()) || clock(Date.now()).day))) || ""}\n${details}`;
  }
  return "/liste [YYYY-AA-GG] /durum /durdur /devam /engelle alanadı /cikar numara /metin";
}
export default {
  async scheduled(_: ScheduledController, e: Env) {
    // Cron can arrive a few seconds before the 240-second interval has elapsed.
    if (windowOpen(Date.now()) && ready(e)) {
      const last = await sql(e, "SELECT max(stamp) t FROM queue").first<number>(
        "t",
      );
      const wait = Number(last) + gap - Date.now();
      if (wait > 0 && wait < 60000)
        await new Promise((r) => setTimeout(r, wait));
    }
    await tick(e);
  },
  async fetch(req: Request, e: Env) {
    if (
      req.method !== "POST" ||
      new URL(req.url).pathname !== "/telegram" ||
      !e.HOOK_SECRET ||
      e.HOOK_SECRET.length < 24 ||
      req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== e.HOOK_SECRET
    )
      return new Response(null, { status: 404 });
    let response = await command(e, await req.json());
    if (response) await telegram(e, response);
    return new Response("ok");
  },
};
