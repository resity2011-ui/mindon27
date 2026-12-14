import { readFileSync } from "node:fs";
const { BOT_TOKEN, OWNER, CHAT, HOOK_SECRET } = JSON.parse(
  readFileSync("telegram.private.json", "utf8"),
);
if (
  !BOT_TOKEN ||
  !OWNER ||
  OWNER !== CHAT ||
  !HOOK_SECRET ||
  HOOK_SECRET.length < 24
)
  throw Error("Ayarlar eksik");
let offset = 0;
async function api(method, body) {
  const response = await fetch(
    "https://api.telegram.org/bot" + BOT_TOKEN + "/" + method,
    {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(35000),
    },
  );
  if (!response.ok) throw Error("Telegram");
  return (await response.json()).result;
}
const hook = await api("getWebhookInfo", {}).catch(() => null);
if (!hook || hook.url) throw Error("Bot doğrulanamadı veya webhook etkin");
console.log("Telegram yerel köprüsü hazır");
while (true) {
  try {
    const entries = await api("getUpdates", {
      offset,
      timeout: 25,
      allowed_updates: ["message"],
    });
    for (const u of entries) {
      let m = u.message;
      if (
        m?.chat?.type === "private" &&
        String(m.chat.id) === CHAT &&
        String(m.from?.id) === OWNER &&
        m.text?.startsWith("/") &&
        Date.now() / 1000 - m.date < 300
      ) {
        let r = await fetch("http://127.0.0.1:8787/telegram", {
          method: "POST",
          redirect: "error",
          headers: {
            "content-type": "application/json",
            "X-Telegram-Bot-Api-Secret-Token": HOOK_SECRET,
          },
          body: JSON.stringify(u),
        });
        if (!r.ok) throw Error("Worker");
      }
      offset = u.update_id + 1;
    }
  } catch {
    console.error("Bağlantı kesildi, 15 sn sonra tekrar denenecek.");
    await new Promise((r) => setTimeout(r, 15000));
  }
}
