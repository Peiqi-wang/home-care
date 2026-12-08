// Supabase Edge Function「push」：真正把通知送到 iPhone／iPad／電腦的通知列
//
// 兩種呼叫方式：
//   { "action": "key" }                     網頁要訂閱時拿公開金鑰（第一次會自動產生一組金鑰存進資料庫）
//   { "secret": "...", "users": [...], ... } 資料庫（007 的觸發器和排程）要送通知時呼叫，secret 對了才送
//
// 部署：Supabase 後台 → Edge Functions → Deploy a new function → 名稱填 push → 貼上這個檔案
//      部署後到這個函式的 Details 把「Enforce JWT Verification」關掉（資料庫呼叫時不會帶登入憑證）
// 金鑰全部存在資料庫的 push_settings，只有這個函式（用 Supabase 自動提供的管理權限）讀得到，不用另外設定密碼

import { createClient } from "npm:@supabase/supabase-js@2";

// ---- 推播加密（開始；本機測試會抽出這一段） ----
// 推播加密和簽章（標準 Web Push：RFC 8291 aes128gcm 加密、RFC 8292 VAPID 簽章）
// 只用瀏覽器標準的 Web Crypto，Supabase Edge Function（Deno）和 Node 都能跑，不需要外部套件

const enc = new TextEncoder();

// base64url ↔ 位元組
function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(str: string): Uint8Array {
  const s = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

// 把幾段位元組接起來
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}

// HMAC-SHA256
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

// 產生一組 VAPID 金鑰：私鑰（JWK，存資料庫）＋公鑰（base64url，給網頁訂閱用）
async function generateVapidKeys(): Promise<{ privateJWK: JsonWebKey; publicKey: string }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateJWK = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicKey = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  return { privateJWK, publicKey };
}

// 從私鑰 JWK 算出公鑰（base64url）
function publicKeyFromJWK(jwk: JsonWebKey): string {
  return b64urlEncode(concat(new Uint8Array([4]), b64urlDecode(jwk.x!), b64urlDecode(jwk.y!)));
}

// VAPID 簽章：證明通知是我們的伺服器送的
async function vapidHeader(endpoint: string, privateJWK: JsonWebKey, contact: string): Promise<string> {
  const aud = new URL(endpoint).origin;
  const head = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64urlEncode(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact })));
  const key = await crypto.subtle.importKey("jwk", { ...privateJWK, key_ops: ["sign"], ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64urlEncode(sig)}, k=${publicKeyFromJWK(privateJWK)}`;
}

// 加密通知內容（只有那台裝置解得開）
async function encrypt(p256dh: string, auth: string, plaintext: Uint8Array): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(p256dh);
  const authSecret = b64urlDecode(auth);
  const local = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256));

  const prkKey = await hmac(authSecret, ecdh);
  const ikm = await hmac(prkKey, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);

  const aes = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(plaintext, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]);   // 每段 4096 位元組
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

// 組出要送給推播服務（Apple／Google／Mozilla）的請求
async function buildPushRequest(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: unknown,
  privateJWK: JsonWebKey,
  contact = "mailto:noreply@example.com",
): Promise<{ endpoint: string; init: RequestInit }> {
  const body = await encrypt(sub.p256dh, sub.auth, enc.encode(JSON.stringify(payload)));
  return {
    endpoint: sub.endpoint,
    init: {
      method: "POST",
      headers: {
        Authorization: await vapidHeader(sub.endpoint, privateJWK, contact),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "3600",
        Urgency: "high",
      },
      body,
    },
  };
}
// ---- 推播加密（結束） ----

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// 回傳 JSON
function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

// 讀出推播設定；還沒有金鑰就產生一組存起來
async function settings() {
  const { data, error } = await db.from("push_settings").select("*").eq("id", 1).single();
  if (error) throw new Error("讀不到 push_settings，請先執行 007：" + error.message);
  if (data.vapid_public && data.vapid_private) return data;
  const keys = await generateVapidKeys();
  const vapid_public = keys.publicKey, priv = keys.privateJWK;
  // 同時有兩個請求在產生時，只留先寫進去的那一組
  await db.from("push_settings").update({ vapid_public, vapid_private: priv }).eq("id", 1).is("vapid_public", null);
  const again = await db.from("push_settings").select("*").eq("id", 1).single();
  return again.data;
}

// 送一則通知給一台裝置；回傳 "ok"、"gone"（裝置已取消訂閱，要刪掉）或錯誤文字
async function sendOne(privateJWK: JsonWebKey, sub: { endpoint: string; p256dh: string; auth: string }, payload: unknown) {
  const { endpoint, init } = await buildPushRequest(sub, payload, privateJWK);
  const res = await fetch(endpoint, init);
  if (res.status === 404 || res.status === 410) return "gone";
  if (res.status >= 200 && res.status < 300) return "ok";
  return `HTTP ${res.status} ${await res.text().catch(() => "")}`.slice(0, 200);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const msg = await req.json().catch(() => ({}));
    const s = await settings();

    // 網頁拿公開金鑰
    if (msg.action === "key") return reply({ publicKey: s.vapid_public });

    // 資料庫要送通知：先確認是資料庫本人
    if (!msg.secret || msg.secret !== s.hook_secret) return reply({ error: "forbidden" }, 403);
    const users: string[] = Array.isArray(msg.users) ? msg.users : [];
    if (!users.length) return reply({ sent: 0 });

    const { data: subs, error } = await db.from("push_subscriptions").select("*").in("user_id", users);
    if (error) throw error;
    const payload = { title: msg.title || "安心居家照護", body: msg.body || "", url: msg.url || "nurse.html", tag: msg.tag || undefined };

    let sent = 0;
    const failed: string[] = [];
    await Promise.all((subs || []).map(async (sub) => {
      try {
        const r = await sendOne(s.vapid_private, sub, payload);
        if (r === "ok") {
          sent++;
          await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", sub.id);
        } else if (r === "gone") {
          await db.from("push_subscriptions").delete().eq("id", sub.id);
        } else failed.push(r);
      } catch (e) {
        failed.push(String((e as Error).message || e).slice(0, 200));
      }
    }));
    if (failed.length) console.error("推播失敗：", failed);
    return reply({ sent, failed: failed.length });
  } catch (e) {
    console.error(e);
    return reply({ error: String((e as Error).message || e) }, 500);
  }
});
