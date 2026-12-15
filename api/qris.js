// GET /api/qris?n=135000 -> gambar PNG QRIS Elcastment dengan nominal sudah terisi.
// Dipakai di halaman Daftar/Konfirmasi/Akun dan di email (Gmail tidak menampilkan SVG, jadi PNG).
const QRCode = require("qrcode");
const Q = require("../lib/qris");
const { handler, UserError } = require("../lib/http");

module.exports = handler(["GET"], async (req, res) => {
  const n = Number(String(req.q.n || "").replace(/[^\d]/g, ""));
  if (!(n >= 1000 && n <= 100000000)) throw new UserError("Nominal tidak valid.");
  const png = await QRCode.toBuffer(Q.dinamis(Q.payloadDasar(), n), { errorCorrectionLevel: "M", margin: 2, width: 480, type: "png" });
  res.statusCode = 200;
  res.setHeader("content-type", "image/png");
  res.setHeader("cache-control", "public, max-age=86400, s-maxage=604800");
  res.end(png);
});
