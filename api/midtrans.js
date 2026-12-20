// POST /api/midtrans: notifikasi pembayaran dari Midtrans (isi "Payment Notification URL" di dashboard Midtrans).
// Tidak memakai header x-elcastment; keamanannya dari signature_key (SHA512 dengan Server Key).
const data = require("../lib/data");
const { handler } = require("../lib/http");

module.exports = handler(["POST"], async (req) => data.notifMidtrans(req.data || {}), { tanpaCsrf: true });
