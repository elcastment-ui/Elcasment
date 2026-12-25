// Kirim email lewat Gmail Elcastment (SMTP + App Password).
const config = require("./config");

let transporter = null;
function transport() {
  if (global.__ELC_MAILER) return global.__ELC_MAILER; // dipakai pengujian
  if (!transporter) {
    const nodemailer = require("nodemailer");
    transporter = nodemailer.createTransport({ service: "gmail", auth: { user: config.gmailUser(), pass: config.gmailPass() } });
  }
  return transporter;
}

const emailValid = (e) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(String(e || "").trim());

/**
 * Logo & QRIS ditempel langsung di email (lampiran inline, "cid:") alih-alih diambil dari situs.
 * Alasannya: gambar dari URL bisa gagal tampil ("?") bila SITE_URL salah tulis, domain sedang pindah,
 * atau aplikasi email memblokir gambar luar. Gambar lain (mis. link QRIS dari sheet) dibiarkan apa adanya.
 */
async function tempelGambar(html) {
  const lampiran = [];
  let i = 0;
  const QRCode = require("qrcode"), Q = require("./qris");
  const qr = async (payload) => QRCode.toBuffer(payload, { errorCorrectionLevel: "M", margin: 2, width: 480, type: "png" });
  const ganti = [];
  String(html || "").replace(/src=(["'])([^"']+)\1/gi, (m, q, url) => { ganti.push(url); return m; });
  const peta = {};
  for (const url of [...new Set(ganti)]) {
    try {
      let isi = null, nama = null;
      const u = url.replace(/&amp;/g, "&");
      let mq;
      if (/\/assets\/img\/logo-elcastment\.(png|webp)(\?|$)/i.test(u)) { isi = Buffer.from(require("./aset-email").LOGO_PNG_BASE64, "base64"); nama = "logo-elcastment.png"; }
      else if ((mq = /\/api\/qris\?(?:[^#]*&)?n=(\d+)/i.exec(u))) {
        const n = Number(mq[1]);
        if (n >= 1000 && n <= 100000000) { isi = await qr(Q.dinamis(Q.payloadDasar(), n)); nama = "qris-" + n + ".png"; }
      } else if (/\/assets\/img\/qris\.png(\?|$)/i.test(u)) { isi = await qr(Q.payloadDasar()); nama = "qris.png"; }
      if (isi) { const cid = "elc" + (++i) + "@elcastment"; lampiran.push({ filename: nama, content: isi, contentType: "image/png", cid }); peta[url] = "cid:" + cid; }
    } catch (e) { console.log("Gambar email dilewati: " + e.message); }
  }
  const hasil = String(html || "").replace(/src=(["'])([^"']+)\1/gi, (m, q, url) => peta[url] ? "src=" + q + peta[url] + q : m);
  return { html: hasil, lampiran };
}

async function kirimEmail(opsi) {
  const to = String(opsi.to || "").trim();
  if (!emailValid(to)) throw new Error("Alamat email tujuan tidak valid.");
  const g = await tempelGambar(opsi.html);
  await transport().sendMail({
    from: { name: opsi.nama || "Elcastment", address: config.gmailUser() },
    to, subject: opsi.subject, html: g.html, replyTo: config.gmailUser(),
    attachments: g.lampiran.length ? g.lampiran : undefined
  });
}

module.exports = { kirimEmail, emailValid, tempelGambar };
