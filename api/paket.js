// GET /api/paket -> daftar paket & harga dari Paket_Pricing (untuk form daftar & Beranda)
// GET /api/paket?bayar=1 -> status pembayaran otomatis { midtrans, biayaVA, qrisManual } (dipakai GAS untuk email tagihan)
const { handler } = require("../lib/http");
const data = require("../lib/data");

module.exports = handler(["GET"], async (req) => (req.q && req.q.bayar ? { bayar: await data.statusBayar() } : await semua()));
// Beranda: paket + link banner iklan sekaligus (satu panggilan).
async function semua() {
  const [paket, iklan] = await Promise.all([data.paketPublik(), data.iklanPublik()]);
  return { paket, iklan };
}
