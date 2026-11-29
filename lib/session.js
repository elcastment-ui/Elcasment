// Sesi login di cookie bertanda tangan (HMAC). Peran admin selalu dicek ulang dari ADMIN_EMAILS.
const crypto = require("crypto");
const config = require("./config");
const { UserError } = require("./http");

const COOKIE = "elc_sesi";
const b64 = (s) => Buffer.from(s).toString("base64url");
const tandaTangan = (data) => crypto.createHmac("sha256", config.sessionSecret()).update(data).digest("base64url");

function buatSesi(res, email, admin) {
  const umur = admin ? 12 * 3600 : 14 * 86400; // admin 12 jam, pelanggan 14 hari
  const data = b64(JSON.stringify({ e: email, x: Date.now() + umur * 1000 }));
  const token = data + "." + tandaTangan(data);
  res.setHeader("set-cookie", COOKIE + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + umur);
}

function hapusSesi(res) {
  res.setHeader("set-cookie", COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
}

function bacaSesi(req) {
  const m = new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)").exec(req.headers.cookie || "");
  if (!m) return null;
  const [data, sig] = m[1].split(".");
  if (!data || !sig) return null;
  const harap = tandaTangan(data);
  if (harap.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(harap), Buffer.from(sig))) return null;
  let p;
  try { p = JSON.parse(Buffer.from(data, "base64url").toString("utf8")); } catch (e) { return null; }
  if (!p.e || !p.x || p.x < Date.now()) return null;
  const email = String(p.e).toLowerCase();
  return { email, admin: config.adminEmails().indexOf(email) >= 0 };
}

function wajibLogin(req) {
  const s = bacaSesi(req);
  if (!s) throw new UserError("Sesi berakhir, silakan masuk lagi.", 401);
  return s;
}

function wajibAdmin(req) {
  const s = wajibLogin(req);
  if (!s.admin) throw new UserError("Halaman ini khusus admin.", 403);
  return s;
}

const hashKode = (email, kode) => crypto.createHmac("sha256", config.sessionSecret()).update(email + ":" + kode).digest("hex");

module.exports = { buatSesi, hapusSesi, bacaSesi, wajibLogin, wajibAdmin, hashKode };
