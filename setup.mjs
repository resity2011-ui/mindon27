import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
const load = (file) => JSON.parse(readFileSync(file, "utf8"));
if (process.argv[2] === "webhook") {
  const { BOT_TOKEN, HOOK_SECRET } = load("secrets.private.json");
  const host = new URL(process.argv[3]);
  if (host.protocol !== "https:" || !host.hostname.endsWith(".workers.dev"))
    throw Error("workers.dev adresi gerekli");
  const res = await fetch(
    "https://api.telegram.org/bot" + BOT_TOKEN + "/setWebhook",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: host.origin + "/telegram",
        secret_token: HOOK_SECRET,
        allowed_updates: ["message"],
        max_connections: 1,
      }),
    },
  ).catch(() => null);
  console.log(res?.ok ? "Webhook hazır" : "Webhook kurulamadı");
} else {
  const s = load("config.private.json");
  const doc = readFileSync(process.argv[2], "utf8").replaceAll("\r", "");
  const signature = doc.match(
    /Saygılarımızla,\n+([\s\S]*?)\n+Bu konuda tekrar/,
  )?.[1];
  if (!signature) throw Error("V3 imzası bulunamadı");
  const { permissions, sites, ...env } = s;
  const out = {
    ...env,
    ...load("oauth.private.json"),
    SIGNATURE: signature,
    HOOK_SECRET: randomBytes(32).toString("hex"),
    LIVE: "false",
  };
  let i = 0,
    part = [];
  function save() {
    if (i > 24) throw Error("Site kayıtları çok büyük");
    out[i ? "PERMISSIONS_" + i : "PERMISSIONS"] = JSON.stringify(part);
    part = [];
    i++;
  }
  for (const p of sites ?? permissions ?? []) {
    if (Buffer.byteLength(JSON.stringify([...part, p])) > 4500) save();
    part.push(p);
  }
  save();
  for (; i <= 24; i++) out["PERMISSIONS_" + i] = "[]";
  for (const v of Object.values(out))
    if (typeof v !== "string" || Buffer.byteLength(v) > 4800)
      throw Error("Geçersiz değer");
  writeFileSync("secrets.private.json", JSON.stringify(out, null, 2), {
    flag: "wx",
    mode: 0o600,
  });
  console.log("Özel ayarlar hazır. Canlı mod kapalı.");
}
