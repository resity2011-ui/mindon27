import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const { client_id, client_secret } = JSON.parse(
  readFileSync("client_secret.private.json", "utf8"),
).installed;
const state = randomBytes(32).toString("hex"),
  verifier = randomBytes(48).toString("base64url"),
  scope = "https://www.googleapis.com/auth/gmail.send";
let redirect_uri;
const server = createServer(async (req, res) => {
  const q = new URL(req.url, redirect_uri).searchParams;
  if (q.get("state") !== state || !q.get("code"))
    return res.writeHead(400).end("Invalid request");
  server.close();
  try {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id,
        client_secret,
        redirect_uri,
        code: q.get("code"),
        code_verifier: verifier,
        grant_type: "authorization_code",
      }),
    });
    const t = await r.json();
    if (!r.ok || !t.refresh_token || t.scope !== scope) throw Error();
    writeFileSync(
      "oauth.private.json",
      JSON.stringify({
        CLIENT_ID: client_id,
        CLIENT_SECRET: client_secret,
        REFRESH_TOKEN: t.refresh_token,
      }),
      { mode: 0o600, flag: "wx" },
    );
    res.end("OK. oauth.private.json");
  } catch {
    res.writeHead(400).end("Check scope, client and output file.");
  }
});
server.listen(0, "127.0.0.1", () => {
  redirect_uri = "http://127.0.0.1:" + server.address().port;
  console.log(
    "Tarayıcıda açın",
    "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id,
        redirect_uri,
        scope,
        state,
        access_type: "offline",
        prompt: "consent",
        response_type: "code",
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      }),
  );
});
setTimeout(() => server.close(), 300000).unref();
