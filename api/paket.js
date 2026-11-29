// GET /api/paket -> daftar paket & harga dari Paket_Pricing (untuk form daftar)
const { handler } = require("../lib/http");
const data = require("../lib/data");

module.exports = handler(["GET"], async () => ({ paket: await data.paketPublik() }));
