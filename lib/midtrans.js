// Midtrans Snap: membuat transaksi & memeriksa notifikasi (webhook).
// Env Vercel: MIDTRANS_SERVER_KEY (wajib), MIDTRANS_PRODUCTION = "true" untuk transaksi nyata (default sandbox).
const crypto = require("crypto");

const kunci = () => String(process.env.MIDTRANS_SERVER_KEY || "").trim();
const produksi = () => /^(true|1|ya|yes)$/i.test(String(process.env.MIDTRANS_PRODUCTION || "").trim());
const siap = () => kunci().length > 10;
const urlSnap = () => (produksi() ? "https://app.midtrans.com" : "https://app.sandbox.midtrans.com") + "/snap/v1/transactions";

// Metode per tombol: QRIS/e-wallet (biaya ditanggung Elcastment) dan Transfer Bank / VA (biaya dibebankan ke pelanggan).
const METODE = {
  qris: ["other_qris", "gopay", "shopeepay"],
  va: ["bca_va", "bni_va", "bri_va", "permata_va", "echannel", "cimb_va", "other_va"]
};

/** Buat transaksi Snap. Mengembalikan { token, redirect_url }. */
async function buatTransaksi(o) {
  const body = {
    transaction_details: { order_id: o.orderId, gross_amount: o.gross },
    item_details: o.items,
    customer_details: { first_name: String(o.nama || "").slice(0, 50), email: o.email || undefined },
    enabled_payments: METODE[o.metode],
    callbacks: { finish: o.finishUrl },
    expiry: { unit: "hours", duration: 24 }
  };
  const res = await fetch(urlSnap(), {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", authorization: "Basic " + Buffer.from(kunci() + ":").toString("base64") },
    body: JSON.stringify(body)
  });
  const teks = await res.text();
  let j = {};
  try { j = JSON.parse(teks); } catch (e) { /* biarkan kosong */ }
  if (!res.ok || !j.redirect_url) {
    const pesan = (j.error_messages && j.error_messages.join("; ")) || teks.slice(0, 200);
    throw new Error("Midtrans " + res.status + ": " + pesan);
  }
  return { token: j.token, redirect_url: j.redirect_url };
}

/** Cek signature_key notifikasi: SHA512(order_id + status_code + gross_amount + server_key). */
function signatureValid(n) {
  if (!siap() || !n || typeof n.signature_key !== "string") return false;
  const h = crypto.createHash("sha512").update(String(n.order_id) + String(n.status_code) + String(n.gross_amount) + kunci()).digest("hex");
  const a = Buffer.from(h, "hex"), b = Buffer.from(n.signature_key, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Status Midtrans -> status order Elcastment. */
function statusDari(n) {
  const t = String(n.transaction_status || "");
  if (t === "settlement" || (t === "capture" && String(n.fraud_status || "accept") === "accept")) return "LUNAS";
  if (t === "pending") return "MENUNGGU";
  if (t === "expire") return "KEDALUWARSA";
  if (t === "cancel" || t === "deny" || t === "failure") return "BATAL";
  if (t === "refund" || t === "partial_refund") return "REFUND";
  return "";
}

module.exports = { siap, produksi, buatTransaksi, signatureValid, statusDari, METODE };
