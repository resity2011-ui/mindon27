import {
  type Env,
  type Row,
  sql,
  get,
  set,
  once,
  root,
  key,
  near,
  permit,
  permits,
  roles,
  daily,
  target,
  clock,
  telegram,
} from "./core.ts";
import cfg from "./calendar.json" with { type: "json" };
async function read(e: Env, url: string, day: string, max = 64000) {
  if (target(Date.now()) !== day) throw Error("süre");
  let r = await fetch(url, {
    headers: {
      "User-Agent": "MindOnSchool/1.0 (" + e.CONTACT + ")",
      Accept:
        "application/sparql-results+json, application/json, text/html, text/plain",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
  if (r.status === 404 && url.endsWith("/robots.txt")) return "";
  if (!r.ok || !r.body) throw Error("HTTP " + r.status);
  let reader = r.body.getReader(),
    decoder = new TextDecoder(),
    s = "";
  while (true) {
    let { value, done } = await reader.read();
    if (done) break;
    if ((max -= value.length) < 0) {
      await reader.cancel();
      throw Error("boyut");
    }
    s += decoder.decode(value, { stream: true });
  }
  return s + decoder.decode();
}
type Candidate = { name: string; site: string; source: string; domain: string };
export async function discover(e: Env, day: string, page: number) {
  const feed = page === 0 && e.FEED;
  let list: Candidate[];
  if (feed) {
    if (!feed.startsWith("https://")) throw Error("kaynak");
    list = JSON.parse(await read(e, feed, day))
      .slice(0, 20)
      .map((x: any) => ({ name: x.name, site: x.site, source: feed }));
  } else {
    const idx = page - (e.FEED ? 1 : 0);
    const kind = ["Q891723", "Q4830453", "Q783794", "Q6881511"][idx % 4];
    const offset = 20 * Math.floor(idx / 4);
    const query = `SELECT ?item ?site ?name WHERE { ?item wdt:P17 wd:Q43 ; wdt:P856 ?site ; wdt:P31 wd:${kind} ; rdfs:label ?name . FILTER(lang(?name)="tr") } LIMIT 20${offset ? " OFFSET " + offset : ""}`;
    const url =
      "https://query.wikidata.org/sparql?format=json&query=" +
      encodeURIComponent(query);
    list = JSON.parse(await read(e, url, day)).results.bindings.map(
      (x: any) => ({
        name: x.name.value,
        site: x.site.value,
        source: x.item.value,
      }),
    );
  }
  let batch = [];
  const records = permits(e);
  for (let x of list) {
    if (
      !x.name ||
      x.name.length > 120 ||
      !/^https?:\/\//.test(x.site) ||
      x.site.length > 500
    )
      continue;
    let d = root(x.site);
    if (!d) continue;
    let p = permit(e, d, x.name, day, records);
    batch.push(
      sql(
        e,
        "INSERT INTO candidates(domain,name,site,source,priority) VALUES(?,?,?,?,?) ON CONFLICT(domain) DO UPDATE SET priority=excluded.priority WHERE candidates.name=excluded.name AND candidates.priority<>excluded.priority",
        d,
        x.name,
        x.site,
        x.source,
        p?.sme ? 0 : p ? 1 : 2,
      ),
    );
  }
  if (batch.length) await e.DB.batch(batch);
  return list.length;
}
export function address(html: string, d: string) {
  let text = html
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/&#64;|&commat;/gi, "@")
    .toLowerCase();
  let found = new Set(
    text.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]*[a-z0-9]/g),
  );
  return roles.map((r) => r + "@" + d).find((a) => found.has(a));
}
export async function verify(e: Env, day: string, c: Candidate) {
  let d = c.domain,
    p = permit(
      e,
      d,
      c.name,
      day,
      permits(e),
      root(c.source) === d && c.source.startsWith("https://")
        ? c.source
        : c.site,
    );
  if (!p || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d))
    return;
  let rules = await read(e, new URL(p.url).origin + "/robots.txt", day);
  if (/^\s*(?:disallow|crawl-delay)\s*:\s*[^#\s]/im.test(rules)) return;
  await new Promise((r) => setTimeout(r, 1500));
  const html = await read(e, p.url, day, 192000);
  if (
    /no unsolicited (?:e-?mails?|messages)|sponsorluk (?:talebi|başvurusu) kabul (?:etmiyoruz|edilmemektedir)/iu.test(
      html,
    )
  )
    return;
  let email = address(html, d);
  if (!email) return;
  let mx = JSON.parse(
    await read(e, "https://dns.google/resolve?type=MX&name=" + d, day),
  );
  if (
    mx.Status !== 0 ||
    !mx.Answer?.some(
      (a: any) => a.type === 15 && /^\d+\s+[\w-]+\./.test(a.data),
    )
  )
    return;
  let k = key(c.name);
  let prev = await sql(e, "SELECT * FROM queue WHERE domain=?", d).first<Row>();
  if (prev && (prev.status !== "pending" || prev.company !== k)) return;
  let peers = await sql(
    e,
    "SELECT company FROM queue WHERE substr(company,1,2)=? AND domain<>?",
    k.slice(0, 2),
    d,
  ).all<{ company: string }>();
  if (
    peers.results.some((x) => near(k, x.company)) ||
    permits(e).some((x) => x.domain !== d && near(key(x.name), k))
  )
    return;
  if (target(Date.now()) !== day) return;
  await sql(
    e,
    `INSERT OR IGNORE INTO queue(company,name,domain,email,source,origin,day)
 SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM blocks WHERE k IN (?,?,?))
 AND (SELECT count(*) FROM queue WHERE day=? AND status='pending')<?
 ON CONFLICT(domain) DO UPDATE SET email=excluded.email,day=excluded.day,source=excluded.source WHERE status='pending' AND company=excluded.company`,
    k,
    c.name,
    d,
    email,
    p.url,
    c.source,
    day,
    k,
    d,
    email,
    day,
    daily,
  ).run();
}
export async function research(e: Env, day: string) {
  if (!day || (await get(e, "done" + day))) return;
  if (!(await once(e, "tick" + Math.floor(Date.now() / 60000)))) return;
  let count = Number(
    await sql(
      e,
      "SELECT count(*) n FROM queue WHERE day=? AND status='pending'",
      day,
    ).first("n"),
  );
  if (count >= daily) return;
  let page = Number(await get(e, "page" + day)),
    checks = Number(await get(e, "checks" + day));
  let seed = Number(await get(e, "seed" + day));
  let permissions = permits(e).sort((a, b) => Number(b.sme) - Number(a.sme));
  if ((page >= 1 || cfg.pages === 0) && seed < permissions.length) {
    let batch = permissions
      .slice(seed, seed + 15)
      .filter((p) => permit(e, p.domain, p.name, day, permissions))
      .map((p) =>
        sql(
          e,
          "INSERT INTO candidates(domain,name,site,source,priority) VALUES(?,?,?,?,?) ON CONFLICT(domain) DO UPDATE SET priority=excluded.priority WHERE candidates.name=excluded.name AND candidates.priority<>excluded.priority",
          p.domain,
          p.name,
          p.url,
          p.url,
          p.sme ? 0 : 1,
        ),
      );
    if (batch.length) await e.DB.batch(batch);
    await set(e, "seed" + day, String(seed + 15));
  }
  let c = await sql(
    e,
    "SELECT * FROM candidates c WHERE checked<? AND NOT EXISTS(SELECT 1 FROM queue q WHERE q.domain=c.domain AND q.status<>'pending') AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.k=c.domain) ORDER BY EXISTS(SELECT 1 FROM queue q WHERE q.domain=c.domain) DESC,priority,checked LIMIT 1",
    day,
  ).first<Candidate>();
  let source = "Şirket kaynağı";
  try {
    if (
      c &&
      checks < Math.min(400, cfg.checks) &&
      (checks === 0 ||
        page >= Math.min(cfg.pages, 16) ||
        checks % 12 !== 0 ||
        page > checks / 12)
    ) {
      source = c.domain;
      await set(e, "checks" + day, String(checks + 1));
      await sql(
        e,
        "UPDATE candidates SET checked=? WHERE domain=?",
        day,
        c.domain,
      ).run();
      await verify(e, day, c);
    } else if (page < Math.min(cfg.pages, 16)) {
      source = page === 0 && e.FEED ? "Dizin" : "Wikidata";
      await set(e, "page" + day, String(page + 1));
      let n = await discover(e, day, page);
      if (!n) await set(e, "issue" + day, source + " sayfası boş");
    } else if (seed >= permissions.length) await set(e, "done" + day, "1");
  } catch {
    if (source === "Wikidata") await set(e, "page" + day, "16");
    await set(e, "issue" + day, source + " erişim sorunu");
    if (await once(e, "warn" + day + source))
      await telegram(
        e,
        day + " • " + source + " okunamadı. Bu kaynaktan yeni adres eklenmedi.",
      );
  }
}
