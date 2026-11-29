// GET  /api/konfirmasi?id=...           -> info tagihan (User ID atau Registration ID)
// POST /api/konfirmasi {id, durasi}     -> kirim konfirmasi "saya sudah bayar"
const { handler } = require("../lib/http");
const data = require("../lib/data");

module.exports = handler(["GET", "POST"], async (req) => {
  if (req.method === "GET") return data.infoKonfirmasi(req.q.id);
  return data.kirimKonfirmasi((req.data || {}).id, (req.data || {}).durasi);
});
