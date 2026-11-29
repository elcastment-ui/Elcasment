// POST /api/auth {aksi: "kode", email} | {aksi: "masuk", email, kode} | {aksi: "keluar"}
// GET  /api/auth -> status sesi
const { handler, UserError } = require("../lib/http");
const sesi = require("../lib/session");
const config = require("../lib/config");
const data = require("../lib/data");

module.exports = handler(["GET", "POST"], async (req, res) => {
  if (req.method === "GET") {
    const s = sesi.bacaSesi(req);
    return s ? { masuk: true, email: s.email, admin: s.admin } : { masuk: false };
  }
  const d = req.data || {};
  if (d.aksi === "kode") return data.mintaKode(d.email);
  if (d.aksi === "masuk") {
    const email = await data.cekKode(d.email, d.kode);
    const admin = config.adminEmails().indexOf(email) >= 0;
    sesi.buatSesi(res, email, admin);
    return { ok: true, admin };
  }
  if (d.aksi === "keluar") { sesi.hapusSesi(res); return { ok: true }; }
  throw new UserError("Aksi tidak dikenal.");
});
