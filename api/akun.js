// GET /api/akun -> data pelanggan yang sedang login (layanan, riwayat, konfirmasi, pendaftaran)
const { handler } = require("../lib/http");
const sesi = require("../lib/session");
const data = require("../lib/data");

module.exports = handler(["GET"], async (req) => {
  const s = sesi.wajibLogin(req);
  return data.dataAkun(s.email, s.admin);
});
