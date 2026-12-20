// Midtrans Snap: membuat transaksi & memeriksa notifikasi (webhook).
// Env Vercel: MIDTRANS_SERVER_KEY (wajib, untuk membuat transaksi & cek status),
//             MIDTRANS_SIGNATURE_KEY (Signature Secret Key, untuk memeriksa notifikasi; sejak 28 Okt 2026 terpisah dari Server Key.
//                                     Boleh dua kunci dipisah koma saat rotasi: "kunci_baru,kunci_lama"),
//             MIDTRANS_PRODUCTION = "true" untuk transaksi nyata (default sandbox).
const crypto = require("crypto");

const kunci = () => String(process.env.MIDTRANS_SERVER_KEY || "").trim();
const produksi = () => /^(true|1|ya|yes)$/i.test(String(process.env.MIDTRANS_PRODUCTION || "").trim());
const siap = () => kunci().length > 10;
const kunciTandaTangan = () => String(process.env.MIDTRANS_SIGNATURE_KEY || "").split(",").map((x) => x.trim()).filter(Boolean);
const urlApi = () => (produksi() ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com");
const authHeader = () => "Basic " + Buffer.from(kunci() + ":").toString("base64");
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
    headers: { "content-type": "application/json", accept: "application/json", authorization: authHeader() },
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

/** Cek signature_key notifikasi: SHA512(order_id + status_code + gross_amount + kunci).
 *  Kunci yang diterima: Signature Secret Key (baru & lama saat rotasi), lalu Server Key untuk akun lama. */
function signatureValid(n) {
  if (!siap() || !n || typeof n.signature_key !== "string" || !/^[0-9a-f]{128}$/i.test(n.signature_key)) return false;
  const b = Buffer.from(n.signature_key, "hex");
  return kunciTandaTangan().concat([kunci()]).some((k) => {
    const a = Buffer.from(crypto.createHash("sha512").update(String(n.order_id) + String(n.status_code) + String(n.gross_amount) + k).digest("hex"), "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

/** Tanya status transaksi langsung ke Midtrans (dipakai tombol "Cek status" bila notifikasi terlewat). */
async function cekStatus(orderId) {
  const res = await fetch(urlApi() + "/v2/" + encodeURIComponent(orderId) + "/status", { headers: { accept: "application/json", authorization: authHeader() } });
  const teks = await res.text();
  let j = {};
  try { j = JSON.parse(teks); } catch (e) { /* kosong */ }
  if (!res.ok) throw new Error("Midtrans " + res.status);
  return j;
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

const signatureTerpasang = () => kunciTandaTangan().length > 0;
module.exports = { siap, produksi, buatTransaksi, signatureValid, statusDari, cekStatus, signatureTerpasang, METODE };
