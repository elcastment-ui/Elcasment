// POST /api/bayar { id, durasi, metode: "qris" | "va" } -> { redirect_url } halaman pembayaran Midtrans.
const data = require("../lib/data");
const { handler } = require("../lib/http");

module.exports = handler(["POST"], async (req) => data.buatPembayaran(req.data || {}));
