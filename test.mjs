import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { tick, command } from "./worker.ts";
import { eligible, body, key, near, sql, get, target, permit } from "./core.ts";
import { address, discover, verify } from "./research.ts";
import template from "./template.ts";
let db, e, now, calls, notes, mode, updates;
const day = "2027-02-01",
  at = (t, d = day) => (now = Date.parse(d + "T" + t + "+03:00"));
Date.now = () => now;
function add(i, queued = true) {
  let name = "Firma" + String(i).padStart(4, "0") + "Yazilim" + i * 137,
    domain = "d" + i + ".com",
    url = "https://" + domain + "/contact";
  let p = {
    name,
    domain,
    url,
    crawl: true,
    sme: true,
  };
  e.PERMISSIONS = JSON.stringify([...JSON.parse(e.PERMISSIONS), p]);
  if (queued)
    db.prepare(
      "INSERT INTO queue(company,name,domain,email,source,origin,day) VALUES(?,?,?,?,?,?,?)",
    ).run(key(name), name, domain, "info@" + domain, url, "test", day);
  return p;
}
const one = (q) => db.prepare(q).get();
const cmd = (text, id = ++updates, from = 1) =>
  command(e, {
    update_id: id,
    message: { text, chat: { type: "private", id: 1 }, from: { id: from } },
  });
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001.sql", "utf8"));
  let url = "https://drive.google.com/file/d/abc/view";
  e = {
    DB: {
      prepare(q) {
        let s = db.prepare(q),
          a = [];
        return {
          bind(...b) {
            a = b;
            return this;
          },
          async run() {
            return { meta: s.run(...a) };
          },
          async first(k) {
            let r = s.get(...a);
            return (k ? r?.[k] : r) ?? null;
          },
          async all() {
            return { results: s.all(...a) };
          },
        };
      },
      batch: async (ops) => Promise.all(ops.map((x) => x.run())),
    },
    LIVE: "true",
    BOT_TOKEN: "test",
    OWNER: "1",
    CHAT: "1",
    HOOK_SECRET: "x".repeat(32),
    CONTACT: "test",
    CLIENT_ID: "id",
    CLIENT_SECRET: "secret",
    REFRESH_TOKEN: "test",
    DRIVE_URL: url,
    VERIFIED_URL: url,
    SIGNATURE: "Test",
    PERMISSIONS: "[]",
  };
  calls = [];
  notes = [];
  mode = "ok";
  updates = 0;
  at("02:00");
  globalThis.fetch = async (url, o) => {
    if (url === "https://oauth2.googleapis.com/token") {
      if (mode === "late") at("08:00");
      return Response.json({ access_token: "fake" });
    }
    if (url.startsWith("https://api.telegram.org/")) {
      notes.push(JSON.parse(o.body).text);
      return Response.json({ ok: true });
    }
    if (url.startsWith("https://query.wikidata.org/"))
      return Response.json({
        results: {
          bindings: [
            {
              name: { value: "Firma0001Yazilim137" },
              item: { value: "https://www.wikidata.org/wiki/Q1" },
              site: { value: "https://d1.com/contact" },
            },
          ],
        },
      });
    if (url.endsWith("/robots.txt")) return new Response("");
    if (url === "https://d1.com/contact") return new Response("info@d1.com");
    if (url.startsWith("https://dns.google/"))
      return Response.json({
        Status: 0,
        Answer: [{ type: 15, data: "10 mx.d1.com." }],
      });
    assert.equal(
      url,
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    );
    calls.push({
      now,
      text: Buffer.from(JSON.parse(o.body).raw, "base64url").toString(),
    });
    if (mode === "timeout") throw Error();
    return new Response("{}", { status: mode === "error" ? 400 : 200 });
  };
});
test("Otomatik başlangıç, 90 ayrı ileti, aynı metin, 07.56 ve tek özet", async () => {
  for (let i = 1; i <= 91; i++) add(i);
  at("01:59");
  await tick(e);
  assert.equal(calls.length, 0);
  for (let i = 0; i < 360; i++) {
    at("02:00");
    now += i * 60000;
    await tick(e);
  }
  assert.equal(calls.length, 90);
  assert.equal(calls[0].now, at("02:00"));
  assert.equal(calls.at(-1).now, at("07:56"));
  for (let c of calls)
    assert.ok(
      calls.filter((x) => x.now > c.now - 3600000 && x.now <= c.now).length <=
        15,
    );
  assert.equal(new Set(calls.map((c) => c.text.split("\r\n")[0])).size, 90);
  assert.equal(
    new Set(calls.map((c) => c.text.slice(c.text.indexOf("\n")))).size,
    1,
  );
  assert.doesNotMatch(calls[0].text, /^(cc|bcc):/im);
  at("08:00");
  await tick(e);
  await tick(e);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /kabulü 90.*ertelenen 1/);
  assert.equal(calls.length, 90);
});
test("Kayan saat ve günlük sayaçlar bağımsız", async () => {
  for (let i = 0; i < 91; i++) add(i);
  db.prepare("UPDATE queue SET stamp=?,status='accepted' WHERE id<=15").run(
    now - 3500000,
  );
  await tick(e);
  assert.equal(calls.length, 0);
  db.prepare("UPDATE queue SET stamp=?,status='accepted' WHERE id<=90").run(
    now - 3700000,
  );
  await tick(e);
  assert.equal(calls.length, 0);
});
test("Yetki, işlem tekrarı, liste, çıkarma ve engel", async () => {
  add(1);
  add(2);
  assert.equal(await cmd("/liste", 40, 2), "");
  assert.match(await cmd("/liste"), /info@d1.com/);
  await cmd("/cikar 1", 10);
  assert.equal(await cmd("/devam", 10), "");
  await cmd("/engelle info@d2.com");
  await tick(e);
  assert.equal(calls.length, 0);
  assert.equal(
    (
      await worker.fetch(
        new Request("https://test/telegram", { method: "POST" }),
        e,
      )
    ).status,
    404,
  );
});
test("Acil durdurma, devam ve aralık", async () => {
  add(1);
  add(2);
  await cmd("/durdur");
  await tick(e);
  assert.equal(calls.length, 0);
  await cmd("/devam");
  await tick(e);
  now += 239999;
  await tick(e);
  assert.equal(calls.length, 1);
  now++;
  await tick(e);
  assert.equal(calls.length, 2);
});
test("Tatil, pazar, yarım gün ve son tarih", async () => {
  add(1);
  for (let d of ["2026-05-27", "2027-03-09", "2027-02-07", "2027-03-20"]) {
    assert.equal(eligible(d), false);
    at("02:00", d);
    await tick(e);
  }
  assert.ok(eligible("2027-03-08", 779));
  assert.ok(!eligible("2027-03-08", 780));
  assert.equal(target(at("09:00", "2027-03-19")), "");
  assert.equal(calls.length, 0);
});
test("OAuth gecikmesi 08.00 kesimini geçemez", async () => {
  add(1);
  at("07:59");
  mode = "late";
  await tick(e);
  assert.equal(calls.length, 0);
  await tick(e);
  assert.equal(one("SELECT count(*) n FROM deferred").n, 1);
});
test("Belirsiz sonuç tekrar edilmez, hata ayrılır", async () => {
  add(1);
  mode = "timeout";
  await tick(e);
  now += 300000;
  await tick(e);
  assert.equal(one("SELECT status FROM queue").status, "unknown");
  assert.equal(calls.length, 1);
  add(2);
  mode = "error";
  await tick(e);
  assert.equal(one("SELECT status FROM queue WHERE id=2").status, "error");
});
test("Paralel iş ve mükerrer şirket", async () => {
  add(1);
  add(2);
  await Promise.all([tick(e), tick(e)]);
  assert.equal(calls.length, 1);
  assert.throws(() => add(1));
  assert.equal(key("İncir Ltd. Şti."), key("INCIR A.Ş."));
  assert.ok(near("incir", "incirr"));
});
test("Açık dışlama, metin, Drive, test modu", async () => {
  let p = add(1);
  e.LIVE = "false";
  await tick(e);
  assert.equal(body(e, template + "{{x}}"), "");
  e.LIVE = "true";
  e.VERIFIED_URL = "";
  await tick(e);
  e.VERIFIED_URL = e.DRIVE_URL;
  e.PERMISSIONS = JSON.stringify([{ ...p, allowed: false }]);
  await tick(e);
  assert.equal(calls.length, 0);
});
test("Keşif, adres sırası, MX, ertesi gün yeniden doğrulama", async () => {
  assert.equal(
    address("ali@d1.com info@d1.com sponsorluk@d1.com", "d1.com"),
    "sponsorluk@d1.com",
  );
  let p = add(1, false);
  at("01:00");
  await discover(e, day, 0);
  let c = one("SELECT * FROM candidates");
  await verify(e, day, c);
  assert.equal(one("SELECT email FROM queue").email, "info@d1.com");
  at("08:00");
  await tick(e);
  assert.equal(one("SELECT day FROM queue").day, "2027-02-02");
});
test("Sadece gmail.send ve gönderim uç noktası", () => {
  let code = ["worker.ts", "oauth.mjs"]
    .map((x) => readFileSync(x, "utf8"))
    .join("");
  assert.deepEqual(
    [...new Set(code.match(/https:\/\/www.googleapis.com\/auth\/[\w.]+/g))],
    ["https://www.googleapis.com/auth/gmail.send"],
  );
  assert.deepEqual(code.match(/https:\/\/gmail.googleapis.com[^"]+/g), [
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
  ]);
});

test("Site tarama engeli ve eksik kurulum korunur", async () => {
  let p = add(1);
  e.PERMISSIONS = JSON.stringify([{ ...p, crawl: false }]);
  await tick(e);
  assert.equal(one("SELECT status FROM queue").status, "invalid");
  e.PERMISSIONS = "[]";
  e.CLIENT_SECRET = "";
  await tick(e);
  assert.equal(calls.length, 0);
});
test("Ortak metin düzenleme satırları korur", async () => {
  add(1);
  at("01:00");
  await cmd("/metin Merhaba\n\n{{drive_url}}\n{{signature}}");
  assert.match(await cmd("/metin"), /Merhaba\n\n/);
  at("02:00");
  await tick(e);
  assert.match(
    Buffer.from(calls[0].text.split("\r\n\r\n")[1], "base64").toString(),
    /^Merhaba\r\n\r\n/,
  );
});
test("Kaynak hatası bildirilir", async () => {
  add(1, false);
  at("01:00");
  let mock = fetch;
  globalThis.fetch = (u, o) =>
    u.includes("wikidata.org") ? Promise.reject(Error()) : mock(u, o);
  await tick(e);
  assert.match(notes[0], /Wikidata okunamadı/);
  assert.equal(calls.length, 0);
});
test("Bekleyen görüşme ve benzer adlar engellenir", async () => {
  let p = add(1);
  e.HOLDS = JSON.stringify([key(p.name)]);
  await tick(e);
  assert.equal(calls.length, 0);
});
test("Durum ekranı Drive ve kuyruk sayılarını bildirir", async () => {
  add(1);
  e.LIVE = "false";
  assert.match(await cmd("/durum"), /Test.*\nAday 0.*bekleyen 1.*doğrulandı/);
});

test("Şirket onay listesi olmadan keşif, web, MX ve sahte gönderim", async () => {
  delete e.PERMISSIONS;
  at("01:00");
  await tick(e);
  at("01:01");
  await tick(e);
  assert.equal(one("SELECT count(*) n FROM queue WHERE status='pending'").n, 1);
  at("02:00");
  await tick(e);
  assert.equal(calls.length, 1);
  assert.equal(one("SELECT status FROM queue").status, "accepted");
});
test("Onay listesi yokken engel, bekleyen görüşme ve kişisel adres korunur", async () => {
  const p = add(1);
  add(2);
  add(3);
  e.PERMISSIONS = "[]";
  await cmd("/engelle " + p.domain);
  e.HOLDS = JSON.stringify([key("Firma0002Yazilim274")]);
  db.exec("UPDATE queue SET email='ayse@d3.com' WHERE id=3");
  for (let j = 0; j < 3; j++) {
    await tick(e);
    now += 240000;
  }
  assert.equal(calls.length, 0);
});
