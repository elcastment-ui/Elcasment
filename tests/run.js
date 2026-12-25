// Uji web Elcastment: semua endpoint API dijalankan terhadap emulator Google Sheets, Gmail palsu & Telegram palsu.
// Jalankan: node tests/run.js
const crypto = require("crypto");
const path = require("path");
const { buatEmulator } = require("./emulator");

// ---------- waktu terkendali
const RealDate = Date;
let NOW = RealDate.parse("2026-11-29T10:00:00+07:00");
class FakeDate extends RealDate { constructor(...a) { if (!a.length) super(NOW); else super(...a); } static now() { return NOW; } }
FakeDate.UTC = RealDate.UTC; FakeDate.parse = RealDate.parse;
global.Date = FakeDate;
const setNow = (s) => { NOW = RealDate.parse(s); };

// ---------- env uji (kunci RSA dibuat saat itu juga)
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
Object.assign(process.env, {
  SHEET_BILLING_ID: "bill", SHEET_ONBOARDING_ID: "onb", SITE_URL: "https://www.elcastment.site/",
  SESSION_SECRET: "rahasia-uji-yang-panjangnya-lebih-dari-32-karakter", GMAIL_USER: "elcastment@gmail.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
  ADMIN_EMAILS: "admin@elc.test, Admin2@Elc.test",
  GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "web@elcastment.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) })
});

const ROOT = path.join(__dirname, "..");
const S = require(ROOT + "/lib/sheets");
const D = require(ROOT + "/lib/dates");
const { render } = require(ROOT + "/lib/render");
const api = {
  qris: require(ROOT + "/api/qris"),
  paket: require(ROOT + "/api/paket"), daftar: require(ROOT + "/api/daftar"), konfirmasi: require(ROOT + "/api/konfirmasi"),
  auth: require(ROOT + "/api/auth"), akun: require(ROOT + "/api/akun"), admin: require(ROOT + "/api/admin"),
  bayar: require(ROOT + "/api/bayar"), midtrans: require(ROOT + "/api/midtrans")
};
const KUNCI_MT = "SB-Mid-server-UJICOBA-123456";
const notif = (o) => {
  const n = Object.assign({ status_code: "200", transaction_status: "settlement", payment_type: "qris", transaction_id: "trx-1", fraud_status: "accept" }, o);
  n.signature_key = require("crypto").createHash("sha512").update(n.order_id + n.status_code + n.gross_amount + (o.kunci || KUNCI_MT)).digest("hex");
  delete n.kunci;
  return n;
};

// ---------- data awal (struktur sama dengan spreadsheet asli)
const ser = (y, m, d) => D.dateKeSerial(D.tanggalWib(y, m - 1, d));
function dunia(opsi) {
  opsi = opsi || {};
  S._reset();
  const E = buatEmulator({
    bill: {
      Billing_Master: [
        ["User ID", "Nama", "Email", opsi.judulD || "Whatsapp", "Paket", "Harga", "Paid Until", "Status", "Freeze Until", "Invoice", "Tagihan Log", "Goodbye", "Suspend Log"],
        ["EL0024", "Rizki Collega", "rizki@mail.test", "", "YouTube", 45000, ser(2026, 11, 25), "Active", "", "INV-20261027-EL0024", "", "", ""],
        ["EL018", "Rio", "rio@mail.test", "", "Apple Music", 25000, ser(2026, 12, 25), "Active", "", "", "", "", ""],
        ["EL019", "Dzikri", "dzikri@mail.test", "", "Apple Music", 25000, ser(2026, 10, 25), "Suspend", "", "", "", "", "2026-10-25 | TERKIRIM | 1x | 2026-11-05 07:00:01 | "],
        ["EL020", "Dimas", "dimas@mail.test", "", "Spotify", 25000, ser(2026, 9, 25), "Inactive", "", "", "", ser(2026, 10, 1), ""],
        ["EL0021", "Rizki Kedua", "rizki@mail.test", "", "Spotify", 25000, "25/12/2026", "Active", "", "", "", "", ""]
      ],
      Billing_Confirmation: [["Waktu", "User ID", "Nama", "Paket", "Harga", "Keterangan", "Status"],
                             [ser(2026, 11, 26), "EL0024", "Rizki Collega", "YouTube", 45000, "Konfirmasi Klik WebApp", "Pending"]],
      Payment_History: [["Waktu", "Inv", "User ID", "Nama", "Paket", "Durasi", "Total"],
                        [ser(2026, 10, 27), "INV-20261027-EL0024", "EL0024", "Rizki Collega", "YouTube", 1, 45000],
                        [ser(2026, 10, 28), "INV-20261028-EL018", "EL018", "Rio", "Apple Music", 1, 25000]],
      Settings: [["TelegramBotToken", "999:TEST"], ["TelegramChatID", 394538854], ["LogoURL", "https://logo.test/l.png"], ["QrisURL", "https://qr.test/billing.png"], ["QrisDinamis", opsi.qrisDinamis || "Tidak"], ["KodeUnik", opsi.kodeUnik || "Tidak"]]
    },
    onb: {
      Onboarding_Master: [["User ID", "Nama", "Email", "Whatsapp", "Paket", "Status", "Link/Akun", "Tanggal Daftar", "Info Tambahan (opsional)", "Email Aktif Terkirim"],
                          ["ELREG-20261110181640", "Endy", "endy@mail.test", "081380473373", "Spotify", "Payment Confirmed", "", ser(2026, 11, 10), "", ""],
                          ["ELREG-20261128090000", "Sari", "sari@mail.test", "081200000000", "Netflix", "Pending", "", ser(2026, 11, 28), "", ""],
                          ["EL0099", "Lama", "lama@mail.test", "0812", "YouTube", "Approved", "https://x", ser(2026, 8, 1), "", "Terkirim"]],
      Paket_Pricing: [["Paket", "Harga", "QR"], ["Netflix", 52000, "https://qr.test/netflix"], ["Spotify", 25000, "https://qr.test/spotify"], ["YouTube", 45000, ""], ["Apple Music", 25000, "https://qr.test/am"]],
      Template_Layanan: [["Paket", "Subjek Email", "Kalimat Pembuka", "Label Detail", "Tampilkan Tombol (Ya/Tidak)", "Teks Tombol", "Label Info Tambahan", "Isi Info Tambahan", "Langkah (satu per baris)", "Catatan Penting"],
                         ["Spotify", "Undangan Spotify Premium Family - Elcastment", "Pembayaran Kakak sudah Elmin verifikasi.", "Link Undangan", "Ya", "GABUNG SPOTIFY FAMILY", "Alamat Family (isi persis seperti ini)", opsi.alamat === undefined ? "[ISI ALAMAT FAMILY SPOTIFY]" : opsi.alamat, "Klik tombol\nIsi alamat", "Link hanya berlaku sementara."],
                         ["Netflix", "Akses Netflix Kakak Sudah Aktif - Elcastment", "Berikut detail akses Netflix.", "Akun Login", "Tidak", "", "", "", "Buka Netflix", "Jangan ubah password."]],
      Settings: [["TelegramBotToken", "999:TEST"], ["TelegramChatID", 394538854], ["LogoURL", "https://logo.test/l.png"], ["QrisURL", "https://qr.test/default.png"], ["QrisDinamis", opsi.qrisDinamis || "Tidak"], ["KodeUnik", opsi.kodeUnik || "Tidak"], ["LayananICloud", opsi.icloud || "Uji"]]
    }
  });
  global.fetch = E.fetch;
  E.email = [];
  E.gagalEmail = false;
  // Gambar email kini ditempel inline (cid:). Untuk uji lama, "html" dipetakan balik ke URL asal dari nama lampiran;
  // email yang benar-benar dikirim tersimpan di "htmlKirim".
  global.__ELC_MAILER = { sendMail: async (m) => {
    if (E.gagalEmail) throw new Error("SMTP simulasi gagal");
    const situs = require(ROOT + "/lib/config").siteUrl() || "https://www.elcastment.site";
    const asal = (a) => a.filename === "logo-elcastment.png" ? situs + "/assets/img/logo-elcastment.png"
      : /^qris-(\d+)\.png$/.test(a.filename) ? situs + "/api/qris?n=" + /^qris-(\d+)/.exec(a.filename)[1] : situs + "/assets/img/qris.png";
    let html = m.html || "";
    (m.attachments || []).forEach((a) => { html = html.split("cid:" + a.cid).join(asal(a)); });
    E.email.push(Object.assign({}, m, { html, htmlKirim: m.html }));
  } };
  E.cookie = "";
  E.panggil = async (nama, opsi) => {
    opsi = opsi || {};
    const headers = { cookie: opsi.cookie !== undefined ? opsi.cookie : E.cookie };
    if (opsi.body) headers["x-elcastment"] = opsi.tanpaHeader ? undefined : "1";
    const req = { method: opsi.body ? "POST" : (opsi.method || "GET"), headers, body: opsi.body, query: opsi.query || {}, url: "/api/" + nama };
    const out = { statusCode: 200, headers: {}, body: "" };
    const res = { setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; }, end: (b) => { out.body = b; res.writableEnded = true; }, writableEnded: false,
                  set statusCode(v) { out.statusCode = v; }, get statusCode() { return out.statusCode; } };
    await api[nama](req, res);
    try { out.json = Buffer.isBuffer(out.body) ? {} : JSON.parse(out.body || "{}"); } catch (e) { out.json = {}; }
    if (out.headers["set-cookie"]) E.cookie = out.headers["set-cookie"].split(";")[0];
    return out;
  };
  E.masuk = async (email) => {
    const r1 = await E.panggil("auth", { body: { aksi: "kode", email } });
    if (r1.statusCode !== 200) throw new Error("minta kode gagal: " + r1.body);
    const kode = /\b(\d{6})\b/.exec(E.email[E.email.length - 1].subject)[1];
    const r2 = await E.panggil("auth", { body: { aksi: "masuk", email, kode } });
    if (r2.statusCode !== 200) throw new Error("masuk gagal: " + r2.body);
    return r2.json;
  };
  return E;
}

const hasil = [];
async function test(nama, fn) {
  setNow("2026-11-29T10:00:00+07:00");
  try { await fn(); hasil.push([true, nama]); } catch (e) { hasil.push([false, nama, e.stack]); }
}
function eq(a, b, m) { if (a !== b) throw new Error((m || "nilai") + ": diharapkan " + JSON.stringify(b) + ", didapat " + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || "kondisi gagal"); }
const teks = (h) => String(h).replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
// Parser penanda kolom M versi code.gs V3 (disalin dari parseMarker_)
function parseMarkerV3(v) { const parts = String(v).trim().split("|").map((x) => x.trim()); return parts.length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(parts[0]) ? { periode: parts[0], state: parts[1], attempts: parseInt(parts[2], 10) || 0 } : null; }

(async () => {
  // ================================================================ Publik
  await test("01 /api/paket membaca Paket_Pricing", async () => {
    const E = dunia();
    const r = await E.panggil("paket");
    eq(r.statusCode, 200); eq(r.json.paket.length, 4); eq(r.json.paket[1].paket, "Spotify"); eq(r.json.paket[1].hargaTeks, "Rp 25.000");
  });

  await test("02 Daftar: baris Pending, WA teks berawalan 0, tanggal berformat, email tagihan berisi link Vercel & QRIS paket, Telegram", async () => {
    const E = dunia();
    const r = await E.panggil("daftar", { body: { nama: "  Budi   Santoso ", email: "Budi@Mail.Test", wa: "+62 812-3456-7890", paket: "spotify" } });
    eq(r.statusCode, 200, r.body);
    const id = r.json.regId;
    eq(id, "ELREG-20261129100000");
    const n = E.sheet("onb", "Onboarding_Master").rows.length;
    eq(E.sel("onb", "Onboarding_Master", n, 1), id); eq(E.sel("onb", "Onboarding_Master", n, 2), "Budi Santoso");
    eq(E.sel("onb", "Onboarding_Master", n, 3), "budi@mail.test"); eq(E.sel("onb", "Onboarding_Master", n, 4), "081234567890");
    eq(E.sel("onb", "Onboarding_Master", n, 5), "Spotify"); eq(E.sel("onb", "Onboarding_Master", n, 6), "Pending");
    eq(E.fmt("onb", "Onboarding_Master", n, 8), "dd/MM/yyyy HH:mm:ss");
    eq(D.tampilJam(D.parseTanggal(E.sel("onb", "Onboarding_Master", n, 8))), "29/11/2026 10:00", "tanggal daftar WIB");
    eq(E.email.length, 1); eq(E.email[0].to, "budi@mail.test");
    ok(!/KONFIRMASI SUDAH BAYAR/.test(E.email[0].html) && /Elmin memverifikasi pembayaran Kakak/.test(E.email[0].html), "tanpa tombol konfirmasi");
    ok(E.email[0].html.indexOf('src="https://qr.test/spotify"') >= 0, "QRIS paket");
    ok(teks(E.email[0].html).indexOf("Rp 25.000") >= 0 || teks(E.email[0].html).indexOf("Rp 25,000") >= 0, "harga");
    ok(E.telegram.some((t) => /Pendaftar baru/.test(t.text) && t.text.indexOf(id) >= 0));
  });

  await test("03 Daftar ditolak: email salah, WA salah, paket tak dikenal, tanpa header keamanan", async () => {
    const E = dunia();
    const awal = E.sheet("onb", "Onboarding_Master").rows.length;
    for (const b of [{ nama: "A B", email: "x", wa: "081234567890", paket: "Spotify" }, { nama: "A B", email: "a@b.co", wa: "12", paket: "Spotify" },
                     { nama: "A B", email: "a@b.co", wa: "081234567890", paket: "Disney" }]) {
      const r = await E.panggil("daftar", { body: b });
      eq(r.statusCode, 400, JSON.stringify(b) + " " + r.body);
    }
    const r = await E.panggil("daftar", { body: { nama: "A B", email: "a@b.co", wa: "081234567890", paket: "Spotify" }, tanpaHeader: true });
    eq(r.statusCode, 403);
    eq(E.sheet("onb", "Onboarding_Master").rows.length, awal); eq(E.email.length, 0);
  });

  await test("04 Dua pendaftaran di detik yang sama -> ID unik", async () => {
    const E = dunia();
    const a = await E.panggil("daftar", { body: { nama: "Satu", email: "s1@mail.test", wa: "081111111111", paket: "Netflix" } });
    const b = await E.panggil("daftar", { body: { nama: "Dua", email: "s2@mail.test", wa: "081111111112", paket: "Netflix" } });
    ok(a.json.regId !== b.json.regId, a.json.regId + " vs " + b.json.regId); eq(b.json.regId, a.json.regId + "-2");
  });

  await test("05 Email pendaftaran gagal -> data tetap tersimpan, admin diberi tahu, respons emailTerkirim=false", async () => {
    const E = dunia(); E.gagalEmail = true;
    const r = await E.panggil("daftar", { body: { nama: "Gagal", email: "g@mail.test", wa: "081111111111", paket: "YouTube" } });
    eq(r.statusCode, 200); eq(r.json.emailTerkirim, false);
    ok(E.telegram.some((t) => /GAGAL/.test(t.text)));
    eq(r.json.qris, "https://qr.test/default.png", "QRIS kosong di Paket_Pricing -> pakai Settings");
  });

  await test("06 Konfirmasi pendaftar: info, kirim -> Payment Confirmed + Telegram; ulang -> tidak dobel; ID salah -> 404", async () => {
    const E = dunia();
    const id = "elreg-20261128090000";
    let r = await E.panggil("konfirmasi", { query: { id } });
    eq(r.statusCode, 200, r.body); eq(r.json.tipe, "pendaftar"); eq(r.json.harga, 52000); eq(r.json.nama, "Sari"); eq(r.json.qris, "https://qr.test/netflix");
    r = await E.panggil("konfirmasi", { body: { id } });
    eq(r.statusCode, 200); eq(E.sel("onb", "Onboarding_Master", 3, 6), "Payment Confirmed"); eq(E.telegram.length, 1);
    r = await E.panggil("konfirmasi", { body: { id } });
    ok(/sudah Elmin terima/.test(r.json.pesan)); eq(E.telegram.length, 1);
    r = await E.panggil("konfirmasi", { query: { id: "ELREG-TIDAKADA" } });
    eq(r.statusCode, 404);
    r = await E.panggil("konfirmasi", { query: { id: "<script>" } });
    eq(r.statusCode, 400);
  });

  await test("07 Konfirmasi pelanggan 3 bulan -> baris Billing_Confirmation (kolom G Pending, H durasi) + tombol Telegram format GAS", async () => {
    const E = dunia();
    let r = await E.panggil("konfirmasi", { query: { id: "el018" } });
    eq(r.json.tipe, "pelanggan"); eq(r.json.nama, "Rio"); eq(r.json.paidUntil, "25/12/2026"); eq(r.json.jatuhTempo, false); eq(r.json.qris, "https://qr.test/billing.png");
    r = await E.panggil("konfirmasi", { body: { id: "EL018", durasi: 3 } });
    eq(r.statusCode, 200, r.body); ok(/3 bulan \(Rp 75\.000\)/.test(r.json.pesan), r.json.pesan);
    const row = E.sheet("bill", "Billing_Confirmation").rows.length;
    eq(E.sel("bill", "Billing_Confirmation", row, 2), "EL018"); eq(E.sel("bill", "Billing_Confirmation", row, 5), 25000);
    eq(E.sel("bill", "Billing_Confirmation", row, 7), "Pending"); eq(E.sel("bill", "Billing_Confirmation", row, 8), 3);
    const kb = E.telegram[0].reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
    ok(kb.indexOf("approve_" + row + "_3_EL018") >= 0 && kb.indexOf("reject_" + row + "_EL018") >= 0, kb.join(","));
    r = await E.panggil("konfirmasi", { body: { id: "EL018", durasi: 1 } });
    ok(/sudah tercatat/.test(r.json.pesan)); eq(E.sheet("bill", "Billing_Confirmation").rows.length, row, "tidak ada baris dobel");
    r = await E.panggil("konfirmasi", { body: { id: "EL020", durasi: 1 } });
    eq(r.statusCode, 400, "Inactive ditolak");
    r = await E.panggil("konfirmasi", { query: { id: "EL0024" } });
    eq(r.json.jatuhTempo, true); eq(r.json.pending, true);
  });

  // ================================================================ Login
  await test("08 Login OTP: email tak terdaftar 404, kode terkirim, minta ulang < 1 menit 429, kode salah, kode benar -> cookie", async () => {
    const E = dunia();
    let r = await E.panggil("auth", { body: { aksi: "kode", email: "asing@mail.test" } });
    eq(r.statusCode, 404);
    r = await E.panggil("auth", { body: { aksi: "kode", email: "Rio@Mail.test" } });
    eq(r.statusCode, 200, r.body); eq(E.email.length, 1);
    const kode = /\b(\d{6})\b/.exec(E.email[0].subject)[1];
    ok(E.email[0].html.indexOf(kode) >= 0);
    eq(E.sel("bill", "Web_Login", 1, 1), "Email", "sheet Web_Login dibuat otomatis");
    ok(String(E.sel("bill", "Web_Login", 2, 2)).indexOf(kode) < 0, "kode disimpan sebagai hash");
    r = await E.panggil("auth", { body: { aksi: "kode", email: "rio@mail.test" } });
    eq(r.statusCode, 429);
    const salah = kode === "000000" ? "111111" : "000000";
    r = await E.panggil("auth", { body: { aksi: "masuk", email: "rio@mail.test", kode: salah } });
    eq(r.statusCode, 400); ok(/Sisa percobaan: 4/.test(r.json.error), r.json.error);
    r = await E.panggil("auth", { body: { aksi: "masuk", email: "rio@mail.test", kode } });
    eq(r.statusCode, 200); eq(r.json.admin, false);
    ok(/HttpOnly/.test(r.headers["set-cookie"]) && /Secure/.test(r.headers["set-cookie"]) && /SameSite=Lax/.test(r.headers["set-cookie"]));
    r = await E.panggil("auth", { body: { aksi: "masuk", email: "rio@mail.test", kode } });
    eq(r.statusCode, 400, "kode tidak bisa dipakai dua kali");
    r = await E.panggil("auth");
    eq(r.json.masuk, true); eq(r.json.email, "rio@mail.test");
  });

  await test("09 Login OTP: 5x salah terkunci, kode kedaluwarsa 10 menit", async () => {
    const E = dunia();
    await E.panggil("auth", { body: { aksi: "kode", email: "rio@mail.test" } });
    const kode = /\b(\d{6})\b/.exec(E.email[0].subject)[1];
    const salah = kode === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await E.panggil("auth", { body: { aksi: "masuk", email: "rio@mail.test", kode: salah } });
    let r = await E.panggil("auth", { body: { aksi: "masuk", email: "rio@mail.test", kode } });
    eq(r.statusCode, 429, "terkunci walau kode benar");
    setNow("2026-11-29T10:02:00+07:00");
    await E.panggil("auth", { body: { aksi: "kode", email: "rio@mail.test" } });
    const kode2 = /\b(\d{6})\b/.exec(E.email[1].subject)[1];
    setNow("2026-11-29T10:13:00+07:00");
    r = await E.panggil("auth", { body: { aksi: "masuk", email: "rio@mail.test", kode: kode2 } });
    eq(r.statusCode, 400); ok(/kedaluwarsa/.test(r.json.error));
  });

  await test("10 Sesi: cookie dipalsukan / kedaluwarsa ditolak; admin dicabut dari ADMIN_EMAILS langsung kehilangan akses", async () => {
    const E = dunia();
    await E.masuk("admin2@elc.test");
    let r = await E.panggil("admin");
    eq(r.statusCode, 200, r.body);
    const [nama, nilai] = E.cookie.split("=");
    const [data] = nilai.split(".");
    const palsu = Buffer.from(JSON.stringify({ e: "admin@elc.test", x: Date.now() + 1e9 })).toString("base64url");
    r = await E.panggil("akun", { cookie: nama + "=" + palsu + "." + nilai.split(".")[1] });
    eq(r.statusCode, 401, "tanda tangan tidak cocok");
    const simpan = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = "admin@elc.test";
    r = await E.panggil("admin");
    eq(r.statusCode, 403);
    process.env.ADMIN_EMAILS = simpan;
    setNow("2026-11-30T10:00:01+07:00"); // > 12 jam
    r = await E.panggil("admin");
    eq(r.statusCode, 401, "sesi admin 12 jam");
    ok(data.length > 10);
  });

  // ================================================================ Area pelanggan
  await test("11 /api/akun: hanya data milik email sendiri (2 layanan), riwayat & konfirmasi, tanpa data pelanggan lain", async () => {
    const E = dunia();
    await E.masuk("rizki@mail.test");
    const r = await E.panggil("akun");
    eq(r.statusCode, 200, r.body);
    eq(r.json.layanan.map((l) => l.id).join(","), "EL0024,EL0021");
    const yt = r.json.layanan[0];
    eq(yt.paidUntil, "25/11/2026"); eq(yt.jatuhTempo, true); eq(yt.batasSuspend, "05/12/2026"); eq(yt.pending, true);
    eq(r.json.layanan[1].paidUntil, "25/12/2026", "Paid Until berupa teks tetap terbaca");
    eq(r.json.riwayat.length, 1); eq(r.json.riwayat[0].invoice, "INV-20261027-EL0024");
    ok(JSON.stringify(r.json).indexOf("EL018") < 0 && JSON.stringify(r.json).indexOf("rio@") < 0, "tidak bocor data orang lain");
    eq(r.json.konfirmasi.length, 1);
    const r2 = await E.panggil("akun", { cookie: "" });
    eq(r2.statusCode, 401);
  });

  await test("12 Pendaftar (belum pelanggan) bisa login & melihat status pendaftaran", async () => {
    const E = dunia();
    await E.masuk("sari@mail.test");
    const r = await E.panggil("akun");
    eq(r.json.layanan.length, 0); eq(r.json.pendaftaran.length, 1); eq(r.json.pendaftaran[0].status, "Pending"); eq(r.json.nama, "Sari");
  });

  // ================================================================ Admin
  await test("13 Non-admin tidak bisa membuka /api/admin (GET maupun POST)", async () => {
    const E = dunia();
    await E.masuk("rio@mail.test");
    eq((await E.panggil("admin")).statusCode, 403);
    eq((await E.panggil("admin", { body: { aksi: "status", baris: 3, id: "EL018", status: "Inactive" } })).statusCode, 403);
    eq(E.sel("bill", "Billing_Master", 3, 8), "Active");
  });

  await test("14 Data admin: ringkasan, antrean verifikasi + pratinjau Paid Until, pendaftar (yang sudah bayar di atas), saran User ID", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    const r = await E.panggil("admin");
    const j = r.json;
    eq(j.ringkasan.aktif, 3); eq(j.ringkasan.suspend, 1); eq(j.ringkasan.verifikasi, 1); eq(j.ringkasan.pendaftar, 1); eq(j.ringkasan.jatuhTempo, 1);
    eq(j.verifikasi[0].id, "EL0024"); eq(j.verifikasi[0].pratinjau[1], "25/12/2026"); eq(j.verifikasi[0].pratinjau[3], "25/02/2027");
    eq(j.pendaftar.map((p) => p.id).join(","), "ELREG-20261110181640,ELREG-20261128090000", "Approved disembunyikan, Payment Confirmed duluan");
    eq(j.pendaftar[0].template.placeholder, true); eq(j.pendaftar[1].template.tombol, false);
    eq(j.saranUserId, "EL0025"); eq(j.saranPaidUntil, "2026-12-25");
  });

  await test("15 Setujui 3 bulan: Verified, Paid Until (logika V3), invoice, riwayat, e-receipt Rp 135.000; setujui ulang -> 409", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "setujui", baris: 2, id: "EL0024", durasi: 3 } });
    eq(r.statusCode, 200, r.body);
    eq(E.sel("bill", "Billing_Confirmation", 2, 7), "Verified");
    eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 2, 7))), "25/02/2027"); eq(E.fmt("bill", "Billing_Master", 2, 7), "dd/MM/yyyy");
    eq(E.sel("bill", "Billing_Master", 2, 10), "INV-20261129-EL0024");
    const h = E.sheet("bill", "Payment_History").rows; eq(h.length, 4); eq(h[3][5], 3); eq(h[3][6], 135000);
    const m = E.email.find((x) => /E-Receipt/.test(x.subject));
    ok(m && m.to === "rizki@mail.test"); ok(teks(m.html).indexOf("Rp 135.000") >= 0 && teks(m.html).indexOf("25/02/2027") >= 0, teks(m.html).slice(0, 400));
    ok(E.telegram.some((t) => /VERIFIED \(web/.test(t.text)));
    r = await E.panggil("admin", { body: { aksi: "setujui", baris: 2, id: "EL0024", durasi: 3 } });
    eq(r.statusCode, 409); eq(E.sheet("bill", "Payment_History").rows.length, 4);
  });

  await test("16 Sudah disetujui lewat Telegram (status Verified) -> web menolak; baris bergeser/ID beda -> 409", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    E.sheet("bill", "Billing_Confirmation").rows[1][6] = "Verified";
    let r = await E.panggil("admin", { body: { aksi: "setujui", baris: 2, id: "EL0024", durasi: 1 } });
    eq(r.statusCode, 409); ok(/Telegram/.test(r.json.error));
    r = await E.panggil("admin", { body: { aksi: "tolak", baris: 2, id: "EL018" } });
    eq(r.statusCode, 409);
  });

  await test("17 Setujui pelanggan Suspend + aktifkan kembali -> Active; Tolak -> Rejected + email penolakan", async () => {
    const E = dunia();
    E.sheet("bill", "Billing_Confirmation").rows.push([ser(2026, 11, 28), "EL019", "Dzikri", "Apple Music", 25000, "x", "Pending"]);
    E.sheet("bill", "Billing_Confirmation").rows.push([ser(2026, 11, 28), "EL018", "Rio", "Apple Music", 25000, "x", "Pending"]);
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "setujui", baris: 3, id: "EL019", durasi: 1, aktifkan: true } });
    eq(r.statusCode, 200, r.body); eq(E.sel("bill", "Billing_Master", 4, 8), "Active");
    eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 4, 7))), "25/12/2026", "tunggakan tidak ditagih mundur (perilaku V3)");
    r = await E.panggil("admin", { body: { aksi: "tolak", baris: 4, id: "EL018" } });
    eq(r.statusCode, 200); eq(E.sel("bill", "Billing_Confirmation", 4, 7), "Rejected");
    ok(E.email.some((x) => /Ditolak - EL018/.test(x.subject) && x.to === "rio@mail.test"));
  });

  await test("18 Aktifkan pendaftar Spotify: diblokir selama alamat [ISI...]; dengan alamat -> email, Billing_Master, riwayat, onboarding Approved", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    const dasar = { aksi: "aktifkan", baris: 2, regId: "ELREG-20261110181640", userId: "el0025", paidUntil: "2026-12-25", detail: "https://www.spotify.com/id-id/family/join/invite/ABC/" };
    let r = await E.panggil("admin", { body: dasar });
    eq(r.statusCode, 400); ok(/\[ISI/.test(r.json.error)); eq(E.email.length, 1, "hanya email OTP");
    r = await E.panggil("admin", { body: Object.assign({}, dasar, { detail: "bukan-link" , info: "Jl. Mawar 1\nJakarta" }) });
    eq(r.statusCode, 400); ok(/harus berupa link/.test(r.json.error));
    r = await E.panggil("admin", { body: Object.assign({}, dasar, { info: "Jl. Mawar 1\nJakarta" }) });
    eq(r.statusCode, 200, r.body);
    const m = E.email[E.email.length - 1];
    eq(m.to, "endy@mail.test"); eq(m.subject, "Undangan Spotify Premium Family - Elcastment");
    ok(m.html.indexOf('href="https://www.spotify.com/id-id/family/join/invite/ABC/"') >= 0 && teks(m.html).indexOf("Jl. Mawar 1") >= 0 && teks(m.html).indexOf("EL0025") >= 0);
    const bm = E.sheet("bill", "Billing_Master").rows; const b = bm[bm.length - 1];
    eq(b[0], "EL0025"); eq(b[1], "Endy"); eq(b[2], "endy@mail.test"); eq(b[3], "081380473373", "kolom D berjudul Whatsapp -> diisi");
    eq(b[4], "Spotify"); eq(b[5], 25000); eq(D.tampil(D.parseTanggal(b[6])), "25/12/2026"); eq(b[7], "Active"); eq(b[9], "INV-20261129-EL0025");
    eq(E.fmt("bill", "Billing_Master", bm.length, 7), "dd/MM/yyyy");
    const om = E.sheet("onb", "Onboarding_Master").rows[1];
    eq(om[0], "EL0025"); eq(om[5], "Approved"); eq(om[6], dasar.detail); ok(/Terkirim 29\/11\/2026 10:00 \(Spotify\) via web/.test(om[9]));
    r = await E.panggil("admin", { body: Object.assign({}, dasar, { info: "x" }) });
    eq(r.statusCode, 409, "baris sudah berubah / sudah aktif");
  });

  await test("19 Aktifkan: User ID dipakai -> 409; email gagal -> 502 tanpa perubahan data; kolom D bukan WA -> tidak diisi", async () => {
    const E = dunia({ alamat: "Jl. Default 9", judulD: "Catatan" });
    await E.masuk("admin@elc.test");
    const dasar = { aksi: "aktifkan", baris: 3, regId: "ELREG-20261128090000", userId: "EL018", detail: "Email: akun@netflix.test\nPassword: rahasia" };
    let r = await E.panggil("admin", { body: dasar });
    eq(r.statusCode, 409);
    const n = E.sheet("bill", "Billing_Master").rows.length;
    E.gagalEmail = true;
    r = await E.panggil("admin", { body: Object.assign({}, dasar, { userId: "EL0030" }) });
    eq(r.statusCode, 502); ok(/Belum ada data yang diubah/.test(r.json.error));
    eq(E.sheet("bill", "Billing_Master").rows.length, n); eq(E.sel("onb", "Onboarding_Master", 3, 6), "Pending");
    E.gagalEmail = false;
    r = await E.panggil("admin", { body: Object.assign({}, dasar, { userId: "EL0030" }) });
    eq(r.statusCode, 200, r.body);
    const b = E.sheet("bill", "Billing_Master").rows[n];
    eq(b[3], "", "kolom D berjudul Catatan tidak diisi WA");
    const html = E.email[E.email.length - 1].html;
    ok(html.indexOf("akun@netflix.test<br>Password: rahasia") >= 0 && html.indexOf("GABUNG") < 0, "Netflix: teks multi-baris, tanpa tombol");
  });

  await test("20 Ubah status Suspend -> email + penanda M format V3; email gagal -> GAGAL (akan diulang job GAS)", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "status", baris: 3, id: "EL018", status: "Suspend" } });
    eq(r.statusCode, 200, r.body); eq(E.sel("bill", "Billing_Master", 3, 8), "Suspend");
    const mk = parseMarkerV3(E.sel("bill", "Billing_Master", 3, 13));
    ok(mk && mk.periode === "2026-12-25" && mk.state === "TERKIRIM" && mk.attempts === 1, E.sel("bill", "Billing_Master", 3, 13));
    ok(E.email.some((x) => /Ditangguhkan/.test(x.subject) && x.to === "rio@mail.test"));
    E.gagalEmail = true;
    r = await E.panggil("admin", { body: { aksi: "status", baris: 2, id: "EL0024", status: "Suspend" } });
    eq(r.statusCode, 200); const mk2 = parseMarkerV3(E.sel("bill", "Billing_Master", 2, 13));
    ok(mk2.state === "GAGAL" && mk2.periode === "2026-11-25", E.sel("bill", "Billing_Master", 2, 13));
  });

  await test("21 Ubah status Inactive -> email Goodbye + kolom L; pelanggan yang sudah pernah Goodbye tidak dikirim lagi", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "status", baris: 3, id: "EL018", status: "Inactive" } });
    eq(r.statusCode, 200); ok(E.email.some((x) => /LANGGANAN BERAKHIR/.test(x.subject)));
    eq(E.fmt("bill", "Billing_Master", 3, 12), "dd/MM/yyyy HH:mm:ss");
    E.sheet("bill", "Billing_Master").rows[4][7] = "Active";
    const sebelum = E.email.length;
    r = await E.panggil("admin", { body: { aksi: "status", baris: 5, id: "EL020", status: "Inactive" } });
    eq(E.email.length, sebelum); ok(/sudah pernah/.test(r.json.pesan));
  });

  await test("22 Ubah Paid Until; baris bergeser -> dicari ulang dengan ID", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    E.sheet("bill", "Billing_Master").rows.splice(1, 0, ["EL0100", "Sisip", "s@mail.test", "", "Netflix", 52000, "", "Active"]);
    const r = await E.panggil("admin", { body: { aksi: "paiduntil", baris: 3, id: "EL018", tanggal: "2027-01-25" } });
    eq(r.statusCode, 200, r.body);
    eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 4, 7))), "25/01/2027", "baris EL018 yang benar (sekarang baris 4)");
    eq(E.sel("bill", "Billing_Master", 2, 7), "", "baris sisipan tidak tersentuh");
    eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 3, 7))), "25/11/2026", "EL0024 di baris 3 tidak tersentuh");
  });

  // ================================================================ Lain-lain
  await test("23 Perhitungan Paid Until identik dengan code.gs V3", async () => {
    const f = (now, d, lama) => D.tampil(D.hitungPembayaranSelanjutnya(d, lama, new RealDate(RealDate.parse(now))));
    eq(f("2026-10-02T10:00:00+07:00", 1), "25/10/2026");
    eq(f("2026-09-30T10:00:00+07:00", 5, ser(2026, 9, 25)), "25/02/2027");
    eq(f("2026-11-20T10:00:00+07:00", 1, ser(2026, 11, 25)), "25/12/2026");
    eq(f("2026-12-26T10:00:00+07:00", 1, ser(2026, 12, 25)), "25/01/2027");
    eq(f("2027-01-03T10:00:00+07:00", 1, ser(2026, 12, 25)), "25/01/2027");
    eq(f("2026-10-02T10:00:00+07:00", 1, ser(2026, 7, 25)), "25/10/2026");
    eq(f("2026-10-02T10:00:00+07:00", 1, "25/11/2026"), "25/12/2026");
    eq(f("2026-10-26T10:00:00+07:00", 12, ser(2026, 10, 25)), "25/10/2027");
    eq(D.tampil(D.serialKeDate(ser(2026, 11, 25))), "25/11/2026");
  });

  await test("24 Semua template email terrender; input berbahaya di-escape", async () => {
    const jahat = '<img src=x onerror=alert(1)>';
    const h = render("Email_Akun_Aktif", { nama: jahat, paket: "Netflix", userId: "EL1", logoUrl: "", pembuka: "p", labelDetail: "Akun", detail: jahat,
                                           detailBaris: [jahat], tombol: false, teksTombol: "", infoLabel: "", infoBaris: [], langkah: ["a"], catatan: "" });
    ok(h.indexOf("<img src=x") < 0 && h.indexOf("&lt;img src=x") >= 0);
    render("Email_Welcome_Billing", { nama: "a", paket: "b", harga: 1000, regId: "r", qris: "q", logoUrl: "l", linkKonfirmasi: "k" });
    render("Email_Invoice_Lunas", { nama: "a", userId: "u", paket: "p", durasi: 1, logoUrl: "", total: "Rp 1", invoiceNo: "i", pembayaranSelanjutnya: "x", masaAktif: "x" });
    render("Email_Reject_Notification", { nama: "a", userId: "u" });
    render("Email_Suspention", { nama: "a", logoUrl: "" });
    render("Email_Goodbye", { nama: "a", logoUrl: "" });
  });

  await test("25 Spreadsheet belum dibagikan ke service account -> pesan jelas (bukan error mentah)", async () => {
    const E = dunia();
    E.gagal = /GET .*spreadsheets\/onb/;
    const r = await E.panggil("paket");
    eq(r.statusCode, 500); ok(/dibagikan \(Editor\) ke email service account/.test(r.json.error), r.json.error);
  });

  await test("27 Gambar & footer email: logo dari web sendiri, link Drive /u/0/ diubah ke publik, FAQ/Ketentuan ke web baru", async () => {
    const E = dunia();
    E.sheet("onb", "Paket_Pricing").rows[2][2] = "https://lh3.googleusercontent.com/u/0/d/1vW7YDEcvEDpyZG-Wc8rA13fs-fqVIAZo";
    E.sheet("onb", "Settings").rows.find((x) => x[0] === "QrisURL")[1] = "https://lh3.googleusercontent.com/u/0/d/1HOuvtHmMlayeceLhgTVKXlypIPdMqjtS"; // kondisi sheet asli
    const r = await E.panggil("daftar", { body: { nama: "Uji Gambar", email: "img@mail.test", wa: "081234567890", paket: "Spotify" } });
    eq(r.json.qris, "https://www.elcastment.site/assets/img/qris.png", "link Drive dilewati -> QRIS di web");
    const h = E.email[0].html;
    ok(h.indexOf('src="https://www.elcastment.site/assets/img/logo-elcastment.png"') >= 0, "logo dari web");
    ok(h.indexOf("https://www.elcastment.site/?tab=faq") >= 0 && h.indexOf("https://www.elcastment.site/?tab=ketentuan") >= 0, "footer ke web baru");
    ok(h.indexOf("sites.google.com") < 0 && h.indexOf("/u/0/") < 0, "tidak ada link lama");
    const fs = require("fs");
    fs.readdirSync(ROOT + "/emails").forEach((f) => { const s = fs.readFileSync(ROOT + "/emails/" + f, "utf8"); ok(!/sites\.google|googleusercontent\.com\/u\//.test(s), f); });
    ok(fs.existsSync(ROOT + "/public/assets/img/logo-elcastment.png"), "file logo PNG ada");
    const G = require(ROOT + "/lib/data")._internal.gambarPublik;
    eq(G("https://drive.google.com/file/d/ABC_123-x/view?usp=sharing"), "https://lh3.googleusercontent.com/d/ABC_123-x");
    eq(G("https://drive.google.com/open?id=XYZ"), "https://lh3.googleusercontent.com/d/XYZ");
    eq(G("https://www.elcastment.site/assets/img/qris.png"), "https://www.elcastment.site/assets/img/qris.png");
    E.sheet("bill", "Settings").rows = E.sheet("bill", "Settings").rows.filter((x) => x[0] !== "QrisURL");
    const k = await E.panggil("konfirmasi", { query: { id: "EL018" } });
    eq(k.json.qris, "https://www.elcastment.site/assets/img/qris.png", "QRIS kosong -> file di web");
  });

  await test("28 Dashboard: pendapatan per bulan dari Payment_History, pelanggan per paket, daftar perlu perhatian", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    const j = (await E.panggil("admin")).json;
    eq(j.dashboard.bulan.map((b) => b.label).join(","), "Jun 26,Jul 26,Agu 26,Sep 26,Okt 26,Nov 26");
    eq(j.dashboard.bulan[4].total, 70000); eq(j.dashboard.bulan[4].transaksi, 2); eq(j.ringkasan.pendapatanBulanIni, 0);
    eq(j.dashboard.perPaket.map((p) => p.paket + ":" + p.jumlah).join(","), "Spotify:1,YouTube:1,Apple Music:1,Netflix:0");
    eq(j.dashboard.perhatian.length, 1); eq(j.dashboard.perhatian[0].id, "EL0024"); eq(j.dashboard.perhatian[0].batas, "05/12/2026");
    eq(j.dashboard.perhatian[0].pending, true); eq(j.dashboard.perhatian[0].lewat, false);
    eq(j.pengaturan.autoSuspendMode, "DRY_RUN"); eq(j.layanan.length, 4); eq(j.layanan[1].aktif, 1);
  });

  await test("29 Ubah layanan: harga, slot, template email; terapkan ke pelanggan aktif saja; tercatat di Web_Log", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    const r = await E.panggil("admin", { body: { aksi: "layanan", baris: 3, paket: "Spotify", harga: "Rp30.000", slot: "2", tutup: false, qris: "", terapkan: true,
      template: { subjek: "Undangan Spotify", pembuka: "Halo", labelDetail: "Link Undangan", tombol: true, teksTombol: "GABUNG", infoLabel: "Alamat", infoIsi: "Jl. Baru 1", langkah: "Satu\nDua", catatan: "Cepat" } } });
    eq(r.statusCode, 200, r.body);
    const pr = E.sheet("onb", "Paket_Pricing").rows;
    eq(pr[0][3], "Status"); eq(pr[0][4], "Slot"); eq(pr[2][1], 30000); eq(pr[2][3], "Buka"); eq(pr[2][4], 2);
    const tpl = E.sheet("onb", "Template_Layanan").rows[1];
    eq(tpl[1], "Undangan Spotify"); eq(tpl[4], "Ya"); eq(tpl[7], "Jl. Baru 1"); eq(tpl[8], "Satu\nDua");
    eq(E.sel("bill", "Billing_Master", 6, 6), 30000, "EL0021 Spotify aktif ikut berubah");
    eq(E.sel("bill", "Billing_Master", 5, 6), 25000, "EL020 Spotify Inactive tidak berubah");
    ok(/1 pelanggan diperbarui/.test(r.json.pesan), r.json.pesan);
    const log = E.sheet("bill", "Web_Log").rows;
    eq(log[0].join(","), "Waktu,Admin,Aksi,Detail"); eq(log[1][1], "admin@elc.test"); eq(log[1][2], "Layanan & harga");
    const j = (await E.panggil("admin")).json;
    eq(j.log[0].aksi, "Layanan & harga"); eq(j.layanan[1].slot, 2); eq(j.layanan[1].template.langkah, "Satu\nDua");
    const r2 = await E.panggil("admin", { body: { aksi: "layanan", baris: 3, paket: "Netflix", harga: "1000" } });
    eq(r2.statusCode, 409, "nama paket tidak cocok dengan baris");
  });

  await test("30 Tambah layanan baru (Template_Layanan dibuat bila belum ada); nama ganda ditolak", async () => {
    const E = dunia();
    delete E.sheets.onb.Template_Layanan;
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "layanan", baris: 0, paket: "Canva Pro", harga: "20000", slot: "", tutup: false,
      template: { subjek: "Akses Canva", labelDetail: "Link Undangan", tombol: true, langkah: "Klik link" } } });
    eq(r.statusCode, 200, r.body);
    const pr = E.sheet("onb", "Paket_Pricing").rows; eq(pr[pr.length - 1].slice(0, 4).join("|"), "Canva Pro|20000||Buka");
    eq(E.sheet("onb", "Template_Layanan").rows[0][0], "Paket"); eq(E.sheet("onb", "Template_Layanan").rows[1][0], "Canva Pro");
    const pk = (await E.panggil("paket")).json.paket; ok(pk.some((p) => p.paket === "Canva Pro"));
    r = await E.panggil("admin", { body: { aksi: "layanan", baris: 0, paket: "canva pro", harga: "20000" } });
    eq(r.statusCode, 409);
  });

  await test("31 Slot = kapasitas: sisa dihitung dari pelanggan Active/Suspend (paket gabungan per layanan) + pendaftar yang sudah bayar", async () => {
    const E = dunia({ alamat: "Jl. Default 9" });
    const pr = E.sheet("onb", "Paket_Pricing").rows;
    pr[1][3] = "Buka"; pr[1][4] = 2;          // Netflix kapasitas 2
    pr[2][3] = "Buka"; pr[2][4] = 4;          // Spotify kapasitas 4
    pr[3][3] = "Tutup";                        // YouTube tutup
    const bm = E.sheet("bill", "Billing_Master").rows;
    bm.push(["EL001", "Gabungan", "gab@mail.test", "", "Netflix, Spotify, & Youtube", 122000, ser(2026, 12, 25), "Active"]);
    bm.push(["EL002", "Tangguh", "tg@mail.test", "", "Netflix", 52000, ser(2026, 10, 25), "Suspend"]);
    let pk = (await E.panggil("paket")).json.paket;
    eq(pk.map((p) => p.paket).join(","), "Netflix,Spotify,Apple Music", "YouTube tutup tidak tampil");
    eq(pk[0].kapasitas, 2); eq(pk[0].sisa, 0, "Netflix: EL001 (gabungan) + EL002 (Suspend) = 2 terisi"); eq(pk[0].penuh, true);
    eq(pk[1].sisa, 1, "Spotify kapasitas 4: EL0021 + EL001 + pendaftar Endy (Payment Confirmed) = 3");
    eq(pk[2].sisa, null, "Apple Music tanpa batas");
    let r = await E.panggil("daftar", { body: { nama: "A B", email: "a@b.co", wa: "081234567890", paket: "Netflix" } });
    eq(r.statusCode, 400); ok(/penuh/.test(r.json.error));
    r = await E.panggil("daftar", { body: { nama: "A B", email: "a@b.co", wa: "081234567890", paket: "YouTube" } });
    eq(r.statusCode, 400);
    bm[bm.length - 1][7] = "Inactive";             // EL002 berhenti -> slot Netflix terbuka otomatis
    pk = (await E.panggil("paket")).json.paket;
    eq(pk[0].sisa, 1, "slot terbuka tanpa admin mengubah angka");
    eq(pr[1][4], 2, "kolom Slot tidak diubah sistem");
  });

  await test("32 Tambah pelanggan manual & edit data pelanggan", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "pelanggan_tambah", userId: "el0050", nama: "Pelanggan Lama", email: "Lama2@Mail.test", paket: "Netflix", harga: "", paidUntil: "2026-12-25", wa: "0812" } });
    eq(r.statusCode, 200, r.body);
    const bm = E.sheet("bill", "Billing_Master").rows; const b = bm[bm.length - 1];
    eq([b[0], b[1], b[2], b[4], b[5], b[7]].join("|"), "EL0050|Pelanggan Lama|lama2@mail.test|Netflix|52000|Active");
    eq(D.tampil(D.parseTanggal(b[6])), "25/12/2026"); eq(E.email.filter((m) => !/Kode Masuk/.test(m.subject)).length, 0, "tanpa email");
    r = await E.panggil("admin", { body: { aksi: "pelanggan_tambah", userId: "EL0050", nama: "X Y", email: "x@y.co", paket: "Netflix", paidUntil: "2026-12-25" } });
    eq(r.statusCode, 409);
    r = await E.panggil("admin", { body: { aksi: "pelanggan_edit", baris: 3, id: "EL018", nama: "Rio Baru", email: "rio.baru@mail.test", harga: "30.000" } });
    eq(r.statusCode, 200, r.body);
    eq(E.sel("bill", "Billing_Master", 3, 2), "Rio Baru"); eq(E.sel("bill", "Billing_Master", 3, 3), "rio.baru@mail.test"); eq(E.sel("bill", "Billing_Master", 3, 6), 30000);
    ok(/harga Rp 25\.000 → Rp 30\.000/.test(r.json.pesan), r.json.pesan);
  });

  await test("33 Pengaturan: mode suspend ditulis ke Settings billing (dibaca GAS V3), QRIS ke kedua spreadsheet", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "pengaturan", autoSuspendMode: "LIVE" } });
    eq(r.statusCode, 200);
    ok(E.sheet("bill", "Settings").rows.some((x) => x[0] === "AutoSuspendMode" && x[1] === "LIVE"));
    r = await E.panggil("admin", { body: { aksi: "pengaturan", qrisUrl: "https://www.elcastment.site/assets/img/qris.png" } });
    eq(E.sheet("bill", "Settings").rows.find((x) => x[0] === "QrisURL")[1], "https://www.elcastment.site/assets/img/qris.png");
    eq(E.sheet("onb", "Settings").rows.find((x) => x[0] === "QrisURL")[1], "https://www.elcastment.site/assets/img/qris.png");
    eq(E.sheet("bill", "Settings").rows.filter((x) => x[0] === "QrisURL").length, 1, "baris diperbarui, bukan ditambah");
    r = await E.panggil("admin", { body: { aksi: "pengaturan", qrisUrl: "javascript:alert(1)" } });
    eq(r.statusCode, 400);
    const j = (await E.panggil("admin")).json;
    eq(j.pengaturan.autoSuspendMode, "LIVE"); eq(j.log.length, 2);
  });

  await test("34 Daftar lebih dari satu layanan: satu Registration ID, satu baris per layanan, total dijumlah; konfirmasi menandai semua", async () => {
    const E = dunia();
    let r = await E.panggil("daftar", { body: { nama: "Multi Layanan", email: "multi@mail.test", wa: "081234567890", paket: ["Spotify", "netflix", "Spotify"] } });
    eq(r.statusCode, 200, r.body);
    eq(r.json.paket, "Spotify + Netflix"); eq(r.json.harga, 77000); eq(r.json.rincian.length, 2);
    const rows = E.sheet("onb", "Onboarding_Master").rows.filter((x) => x[0] === r.json.regId);
    eq(rows.length, 2); eq(rows.map((x) => x[4]).join(","), "Spotify,Netflix");
    ok(teks(E.email[0].html).indexOf("Rp 77.000") >= 0 || teks(E.email[0].html).indexOf("77.000") >= 0, "total di email");
    const info = (await E.panggil("konfirmasi", { query: { id: r.json.regId } })).json;
    eq(info.harga, 77000); eq(info.paket, "Spotify + Netflix"); eq(info.status, "Pending");
    await E.panggil("konfirmasi", { body: { id: r.json.regId } });
    eq(rows.every((x) => x[5] === "Payment Confirmed"), true, "semua baris dikonfirmasi");
    r = await E.panggil("daftar", { body: { nama: "Kosong", email: "k@mail.test", wa: "081234567890", paket: [] } });
    eq(r.statusCode, 400);
  });

  await test("35 Konfirmasi lama yang sudah lunas tidak muncul di antrean; pelanggan melihatnya Diverifikasi; Rapikan -> Arsip; bayar di muka tetap muncul", async () => {
    const E = dunia();
    const k = E.sheet("bill", "Billing_Confirmation").rows;
    k.push([ser(2026, 9, 26), "EL018", "Rio", "Apple Music", 25000, "Konfirmasi lama", "Pending"]);          // sudah ada pembayaran 28/10 sesudahnya
    k.push([ser(2026, 11, 28), "EL018", "Rio", "Apple Music", 25000, "Bayar di muka", "Pending"]);           // baru, Paid Until 25/12 -> tetap menunggu
    await E.masuk("admin@elc.test");
    let j = (await E.panggil("admin")).json;
    eq(j.verifikasi.map((v) => v.keterangan).join("|"), "Konfirmasi Klik WebApp|Bayar di muka");
    eq(j.verifikasiLama.length, 1); ok(/INV-20261028-EL018/.test(j.verifikasiLama[0].alasan), j.verifikasiLama[0].alasan);
    eq(j.ringkasan.verifikasi, 2);
    const r = await E.panggil("admin", { body: { aksi: "rapikan" } });
    ok(/1 konfirmasi lama/.test(r.json.pesan)); eq(k[2][6], "Arsip"); eq(k[3][6], "Pending");
    await E.masuk("rio@mail.test");
    const a = (await E.panggil("akun")).json;
    eq(a.konfirmasi.find((x) => x.keterangan === "Konfirmasi lama").status, "Verified");
    eq(a.konfirmasi.find((x) => x.keterangan === "Bayar di muka").status, "Pending");
  });

  await test("36 Verifikasi manual (bukti via WA): tanpa konfirmasi -> baris Verified baru; dengan konfirmasi menunggu -> ikut ditandai; Paid Until, riwayat (kolom H), e-receipt", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "verifikasi_manual", baris: 3, id: "EL018", durasi: 3, catatan: "bukti via WA" } });
    eq(r.statusCode, 200, r.body);
    const k = E.sheet("bill", "Billing_Confirmation").rows; const baru = k[k.length - 1];
    eq(baru[1], "EL018"); eq(baru[6], "Verified"); ok(/Verifikasi manual admin - 3 bln \(bukti via WA\)/.test(baru[5]), baru[5]);
    eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 3, 7))), "25/03/2027");
    const h = E.sheet("bill", "Payment_History").rows; const hb = h[h.length - 1];
    eq(hb[6], 75000); eq(D.tampil(D.parseTanggal(hb[7])), "25/03/2027", "kolom H Paid Until");
    ok(E.email.some((m) => /E-Receipt/.test(m.subject) && m.to === "rio@mail.test"));
    const sebelum = k.length;
    r = await E.panggil("admin", { body: { aksi: "verifikasi_manual", baris: 2, id: "EL0024", durasi: 1 } });
    eq(r.statusCode, 200); eq(k.length, sebelum, "tidak menambah baris karena ada konfirmasi menunggu"); eq(k[1][6], "Verified");
    r = await E.panggil("admin", { body: { aksi: "verifikasi_manual", baris: 5, id: "EL020", durasi: 1 } });
    eq(r.statusCode, 400, "pelanggan Inactive ditolak");
  });

  await test("37 Aktifkan pendaftar digabung ke User ID lama (email sama): paket & iuran bertambah, Paid Until tetap", async () => {
    const E = dunia({ alamat: "Jl. Default 9" });
    const bm = E.sheet("bill", "Billing_Master").rows;
    bm.push(["EL001", "Endy", "endy@mail.test", "", "Netflix", 52000, ser(2026, 12, 25), "Active", "", "", "", "", ""]);
    await E.masuk("admin@elc.test");
    const j = (await E.panggil("admin")).json;
    const p = j.pendaftar.find((x) => x.id === "ELREG-20261110181640");
    eq(p.gabung.map((g) => g.id).join(","), "EL001");
    let r = await E.panggil("admin", { body: { aksi: "aktifkan", baris: 2, regId: p.id, userId: "EL018", gabung: true, detail: "https://spotify.test/inv" } });
    eq(r.statusCode, 409, "email beda tidak boleh digabung");
    r = await E.panggil("admin", { body: { aksi: "aktifkan", baris: 2, regId: p.id, userId: "EL001", gabung: true, detail: "https://spotify.test/inv" } });
    eq(r.statusCode, 200, r.body);
    const b = bm[bm.length - 1];
    eq(b[4], "Netflix, Spotify"); eq(b[5], 77000); eq(D.tampil(D.parseTanggal(b[6])), "25/12/2026"); eq(bm.length, 7, "tidak ada baris baru");
    const h = E.sheet("bill", "Payment_History").rows; eq(h[h.length - 1][2], "EL001"); eq(h[h.length - 1][4], "Spotify"); eq(h[h.length - 1][6], 25000);
    eq(E.sel("onb", "Onboarding_Master", 2, 1), "EL001");
  });

  await test("38 Invoice digital: waktu lengkap, tagihan selanjutnya dari kolom H atau Paid Until terkini (invoice terbaru)", async () => {
    const E = dunia();
    E.sheet("bill", "Payment_History").rows.push([D.dateKeSerial(new Date(Date.parse("2026-11-26T15:28:00+07:00"))), "INV-20261126-EL0024", "EL0024", "Rizki", "YouTube", 1, 45000]);
    await E.masuk("rizki@mail.test");
    const a = (await E.panggil("akun")).json;
    eq(a.riwayat[0].invoice, "INV-20261126-EL0024"); eq(a.riwayat[0].waktu, "26 November 2026 di 15.28");
    eq(a.riwayat[0].paidUntil, "25 November 2026", "invoice terbaru -> Paid Until saat ini"); eq(a.riwayat[0].total, 45000);
    eq(a.riwayat[1].paidUntil, "", "invoice lama tanpa kolom H -> kosong");
  });

  await test("39 Pembacaan paket gabungan", async () => {
    const L = require(ROOT + "/lib/data")._internal.layananDalam;
    const n = ["Netflix", "Spotify", "YouTube", "Apple Music"];
    eq(L("Netflix, Spotify, & Youtube, Apple Music", n).join("|"), "Netflix|Spotify|YouTube|Apple Music");
    eq(L("Spotify + Netflix", n).join("|"), "Netflix|Spotify");
    eq(L("apple-music", n).join("|"), "Apple Music");
    eq(L("Canva", n).join("|"), "Canva", "paket tak dikenal tetap dihitung sendiri");
  });

  // ================================================================ Keuangan & pengingat
  await test("40 Keuangan per periode tagihan (25 s/d 24): saldo = pemasukan periode - auto-debet yang SUDAH lewat; pemilik tidak dihitung", async () => {
    const K = require(ROOT + "/lib/keuangan");
    const hist = [["Waktu", "Inv", "User ID", "Nama", "Paket", "Durasi", "Total"],
      [ser(2026, 10, 30), "I0", "EL0024", "Rizki", "YouTube", 1, 45000],
      [ser(2026, 11, 20), "I1", "EL018", "Rio", "Apple Music", 1, 25000],
      [ser(2026, 11, 26), "I2", "EL001", "Pemilik", "Netflix", 1, 122000],
      [ser(2026, 11, 26), "I3", "el0024", "Rizki", "YouTube", 1, 45000],
      [ser(2026, 11, 27), "I4", "EL030", "Budi", "Spotify", 1, 25000]];
    const peng = K.bacaPengeluaran([K.HEADER, ["Youtube", 154290, 26, "Ya"], ["Netflix", 186000, 3, "Ya"], ["Spotify Baru", "Rp94.900", 5, "Ya"], ["Spotify Lama (Yafi)", 97000, 5, "Ya"], ["Lama", 50000, 1, "Tidak"]]);
    eq(peng.length, 5); eq(peng[2].biaya, 94900); eq(peng[4].aktif, false);
    let k = K.hitungKeuangan({ hist, pengeluaran: peng, settings: {}, now: new Date() }); // 29/11/2026
    eq(k.owner, "EL001"); eq(k.periode, "25 Nov 2026 – 24 Des 2026"); eq(k.batasBayar, "5 Desember 2026");
    eq(k.pendapatanBulanIni, 70000, "sejak 25/11, tanpa EL001"); eq(k.transaksiBulanIni, 2);
    eq(k.jadwal.map((j) => j.tanggal + ":" + j.layanan + ":" + (j.sudah ? "Y" : "N")).join(","),
       "26/11/2026:Youtube:Y,03/12/2026:Netflix:N,05/12/2026:Spotify Baru:N,05/12/2026:Spotify Lama (Yafi):N");
    eq(k.terpotong, 154290, "baru YouTube yang terpotong"); eq(k.saldo, 70000 - 154290);
    eq(k.akanTerpotong, 186000 + 94900 + 97000); eq(k.perkiraanAkhir, 70000 - 154290 - 377900);
    eq(k.berikut.layanan, "Netflix"); eq(k.biayaBulanan, 532190); eq(k.labaBersih, 70000 - 532190);
    eq(k.bulan[5].label, "Nov 26"); eq(k.bulan[4].total, 70000, "30/10 & 20/11 masuk periode Okt");
    setNow("2026-12-03T10:00:00+07:00");
    k = K.hitungKeuangan({ hist, pengeluaran: peng, settings: {}, now: new Date() });
    eq(k.terpotong, 154290 + 186000, "Netflix terpotong tepat di tanggalnya");
    setNow("2026-11-24T10:00:00+07:00");
    k = K.hitungKeuangan({ hist, pengeluaran: peng, settings: { OwnerUserId: "-" }, now: new Date() });
    eq(k.periode, "25 Okt 2026 – 24 Nov 2026"); eq(k.pendapatanBulanIni, 70000, "pembayaran setelah hari ini belum dihitung");
    setNow("2026-12-26T10:00:00+07:00");
    k = K.hitungKeuangan({ hist, pengeluaran: K.bacaPengeluaran([K.HEADER, ["A", 1, 31, "Ya"], ["B", 1, 3, "Ya"]]), settings: {}, now: new Date() });
    eq(k.jadwal.map((j) => j.tanggal).join(","), "31/12/2026,03/01/2027"); eq(k.pendapatanBulanIni, 0);
    setNow("2027-02-25T10:00:00+07:00");
    k = K.hitungKeuangan({ hist: [], pengeluaran: K.bacaPengeluaran([K.HEADER, ["A", 1, 30, "Ya"]]), settings: {}, now: new Date() });
    eq(k.jadwal[0].tanggal, "28/02/2027", "tanggal 30 dijepit ke akhir Februari");
  });

  await test("41 Admin simpan keuangan: sheet Keuangan_Langganan dibuat, baris lama dibersihkan, pemilik di Settings, validasi", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "keuangan", pengeluaran: [{ layanan: "Netflix", biaya: 186000, tanggal: 10, aktif: true }, { layanan: "Spotify", biaya: 96000, tanggal: 25, aktif: true }, { layanan: "YouTube", biaya: 154290, tanggal: 3, aktif: false }] } });
    eq(r.statusCode, 200, r.body); ok(/Rp 282\.000/.test(r.json.pesan), r.json.pesan);
    let rows = E.sheet("bill", "Keuangan_Langganan").rows;
    eq(rows[0][2], "Tanggal Auto-Debet"); eq(rows[1][0], "Netflix"); eq(rows[3][3], "Tidak");
    r = await E.panggil("admin", { body: { aksi: "keuangan", pengeluaran: [{ layanan: "Netflix", biaya: 186000, tanggal: 10, aktif: true }] } });
    rows = E.sheet("bill", "Keuangan_Langganan").rows;
    eq(rows[1][0], "Netflix"); ok(!rows[2] || !rows[2][0], "baris Spotify dikosongkan"); ok(!rows[3] || !rows[3][0], "baris YouTube dikosongkan");
    r = await E.panggil("admin", { body: { aksi: "keuangan", ownerUserId: "el001" } });
    eq(E.sheet("bill", "Settings").rows.find((x) => x[0] === "OwnerUserId")[1], "EL001");
    await E.panggil("admin", { body: { aksi: "keuangan", ownerUserId: "" } });
    eq(E.sheet("bill", "Settings").rows.find((x) => x[0] === "OwnerUserId")[1], "-");
    eq((await E.panggil("admin")).json.keuangan.owner, "", "dikosongkan -> semua pembayaran dihitung");
    await E.panggil("admin", { body: { aksi: "keuangan", ownerUserId: "EL001" } });
    const j = (await E.panggil("admin")).json;
    eq(j.keuangan.biayaBulanan, 186000); eq(j.keuangan.jadwal[0].tanggal, "10/12/2026"); eq(j.keuangan.jadwal[0].sudah, false);
    eq(j.keuangan.saldo, 0, "belum ada pemasukan sejak 25/11, Netflix tgl 10 belum lewat");
    eq(j.ringkasan.labaBersih, -186000); eq(j.ringkasan.saldo, j.keuangan.saldo);
    eq((await E.panggil("admin", { body: { aksi: "keuangan", pengeluaran: [{ layanan: "X", biaya: 1, tanggal: 32 }] } })).statusCode, 400);
    ok(E.sheet("bill", "Web_Log").rows.some((x) => x[2] === "Keuangan"));
  });

  await test("42 Kirim pengingat email dari Perlu perhatian: template pengingat, link konfirmasi, tercatat & tampil 'terakhir'", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    const n = E.email.length;
    let r = await E.panggil("admin", { body: { aksi: "pengingat_email", baris: 2, id: "EL0024" } });
    eq(r.statusCode, 200, r.body); eq(E.email.length, n + 1);
    const m = E.email[E.email.length - 1];
    eq(m.to, "rizki@mail.test"); ok(/\[PENGINGAT\].*EL0024/.test(m.subject), m.subject);
    ok(/belum menerima konfirmasi pembayaran/.test(teks(m.html))); ok(!/KONFIRMASI SUDAH BAYAR/.test(m.html) && /e-receipt dikirim ke email ini/.test(m.html), "tanpa tombol konfirmasi");
    ok(/Rp 45\.000/.test(m.html)); ok(m.html.indexOf("https://qr.test/billing.png") >= 0);
    ok(!/rizki@mail\.test/.test(r.json.pesan), "email pelanggan tidak masuk log");
    const j = (await E.panggil("admin")).json;
    ok(/\(Email\)$/.test(j.dashboard.perhatian[0].diingatkan), j.dashboard.perhatian[0].diingatkan);
    E.sheet("bill", "Billing_Master").rows[1][2] = "bukan-email";
    eq((await E.panggil("admin", { body: { aksi: "pengingat_email", baris: 2, id: "EL0024" } })).statusCode, 400);
    E.sheet("bill", "Billing_Master").rows[1][2] = "rizki@mail.test"; E.gagalEmail = true;
    eq((await E.panggil("admin", { body: { aksi: "pengingat_email", baris: 2, id: "EL0024" } })).statusCode, 502);
  });

  await test("43 Pengingat WA: nomor dari kolom D / data pendaftaran, teks sesuai persetujuan, varian lewat batas, klik tercatat", async () => {
    const I = require(ROOT + "/lib/data")._internal;
    eq(I.nomorWa("+62 812-3456-7890"), "6281234567890"); eq(I.nomorWa("081380473373"), "6281380473373"); eq(I.nomorWa("8123456789"), "628123456789");
    eq(I.nomorWa("0812"), ""); eq(I.nomorWa("Whatsapp"), ""); eq(I.nomorWa(""), "");
    const E = dunia();
    E.sheet("onb", "Onboarding_Master").rows.push(["EL0024", "Rizki", "rizki@mail.test", "081234567890", "YouTube", "Approved", "", ser(2026, 1, 1), "", ""]);
    await E.masuk("admin@elc.test");
    let p = (await E.panggil("admin")).json.dashboard.perhatian[0];
    eq(p.wa, "6281234567890", "dari Onboarding_Master (email sama)");
    const t = p.waTeks;
    ok(t.startsWith("Assalamu'alaikum Kak Rizki 👋\n\nSemoga dalam keadaan sehat"), t.slice(0, 60));
    ok(t.indexOf("• Layanan: YouTube\n• User ID: EL0024\n• Tagihan: *Rp45.000*\n• Jatuh tempo: 25 November 2026") >= 0, t);
    ok(t.indexOf("Mohon diselesaikan sebelum *5 Desember 2026* agar layanan tidak ditangguhkan ya Kak. Jika Kakak sudah bayar, abaikan pesan ini ya Kak, Elmin segera memverifikasinya.") >= 0, t);
    ok(t.indexOf("\n\nLihat tagihan & QRIS di sini:\nhttps://www.elcastment.site/konfirmasi?id=EL0024\n\nTerima kasih 🙏\n— Elmin") >= 0, t);
    ok(!/konfirmasi agar tercatat/.test(t), "tidak meminta konfirmasi");
    E.sheet("bill", "Billing_Master").rows[1][3] = "0877-1111-2222";
    p = (await E.panggil("admin")).json.dashboard.perhatian[0];
    eq(p.wa, "6287711112222", "kolom D Billing_Master didahulukan");
    setNow("2026-12-06T10:00:00+07:00");
    await E.masuk("admin@elc.test"); // sesi admin 12 jam
    p = (await E.panggil("admin")).json.dashboard.perhatian.find((x) => x.id === "EL0024");
    eq(p.lewat, true); ok(p.waTeks.indexOf("Batas pembayaran *5 Desember 2026* sudah terlewati") >= 0, p.waTeks);
    const r = await E.panggil("admin", { body: { aksi: "pengingat_wa", id: "EL0024" } });
    eq(r.statusCode, 200);
    p = (await E.panggil("admin")).json.dashboard.perhatian.find((x) => x.id === "EL0024");
    ok(/\(WA\)$/.test(p.diingatkan), p.diingatkan);
  });

  await test("44 QRIS dinamis: nominal (tag 54) disisipkan, tag 01=12, CRC benar, penerima tidak berubah; dipakai di daftar/konfirmasi/pengingat; bisa dimatikan", async () => {
    const Q = require(ROOT + "/lib/qris");
    eq(Q.crc16("123456789"), "29B1", "CRC16-CCITT (FALSE) vektor uji standar");
    ok(Q.valid(Q.DASAR), "payload dasar valid"); eq(Q.urai(Q.DASAR).find((x) => x.tag === "01").nilai, "11", "dasar = statis");
    const d = Q.dinamis(Q.DASAR, 135000);
    ok(Q.valid(d)); const t = Q.urai(d);
    eq(t.find((x) => x.tag === "01").nilai, "12"); eq(t.find((x) => x.tag === "54").nilai, "135000");
    eq(t.map((x) => x.tag).join(","), Q.urai(Q.DASAR).map((x) => x.tag).filter((x) => x !== "63").concat(["54", "63"]).sort().join(","), "urutan tag naik");
    ["26", "51", "52", "53", "58", "59", "60", "61", "62"].forEach((g) => eq(t.find((x) => x.tag === g).nilai, Q.urai(Q.DASAR).find((x) => x.tag === g).nilai, "tag " + g + " sama"));
    eq(Q.urai(Q.dinamis(d, 25000)).find((x) => x.tag === "54").nilai, "25000", "nominal lama diganti, bukan ditambah");
    let gagal = false; try { Q.dinamis(Q.DASAR, 0); } catch (e) { gagal = true; } ok(gagal, "nominal 0 ditolak");
    ok(!Q.valid(Q.DASAR.slice(0, -1) + (Q.DASAR.slice(-1) === "0" ? "1" : "0")), "CRC salah terdeteksi");
    ok(Q.aktif({}), "default aktif"); ok(!Q.aktif({ QrisDinamis: "Tidak" }));

    const E = dunia({ qrisDinamis: "Ya" });
    let r = await E.panggil("qris", { query: { n: "135000" } });
    eq(r.statusCode, 200); eq(r.headers["content-type"], "image/png");
    ok(Buffer.isBuffer(r.body) && r.body.slice(1, 4).toString() === "PNG", "PNG");
    require("fs").writeFileSync("/tmp/qris-135000.png", r.body);
    eq((await E.panggil("qris", { query: { n: "5" } })).statusCode, 400);
    r = await E.panggil("daftar", { body: { nama: "Budi", email: "budi@mail.test", wa: "081234567890", paket: ["Spotify", "Netflix"] } });
    eq(r.json.qris, "https://www.elcastment.site/api/qris?n=77000", "daftar: total 2 layanan");
    ok(E.email[E.email.length - 1].html.indexOf("https://www.elcastment.site/api/qris?n=77000") >= 0, "email rincian memakai QR bernominal");
    r = await E.panggil("konfirmasi", { query: { id: "EL018" } });
    eq(r.json.qrisDinamis, true); eq(r.json.qris, "https://www.elcastment.site/api/qris?n=25000");
    await E.masuk("admin@elc.test");
    await E.panggil("admin", { body: { aksi: "pengingat_email", baris: 2, id: "EL0024" } });
    ok(E.email[E.email.length - 1].html.indexOf("/api/qris?n=45000") >= 0, "email pengingat bernominal");
    r = await E.panggil("admin", { body: { aksi: "pengaturan", qrisDinamis: false } });
    eq(r.statusCode, 200, r.body);
    eq(E.sheet("bill", "Settings").rows.find((x) => x[0] === "QrisDinamis")[1], "Tidak"); eq(E.sheet("onb", "Settings").rows.find((x) => x[0] === "QrisDinamis")[1], "Tidak");
    r = await E.panggil("konfirmasi", { query: { id: "EL018" } });
    eq(r.json.qrisDinamis, false); eq(r.json.qris, "https://qr.test/billing.png", "nonaktif -> QRIS statis");
  });

  await test("45 Kode unik: nominal = tagihan + angka dari ID, di QR/halaman/email/WA/admin; catatan pembayaran tetap harga tagihan; bisa dimatikan", async () => {
    const Q = require(ROOT + "/lib/qris");
    eq(Q.kodeUnik("EL0024"), 24); eq(Q.kodeUnik("EL018"), 18); eq(Q.kodeUnik("EL001"), 1); eq(Q.kodeUnik("EL099"), 99); eq(Q.kodeUnik("EL100"), 1); eq(Q.kodeUnik("EL0105"), 6); eq(Q.kodeUnik("ABC"), 0);
    const E = dunia({ qrisDinamis: "Ya", kodeUnik: "Ya" });
    let r = await E.panggil("daftar", { body: { nama: "Budi", email: "budi@mail.test", wa: "081234567890", paket: ["Spotify"] } });
    const k = Q.kodeUnik(r.json.regId);
    ok(k >= 1 && k <= 99); eq(r.json.kode, k); eq(r.json.harga, 25000, "harga tetap"); eq(r.json.nominal, 25000 + k);
    eq(r.json.qris, "https://www.elcastment.site/api/qris?n=" + (25000 + k));
    ok(E.telegram.slice(-1)[0].text.indexOf("💳 Cek GoPay Merchant: " + D.rupiah(25000 + k) + " (kode unik " + k + ")") >= 0, "Telegram pendaftar baru: " + E.telegram.slice(-1)[0].text);
    const kp = await E.panggil("konfirmasi", { body: { id: r.json.regId } });
    eq(kp.statusCode, 200, kp.body);
    ok(E.telegram.slice(-1)[0].text.indexOf("Spotify (Rp 25.000)\n💳 Cek GoPay Merchant: " + D.rupiah(25000 + k)) >= 0, "Telegram konfirmasi pendaftar: " + E.telegram.slice(-1)[0].text);
    let html = E.email.filter((m) => /Pendaftaran Langganan/.test(m.subject)).slice(-1)[0].html;
    ok(/Nominal Transfer/.test(html) && html.indexOf("Rp " + (25000 + k).toLocaleString("id-ID")) >= 0 && html.indexOf("kode unik Rp" + k) >= 0, "email daftar");
    r = await E.panggil("konfirmasi", { query: { id: "EL018" } });
    eq(r.json.kode, 18); eq(r.json.harga, 25000); eq(r.json.qris, "https://www.elcastment.site/api/qris?n=25018");
    r = await E.panggil("konfirmasi", { body: { id: "EL018", durasi: 3 } });
    eq(r.statusCode, 200, r.body);
    const kf = E.sheet("bill", "Billing_Confirmation").rows.slice(-1)[0];
    eq(kf[4], 25000, "konfirmasi mencatat harga per bulan, tanpa kode"); eq(Number(kf[7]), 3);
    ok(E.telegram.slice(-1)[0].text.indexOf("Pilihan: 3 bln = Rp 75.000\n💳 Cek GoPay Merchant: Rp 75.018 (kode unik 18)") >= 0, "Telegram konfirmasi pelanggan: " + E.telegram.slice(-1)[0].text);
    await E.masuk("rizki@mail.test");
    const akun = (await E.panggil("akun")).json;
    eq(akun.layanan.find((l) => l.id === "EL0024").kode, 24); eq(akun.layanan.find((l) => l.id === "EL0021").kode, 21);
    await E.masuk("admin@elc.test");
    let j = (await E.panggil("admin")).json;
    const p = j.dashboard.perhatian.find((x) => x.id === "EL0024");
    eq(p.kode, 24); ok(p.waTeks.indexOf("• Tagihan: *Rp45.000*\n• Nominal transfer: *Rp45.024* (termasuk kode unik)\n• Jatuh tempo") >= 0 && /Mohon bayar tepat sesuai nominal transfer di atas, Kakak tidak perlu konfirmasi manual lagi\./.test(p.waTeks), p.waTeks);
    eq(j.verifikasi.find((v) => v.id === "EL018").kode, 18); eq(j.pengaturan.kodeUnik, true);
    await E.panggil("admin", { body: { aksi: "pengingat_email", baris: 2, id: "EL0024" } });
    html = E.email[E.email.length - 1].html;
    ok(html.indexOf("/api/qris?n=45024") >= 0 && /Rp 45\.024/.test(html) && /kode unik Rp24 agar pembayaran Kakak mudah dicocokkan dan Kakak tidak perlu konfirmasi manual lagi\./.test(html) && /Rp 45\.000/.test(html), "email pengingat");
    r = await E.panggil("admin", { body: { aksi: "setujui", baris: E.sheet("bill", "Billing_Confirmation").rows.length, id: "EL018", durasi: 3 } });
    eq(r.statusCode, 200, r.body);
    eq(E.sheet("bill", "Payment_History").rows.slice(-1)[0][6], 75000, "riwayat pembayaran = harga tagihan");
    await E.panggil("admin", { body: { aksi: "pengaturan", kodeUnik: false } });
    eq(E.sheet("bill", "Settings").rows.find((x) => x[0] === "KodeUnik")[1], "Tidak"); eq(E.sheet("onb", "Settings").rows.find((x) => x[0] === "KodeUnik")[1], "Tidak");
    r = await E.panggil("konfirmasi", { query: { id: "EL018" } });
    eq(r.json.kode, 0); eq(r.json.qris, "https://www.elcastment.site/api/qris?n=25000");
    j = (await E.panggil("admin")).json;
    ok(j.dashboard.perhatian[0].waTeks.indexOf("Nominal transfer") < 0, "WA tanpa baris kode");
  });

  await test("46 Midtrans: buat pembayaran QRIS (tanpa biaya) & VA (+biaya), link dipakai ulang, pendaftar, mati bila tanpa kunci/disembunyikan", async () => {
    delete process.env.MIDTRANS_SERVER_KEY; delete process.env.MIDTRANS_PRODUCTION;
    let E = dunia();
    let r = await E.panggil("konfirmasi", { query: { id: "EL0024" } });
    eq(r.json.bayar.midtrans, false, "tanpa kunci -> tidak tampil"); eq(r.json.bayar.qrisManual, true);
    eq((await E.panggil("bayar", { body: { id: "EL0024", durasi: 1, metode: "qris" } })).statusCode, 400);
    process.env.MIDTRANS_SERVER_KEY = KUNCI_MT;
    E = dunia();
    r = await E.panggil("konfirmasi", { query: { id: "EL0024" } });
    eq(JSON.stringify(r.json.bayar), JSON.stringify({ midtrans: true, biayaVA: 4440, qrisManual: true }));
    await E.masuk("rizki@mail.test");
    eq(JSON.stringify((await E.panggil("akun")).json.bayar), JSON.stringify({ midtrans: true, biayaVA: 4440, qrisManual: true }), "akun -> bayar");
    const cookieRizki = E.cookie;
    E.cookie = "";
    r = await E.panggil("bayar", { body: { id: "el0024", durasi: 3, metode: "qris" } });
    eq(r.statusCode, 200, r.body); ok(/^https:\/\/app\.sandbox\.midtrans\.com\/snap\/v4\/redirection\//.test(r.json.redirect_url)); eq(r.json.total, 135000);
    let m = E.midtrans[0];
    eq(m.url, "https://app.sandbox.midtrans.com/snap/v1/transactions"); eq(m.auth, "Basic " + Buffer.from(KUNCI_MT + ":").toString("base64"));
    eq(m.body.transaction_details.gross_amount, 135000); ok(/^EL0024-3B-QRIS-\d{14}[0-9A-F]{4}$/.test(m.body.transaction_details.order_id), m.body.transaction_details.order_id);
    eq(m.body.enabled_payments.join(","), "other_qris,gopay,shopeepay"); eq(m.body.item_details.length, 1);
    eq(m.body.customer_details.email, "rizki@mail.test"); eq(m.body.callbacks.finish, "https://www.elcastment.site/konfirmasi?id=EL0024&bayar=selesai");
    let o = E.sheet("bill", "Midtrans_Order").rows;
    eq(o[0][0], "Order ID"); eq(o[1].slice(2, 11).join("|"), "pelanggan|EL0024|Rizki Collega|3|135000|0|135000|qris|DIBUAT");
    r = await E.panggil("bayar", { body: { id: "EL0024", durasi: 3, metode: "qris" } });
    eq(E.midtrans.length, 1, "tekan ulang -> link lama dipakai"); eq(r.json.orderId, o[1][0]);
    r = await E.panggil("bayar", { body: { id: "EL0024", durasi: 3, metode: "va" } });
    m = E.midtrans[1];
    eq(r.json.total, 139440); eq(m.body.transaction_details.gross_amount, 139440);
    eq(m.body.item_details.reduce((a, x) => a + x.price * x.quantity, 0), 139440, "item = gross"); ok(m.body.enabled_payments.indexOf("bca_va") >= 0 && m.body.enabled_payments.indexOf("other_qris") < 0);
    r = await E.panggil("bayar", { body: { id: "ELREG-20261128090000", metode: "qris" } });
    eq(r.statusCode, 200, r.body); eq(E.midtrans[2].body.transaction_details.gross_amount, 52000); ok(/^ELREG-20261128090000-1B-QRIS-/.test(r.json.orderId) && r.json.orderId.length <= 50);
    eq(E.sheet("bill", "Midtrans_Order").rows[3][2], "pendaftar");
    eq((await E.panggil("bayar", { body: { id: "ELREG-20261110181640", metode: "qris" } })).statusCode, 409, "sudah Payment Confirmed");
    eq((await E.panggil("bayar", { body: { id: "EL020", metode: "qris" } })).statusCode, 400, "Inactive");
    eq((await E.panggil("bayar", { body: { id: "TIDAKADA", metode: "qris" } })).statusCode, 404);
    eq((await E.panggil("bayar", { body: { id: "EL018", metode: "qris" }, tanpaHeader: true })).statusCode, 403, "tetap butuh header halaman");
    E.midtransGagal = true;
    r = await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    eq(r.statusCode, 502); ok(!/SB-Mid/.test(r.body), "kunci tidak bocor");
    E.midtransGagal = false;
    await E.masuk("admin@elc.test");
    r = await E.panggil("admin", { body: { aksi: "pengaturan", midtrans: false, biayaVA: "5.000" } });
    eq(r.statusCode, 200, r.body);
    eq(E.sheet("bill", "Settings").rows.find((x) => x[0] === "Midtrans")[1], "Tidak"); eq(E.sheet("onb", "Settings").rows.find((x) => x[0] === "BiayaVA")[1], 5000);
    eq((await E.panggil("konfirmasi", { query: { id: "EL018" } })).json.bayar.midtrans, false);
    const cookieAdmin = E.cookie;
    E.cookie = cookieRizki;
    eq((await E.panggil("akun")).json.bayar.midtrans, false, "akun ikut pengaturan");
    E.cookie = cookieAdmin;
    eq((await E.panggil("bayar", { body: { id: "EL018", metode: "qris" } })).statusCode, 400);
    await E.panggil("admin", { body: { aksi: "pengaturan", midtrans: true, qrisManual: false } });
    r = await E.panggil("konfirmasi", { query: { id: "EL018" } });
    eq(JSON.stringify(r.json.bayar), JSON.stringify({ midtrans: true, biayaVA: 5000, qrisManual: false }));
    const pg = (await E.panggil("admin")).json.pengaturan.midtrans;
    eq(pg.siap, true); eq(pg.produksi, false); eq(pg.notifUrl, "https://www.elcastment.site/api/midtrans"); eq(pg.order.length, 3);
    process.env.MIDTRANS_PRODUCTION = "true";
    await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    eq(E.midtrans.slice(-1)[0].url, "https://app.midtrans.com/snap/v1/transactions", "production");
    delete process.env.MIDTRANS_PRODUCTION;
  });

  await test("47 Midtrans webhook: signature wajib, lunas -> Paid Until diperpanjang + riwayat (tanpa biaya VA) + e-receipt; ganda tidak dobel; nominal beda; pendaftar", async () => {
    process.env.MIDTRANS_SERVER_KEY = KUNCI_MT;
    const E = dunia();
    let r = await E.panggil("bayar", { body: { id: "EL0024", durasi: 3, metode: "va" } });
    const oid = r.json.orderId;
    const histAwal = E.sheet("bill", "Payment_History").rows.length;
    // signature salah / kunci lain
    r = await E.panggil("midtrans", { body: notif({ order_id: oid, gross_amount: "139440.00", kunci: "kunci-lain-xxxxxxxx" }), tanpaHeader: true });
    eq(r.statusCode, 403); eq(E.sheet("bill", "Payment_History").rows.length, histAwal);
    r = await E.panggil("midtrans", { body: Object.assign(notif({ order_id: oid, gross_amount: "139440.00" }), { transaction_status: "settlement", gross_amount: "1000.00" }), tanpaHeader: true });
    eq(r.statusCode, 403, "isi diubah setelah ditandatangani");
    // pending dulu
    r = await E.panggil("midtrans", { body: notif({ order_id: oid, gross_amount: "139440.00", transaction_status: "pending", payment_type: "bank_transfer" }), tanpaHeader: true });
    eq(r.statusCode, 200); eq(E.sheet("bill", "Midtrans_Order").rows[1][10], "MENUNGGU");
    const nEmail = E.email.length;
    r = await E.panggil("midtrans", { body: notif({ order_id: oid, gross_amount: "139440.00", payment_type: "bank_transfer" }), tanpaHeader: true });
    eq(r.statusCode, 200, r.body); eq(r.json.pesan, "Lunas");
    const h = E.sheet("bill", "Payment_History").rows;
    eq(h.length, histAwal + 1); eq(h[h.length - 1][2], "EL0024"); eq(h[h.length - 1][5], 3); eq(h[h.length - 1][6], 135000, "tanpa biaya VA");
    eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 2, 7))), "25/02/2027", "25/11 + 3 bulan");
    eq(E.email.length, nEmail + 1); ok(/E-Receipt/.test(E.email[E.email.length - 1].subject));
    eq(E.sel("bill", "Billing_Confirmation", 2, 7), "Verified", "konfirmasi manual yang menunggu ikut selesai");
    const ord = E.sheet("bill", "Midtrans_Order").rows[1];
    eq(ord[10], "LUNAS"); ok(/bank_transfer · trx-1 · INV-/.test(ord[12]), ord[12]);
    ok(E.telegram.some((t) => /VERIFIED \(web, Midtrans otomatis\)/.test(t.text)));
    ok(E.sheet("bill", "Web_Log").rows.some((x) => x[0] && x[1] === "Midtrans" && /Lunas EL0024/.test(x[3])));
    // notifikasi ulang (Midtrans retry) -> tidak dobel
    r = await E.panggil("midtrans", { body: notif({ order_id: oid, gross_amount: "139440.00" }), tanpaHeader: true });
    eq(r.statusCode, 200); eq(E.sheet("bill", "Payment_History").rows.length, histAwal + 1); eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 2, 7))), "25/02/2027");
    // order tak dikenal
    eq((await E.panggil("midtrans", { body: notif({ order_id: "LAIN-1", gross_amount: "1000.00" }), tanpaHeader: true })).statusCode, 200);
    // nominal tidak cocok (Suspend EL019)
    r = await E.panggil("bayar", { body: { id: "EL019", durasi: 1, metode: "qris" } });
    const oid2 = r.json.orderId;
    r = await E.panggil("midtrans", { body: notif({ order_id: oid2, gross_amount: "1000.00" }), tanpaHeader: true });
    eq(r.statusCode, 200); eq(E.sheet("bill", "Midtrans_Order").rows[2][10], "PERLU_CEK"); ok(E.telegram.some((t) => /nominal tidak cocok/.test(t.text)));
    eq(E.sel("bill", "Billing_Master", 4, 8), "Suspend", "tidak diproses");
    // Suspend yang lunas -> Active
    r = await E.panggil("bayar", { body: { id: "EL019", durasi: 1, metode: "va" } });
    const rr = await E.panggil("midtrans", { body: notif({ order_id: r.json.orderId, gross_amount: "29440.00" }), tanpaHeader: true }); eq(rr.json.pesan, "Lunas", rr.body);
    eq(E.sel("bill", "Billing_Master", 4, 8), "Active", "Suspend -> Active setelah lunas");
    // pendaftar
    r = await E.panggil("bayar", { body: { id: "ELREG-20261128090000", metode: "qris" } });
    r = await E.panggil("midtrans", { body: notif({ order_id: r.json.orderId, gross_amount: "52000.00" }), tanpaHeader: true });
    eq(r.json.pesan, "Lunas"); eq(E.sel("onb", "Onboarding_Master", 3, 6), "Payment Confirmed");
    ok(E.telegram.slice(-1)[0].text.indexOf("💰 LUNAS via Midtrans (pendaftar)\nID: ELREG-20261128090000\nNama: Sari\nPaket: Netflix\nTotal: Rp 52.000") === 0, E.telegram.slice(-1)[0].text);
    // kedaluwarsa
    r = await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    await E.panggil("midtrans", { body: notif({ order_id: r.json.orderId, gross_amount: "25000.00", transaction_status: "expire" }), tanpaHeader: true });
    eq(E.sheet("bill", "Midtrans_Order").rows.slice(-1)[0][10], "KEDALUWARSA");
    delete process.env.MIDTRANS_SERVER_KEY;
  });

  await test("48 Tambah layanan: logo (gambar kecil/https), fitur, warna, harga resmi tersimpan & tampil di /api/paket; link Drive ditolak", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    const png = "data:image/png;base64," + require("fs").readFileSync(ROOT + "/public/favicon-32.png").toString("base64");
    let r = await E.panggil("admin", { body: { aksi: "layanan", baris: 0, paket: "Canva Pro", harga: "25.000", slot: "5", qris: "", judul: "Canva Pro Team", resmi: "125.000",
      logo: png, warna: "#00C4CC", fitur: "Desain premium\nBackground remover\n\nBrand kit", template: { subjek: "Undangan Canva", labelDetail: "Link", tombol: true, teksTombol: "GABUNG" } } });
    eq(r.statusCode, 200, r.body);
    const h = E.sheet("onb", "Paket_Pricing").rows;
    eq(h[0].slice(3, 10).join("|"), "Status|Slot|Logo|Fitur|Warna|Harga Resmi|Nama Tampilan", "judul kolom baru");
    const row = h[h.length - 1];
    eq(row[0], "Canva Pro"); eq(row[1], 25000); eq(row[4], 5); eq(row[5], png); eq(row[6], "Desain premium\nBackground remover\nBrand kit"); eq(row[7], "#00C4CC"); eq(row[8], 125000); eq(row[9], "Canva Pro Team");
    r = await E.panggil("paket");
    const c = r.json.paket.find((p) => p.paket === "Canva Pro");
    eq(c.logo, png); eq(c.judul, "Canva Pro Team"); eq(c.warna, "#00C4CC"); eq(c.resmi, 125000); eq(c.fitur.length, 3); eq(c.kapasitas, 5); eq(c.sisa, 5);
    eq(r.json.paket.find((p) => p.paket === "Netflix").logo, "", "layanan lama tanpa kolom baru tetap jalan");
    const base = { aksi: "layanan", baris: h.length, paket: "Canva Pro", harga: "25000", slot: "5", template: {} };
    eq((await E.panggil("admin", { body: Object.assign({}, base, { logo: "https://drive.google.com/file/d/abc/view" }) })).statusCode, 400, "Drive ditolak");
    eq((await E.panggil("admin", { body: Object.assign({}, base, { logo: "data:image/svg+xml;base64,PHN2Zz4=" }) })).statusCode, 400, "SVG ditolak (bisa berisi skrip)");
    eq((await E.panggil("admin", { body: Object.assign({}, base, { logo: "data:image/png;base64," + "A".repeat(50000) }) })).statusCode, 400, "terlalu besar");
    eq((await E.panggil("admin", { body: Object.assign({}, base, { warna: "red;x" }) })).statusCode, 400);
    r = await E.panggil("admin", { body: Object.assign({}, base, { logo: "https://cdn.test/canva.png", fitur: "" }) });
    eq(r.statusCode, 200, r.body);
    eq(E.sheet("onb", "Paket_Pricing").rows[h.length - 1][5], "https://cdn.test/canva.png");
    // Netflix (baris pendek) bisa diedit tanpa merusak kolom lain
    r = await E.panggil("admin", { body: { aksi: "layanan", baris: 2, paket: "Netflix", harga: "52000", slot: "5", qris: "https://qr.test/netflix", template: {} } });
    eq(r.statusCode, 200, r.body); eq(E.sheet("onb", "Paket_Pricing").rows[1][2], "https://qr.test/netflix");
  });

  await test("49 Email saat Midtrans aktif: tombol BAYAR SEKARANG; QRIS manual ikut pengaturan; /api/paket?bayar=1 untuk GAS", async () => {
    process.env.MIDTRANS_SERVER_KEY = KUNCI_MT;
    const E = dunia({ qrisDinamis: "Ya", kodeUnik: "Ya" });
    let r = await E.panggil("paket", { query: { bayar: "1" } });
    eq(JSON.stringify(r.json), JSON.stringify({ bayar: { midtrans: true, biayaVA: 4440, qrisManual: true } }));
    await E.masuk("admin@elc.test");
    await E.panggil("admin", { body: { aksi: "pengingat_email", baris: 2, id: "EL0024" } });
    let html = E.email[E.email.length - 1].html;
    ok(/BAYAR SEKARANG/.test(html) && html.indexOf('href="https://www.elcastment.site/konfirmasi?id=EL0024"') >= 0, "tombol bayar");
    ok(/ATAU BAYAR MANUAL VIA QRIS/.test(html) && /api\/qris\?n=45024/.test(html) && /kode unik Rp24/.test(html), "QRIS manual tetap ada sebagai cadangan");
    await E.panggil("admin", { body: { aksi: "pengaturan", qrisManual: false } });
    eq((await E.panggil("paket", { query: { bayar: "1" } })).json.bayar.qrisManual, false);
    await E.panggil("admin", { body: { aksi: "pengingat_email", baris: 2, id: "EL0024" } });
    html = E.email[E.email.length - 1].html;
    ok(/BAYAR SEKARANG/.test(html) && !/QRIS Elcastment/.test(html) && !/kode unik/.test(html) && !/KONFIRMASI SUDAH BAYAR/.test(html), "hanya Midtrans");
    E.cookie = "";
    r = await E.panggil("daftar", { body: { nama: "Budi", email: "budi@mail.test", wa: "081234567890", paket: ["Spotify"] } });
    html = E.email.filter((m) => /Pendaftaran Langganan/.test(m.subject)).slice(-1)[0].html;
    ok(/BAYAR SEKARANG/.test(html) && html.indexOf("konfirmasi?id=" + r.json.regId) >= 0 && !/QRIS Elcastment/.test(html) && html.indexOf(r.json.regId) >= 0, "email daftar: tombol bayar, Registration ID tetap tampil");
    delete process.env.MIDTRANS_SERVER_KEY;
    const E2 = dunia();
    await E2.masuk("admin@elc.test");
    await E2.panggil("admin", { body: { aksi: "pengingat_email", baris: 2, id: "EL0024" } });
    html = E2.email[E2.email.length - 1].html;
    ok(!/BAYAR SEKARANG/.test(html) && /QRIS PEMBAYARAN/.test(html) && !/KONFIRMASI SUDAH BAYAR/.test(html), "tanpa Midtrans: QRIS, tanpa tombol konfirmasi");
  });

  await test("50 Midtrans Signature Secret Key (sejak 28 Okt 2026): notifikasi bertanda tangan kunci ini diterima; rotasi; Server Key tetap untuk akun lama; tombol Cek status", async () => {
    process.env.MIDTRANS_SERVER_KEY = KUNCI_MT;
    process.env.MIDTRANS_SIGNATURE_KEY = "sig-baru-123456789";
    const E = dunia();
    let r = await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    const oid = r.json.orderId;
    eq((await E.panggil("midtrans", { body: notif({ order_id: oid, gross_amount: "25000.00", kunci: "kunci-salah-xxxx" }), tanpaHeader: true })).statusCode, 403);
    r = await E.panggil("midtrans", { body: notif({ order_id: oid, gross_amount: "25000.00", kunci: "sig-baru-123456789" }), tanpaHeader: true });
    eq(r.statusCode, 200, r.body); eq(r.json.pesan, "Lunas"); eq(E.sheet("bill", "Midtrans_Order").rows[1][10], "LUNAS");
    process.env.MIDTRANS_SIGNATURE_KEY = "sig-baru-123456789, sig-lama-987654321";
    r = await E.panggil("bayar", { body: { id: "EL0024", durasi: 1, metode: "qris" } });
    r = await E.panggil("midtrans", { body: notif({ order_id: r.json.orderId, gross_amount: "45000.00", kunci: "sig-lama-987654321" }), tanpaHeader: true });
    eq(r.json.pesan, "Lunas", "kunci lama saat rotasi tetap diterima");
    r = await E.panggil("bayar", { body: { id: "EL019", durasi: 1, metode: "qris" } });
    r = await E.panggil("midtrans", { body: notif({ order_id: r.json.orderId, gross_amount: "25000.00" }), tanpaHeader: true });
    eq(r.json.pesan, "Lunas", "akun lama: Server Key tetap diterima");
    // Cek status (notifikasi terlewat)
    r = await E.panggil("bayar", { body: { id: "EL0021", durasi: 3, metode: "qris" } });
    const oid2 = r.json.orderId;
    await E.masuk("admin@elc.test");
    let pg = (await E.panggil("admin")).json.pengaturan.midtrans;
    eq(pg.signature, true);
    r = await E.panggil("admin", { body: { aksi: "cek_midtrans", orderId: oid2 } });
    eq(r.statusCode, 200, r.body); ok(/belum dibayar/.test(r.json.pesan), r.json.pesan);
    eq(E.midtransCek[0].url, "https://api.sandbox.midtrans.com/v2/" + oid2 + "/status"); eq(E.midtransCek[0].auth, "Basic " + Buffer.from(KUNCI_MT + ":").toString("base64"));
    E.statusMidtrans = { [oid2]: { order_id: oid2, status_code: "200", transaction_status: "settlement", gross_amount: "75000.00", payment_type: "gopay", transaction_id: "trx-cek" } };
    const histAwal = E.sheet("bill", "Payment_History").rows.length;
    r = await E.panggil("admin", { body: { aksi: "cek_midtrans", orderId: oid2 } });
    eq(r.statusCode, 200, r.body); ok(/settlement\. Lunas/.test(r.json.pesan), r.json.pesan);
    eq(E.sheet("bill", "Payment_History").rows.length, histAwal + 1); ok(/E-Receipt/.test(E.email[E.email.length - 1].subject));
    r = await E.panggil("admin", { body: { aksi: "cek_midtrans", orderId: oid2 } });
    eq(E.sheet("bill", "Payment_History").rows.length, histAwal + 1, "cek ulang tidak dobel");
    eq((await E.panggil("admin", { body: { aksi: "cek_midtrans", orderId: "x/../y" } })).statusCode, 400);
    delete process.env.MIDTRANS_SIGNATURE_KEY;
    pg = (await E.panggil("admin")).json.pengaturan.midtrans;
    eq(pg.signature, false, "peringatan tampil bila belum diisi");
    delete process.env.MIDTRANS_SERVER_KEY;
  });

  await test("51 Tekan Bayar lagi saat link lama sudah dibayar (notifikasi terlewat): diproses & tidak membuka link lunas; kedaluwarsa -> order baru", async () => {
    process.env.MIDTRANS_SERVER_KEY = KUNCI_MT;
    const E = dunia();
    let r = await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    const oid = r.json.orderId;
    eq(E.midtrans.length, 1);
    r = await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    eq(r.json.orderId, oid, "belum dibayar -> link lama dipakai"); eq(E.midtrans.length, 1);
    E.statusMidtrans = { [oid]: { order_id: oid, status_code: "200", transaction_status: "settlement", gross_amount: "25000.00", payment_type: "gopay", transaction_id: "trx-x" } };
    const hist = E.sheet("bill", "Payment_History").rows.length;
    r = await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    eq(r.statusCode, 200, r.body); eq(r.json.sudahLunas, true); ok(!r.json.redirect_url, "tidak membuka link yang sudah dibayar");
    eq(E.midtrans.length, 1, "tidak membuat order baru"); eq(E.sheet("bill", "Payment_History").rows.length, hist + 1);
    eq(E.sheet("bill", "Midtrans_Order").rows[1][10], "LUNAS"); ok(/E-Receipt/.test(E.email[E.email.length - 1].subject));
    r = await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    ok(r.json.redirect_url && r.json.orderId !== oid, "setelah lunas, bayar lagi = order baru (perpanjang bulan berikutnya)"); eq(E.midtrans.length, 2);
    const oid2 = r.json.orderId;
    E.statusMidtrans[oid2] = { order_id: oid2, status_code: "407", transaction_status: "expire", gross_amount: "25000.00", payment_type: "qris" };
    r = await E.panggil("bayar", { body: { id: "EL018", durasi: 1, metode: "qris" } });
    ok(r.json.orderId !== oid2, "kedaluwarsa -> order baru"); eq(E.midtrans.length, 3);
    eq(E.sheet("bill", "Midtrans_Order").rows[2][10], "KEDALUWARSA");
    delete process.env.MIDTRANS_SERVER_KEY;
  });

  await test("52 Cocokkan nominal (kode unik): 135.024 -> EL0024 3 bulan; pendaftar; tidak cocok; verifikasi dari hasil", async () => {
    const Q = require(ROOT + "/lib/qris");
    const E = dunia({ kodeUnik: "Ya" });
    await E.masuk("admin@elc.test");
    let r = await E.panggil("admin", { body: { aksi: "cari_nominal", nominal: "Rp135.024" } });
    eq(r.statusCode, 200, r.body); eq(r.json.hasil.length, 1);
    const h = r.json.hasil[0];
    eq(h.tipe, "pelanggan"); eq(h.id, "EL0024"); eq(h.durasi, 3); eq(h.kode, 24); eq(h.sampai, "25/02/2027");
    const kReg = Q.kodeUnik("ELREG-20261128090000");
    r = await E.panggil("admin", { body: { aksi: "cari_nominal", nominal: String(52000 + kReg) } });
    eq(r.json.hasil.length, 1); eq(r.json.hasil[0].tipe, "pendaftar"); eq(r.json.hasil[0].id, "ELREG-20261128090000");
    r = await E.panggil("admin", { body: { aksi: "cari_nominal", nominal: "45000" } });
    ok(r.json.hasil.some((x) => x.id === "EL0024" && x.durasi === 1 && x.tanpaKode && x.kode === 0), "tanpa kode unik tetap muncul, ditandai");
    r = await E.panggil("admin", { body: { aksi: "cari_nominal", nominal: "45001" } });
    eq(r.json.hasil.length, 0); ok(/Nominal diterima/.test(r.json.pesan));
    eq((await E.panggil("admin", { body: { aksi: "cari_nominal", nominal: "abc" } })).statusCode, 400);
    const histAwal = E.sheet("bill", "Payment_History").rows.length;
    r = await E.panggil("admin", { body: { aksi: "verifikasi_manual", baris: h.baris, id: h.id, durasi: h.durasi, catatan: "Cocok nominal 135024", aktifkan: false } });
    eq(r.statusCode, 200, r.body); eq(E.sheet("bill", "Payment_History").rows.length, histAwal + 1);
    eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 2, 7))), "25/02/2027"); ok(/E-Receipt/.test(E.email[E.email.length - 1].subject));
    const E2 = dunia();
    await E2.masuk("admin@elc.test");
    r = await E2.panggil("admin", { body: { aksi: "cari_nominal", nominal: "45000" } });
    ok(r.json.hasil.some((x) => x.id === "EL0024" && x.durasi === 1), "kode unik mati: cocok dengan harga saja");
  });

  await test("53 Waiting list: penuh -> antre gratis, Telegram n/kuota & 🎉; Buka Grup Baru (slot +kuota, tagihan, slot dipesan); slot kosong -> 🔔 & tawarkan", async () => {
    const E = dunia({ kodeUnik: "Ya" });
    const harga = E.sheet("onb", "Paket_Pricing").rows;
    const iAM = harga.findIndex((r) => r[0] === "Apple Music");
    harga[iAM][4] = 50;
    const s0 = (await E.panggil("paket")).json.paket.find((p) => p.paket === "Apple Music");
    const terpakai = 50 - s0.sisa;
    harga[iAM][4] = terpakai; harga[iAM][10] = 2; // penuh, kuota grup 2
    let pk = (await E.panggil("paket")).json.paket.find((p) => p.paket === "Apple Music");
    eq(pk.sisa, 0); eq(pk.penuh, true); eq(pk.kuota, 2); eq(pk.antre, 0);
    let r = await E.panggil("daftar", { body: { nama: "Ani", email: "ani@mail.test", wa: "081111111111", paket: ["Apple Music"] } });
    eq(r.statusCode, 400); ok(/waiting list/i.test(r.json.error), r.json.error);
    r = await E.panggil("daftar", { body: { nama: "Ani", email: "ani@mail.test", wa: "081111111111", paket: ["Apple Music"], tunggu: true } });
    eq(r.statusCode, 200, r.body); eq(r.json.antre, true); eq(r.json.urutan, 1); eq(r.json.kuota, 2);
    const idAni = r.json.regId;
    let baris = E.sheet("onb", "Onboarding_Master").rows.find((x) => x[0] === idAni);
    eq(baris[5], "Waiting List"); eq(baris[4], "Apple Music");
    ok(/Waiting List Apple Music/.test(E.email[E.email.length - 1].subject)); ok(/Belum perlu membayar|belum perlu membayar/.test(E.email[E.email.length - 1].html));
    ok(/^🕒 Waiting list Apple Music: 1\/2 orang/.test(E.telegram.slice(-1)[0].text), E.telegram.slice(-1)[0].text);
    eq((await E.panggil("daftar", { body: { nama: "Ani", email: "ani@mail.test", wa: "081111111111", paket: ["Apple Music"], tunggu: true } })).statusCode, 409, "email sama tidak dobel");
    r = await E.panggil("daftar", { body: { nama: "Bayu", email: "bayu@mail.test", wa: "082222222222", paket: ["Apple Music"], tunggu: true } });
    eq(r.json.urutan, 2);
    ok(/^🎉 Waiting list Apple Music sudah 2\/2 orang!/.test(E.telegram.slice(-1)[0].text), E.telegram.slice(-1)[0].text);
    r = await E.panggil("daftar", { body: { nama: "Citra", email: "citra@mail.test", wa: "083333333333", paket: ["Apple Music"], tunggu: true } });
    eq(r.json.urutan, 3); const idCitra = r.json.regId;
    pk = (await E.panggil("paket")).json.paket.find((p) => p.paket === "Apple Music");
    eq(pk.antre, 3); eq(pk.sisa, 0, "antrean tidak memakan slot");
    r = await E.panggil("konfirmasi", { query: { id: idAni } });
    eq(r.json.status, "Waiting List"); eq(r.json.urutan, 1); eq(r.json.qris, "", "belum ada QR untuk yang antre");
    // tunggu=1 tapi ternyata ada slot -> daftar biasa
    r = await E.panggil("daftar", { body: { nama: "Dodi", email: "dodi@mail.test", wa: "084444444444", paket: ["Spotify"], tunggu: true } });
    ok(!r.json.antre && r.json.qris, "slot tersedia -> pendaftaran biasa");

    await E.masuk("admin@elc.test");
    let j = (await E.panggil("admin")).json;
    eq(JSON.stringify(j.antrean.find((a) => a.paket === "Apple Music")), JSON.stringify({ paket: "Apple Music", antre: 3, kuota: 2, sisa: 0, kapasitas: terpakai }));
    ok(j.pendaftar.some((x) => x.id === idAni && x.status === "Waiting List"));
    eq((await E.panggil("admin", { body: { aksi: "tawarkan_antre", paket: "Apple Music" } })).statusCode, 400, "belum ada slot kosong");
    const nEmail = E.email.length;
    r = await E.panggil("admin", { body: { aksi: "buka_grup", paket: "Apple Music" } });
    eq(r.statusCode, 200, r.body); ok(/2 orang dikirimi tagihan/.test(r.json.pesan) && /Masih 1 orang di waiting list/.test(r.json.pesan), r.json.pesan);
    eq(E.sheet("onb", "Paket_Pricing").rows[iAM][4], terpakai + 2, "kapasitas +kuota");
    const om = E.sheet("onb", "Onboarding_Master").rows;
    const ani = om.find((x) => x[0] === idAni);
    eq(ani[5], "Pending"); ok(/^\[ANTREAN\] grup baru /.test(ani[8]), ani[8]);
    eq(om.find((x) => x[0] === idCitra)[5], "Waiting List", "urutan ke-3 tetap antre");
    eq(E.email.length, nEmail + 2); ok(E.email.slice(-2).every((m) => /Slot Apple Music siap/.test(m.subject) && /QRIS/.test(m.html)));
    ok(/^✅ Grup baru Apple Music dibuka \(2 orang\)/.test(E.telegram.slice(-1)[0].text));
    pk = (await E.panggil("paket")).json.paket.find((p) => p.paket === "Apple Music");
    eq(pk.sisa, 0, "slot grup baru dipesan untuk yang ditawari"); eq(pk.antre, 1);
    eq((await E.panggil("konfirmasi", { query: { id: idAni } })).json.status, "Pending");
    // slot kosong: EL018 (Apple Music) berhenti -> Telegram 🔔, lalu tawarkan ke Citra
    const nTg = E.telegram.length;
    r = await E.panggil("admin", { body: { aksi: "status", baris: 3, id: "EL018", status: "Inactive" } });
    eq(r.statusCode, 200, r.body);
    ok(E.telegram.slice(nTg).some((t) => /^🔔 Ada 1 slot kosong di Apple Music, sementara 1 orang di waiting list/.test(t.text)), JSON.stringify(E.telegram.slice(nTg).map((t) => t.text)));
    r = await E.panggil("admin", { body: { aksi: "tawarkan_antre", paket: "Apple Music" } });
    eq(r.statusCode, 200, r.body); ok(/Citra/.test(r.json.pesan));
    eq(E.sheet("onb", "Onboarding_Master").rows.find((x) => x[0] === idCitra)[5], "Pending");
    eq((await E.panggil("admin", { body: { aksi: "buka_grup", paket: "Apple Music" } })).statusCode, 400, "antrean kosong");
    // kuota bisa diatur dari form layanan
    r = await E.panggil("admin", { body: { aksi: "layanan", baris: iAM + 1, paket: "Apple Music", harga: "25000", slot: String(terpakai + 2), kuota: "6", template: {} } });
    eq(r.statusCode, 200, r.body); eq(E.sheet("onb", "Paket_Pricing").rows[iAM][10], 6);
    eq((await E.panggil("admin", { body: { aksi: "layanan", baris: iAM + 1, paket: "Apple Music", harga: "25000", kuota: "x", template: {} } })).statusCode, 400);
  });

  await test("54 Layanan: buka/tutup satu tombol; promo bulan pertama (harga daftar dicatat, iuran normal saat aktif, kedaluwarsa); ketentuan; validasi", async () => {
    const E = dunia({ kodeUnik: "Ya", qrisDinamis: "Ya" });
    await E.masuk("admin@elc.test");
    const iS = E.sheet("onb", "Paket_Pricing").rows.findIndex((r) => r[0] === "Spotify"), bS = iS + 1;
    let r = await E.panggil("admin", { body: { aksi: "layanan_status", baris: bS, paket: "Spotify", tutup: true } });
    eq(r.statusCode, 200, r.body); eq(E.sheet("onb", "Paket_Pricing").rows[iS][3], "Tutup");
    ok(!(await E.panggil("paket")).json.paket.some((p) => p.paket === "Spotify"), "tutup -> hilang dari Beranda");
    r = await E.panggil("admin", { body: { aksi: "layanan_status", baris: bS, paket: "Spotify", tutup: false } });
    eq(E.sheet("onb", "Paket_Pricing").rows[iS][3], "Buka"); ok(/dibuka kembali/.test(r.json.pesan));
    ok((await E.panggil("paket")).json.paket.some((p) => p.paket === "Spotify"));
    eq((await E.panggil("admin", { body: { aksi: "layanan_status", baris: bS, paket: "Netflix", tutup: true } })).statusCode, 409);
    // validasi
    const dasar = { aksi: "layanan", baris: bS, paket: "Spotify", harga: "25000", slot: "", template: {} };
    r = await E.panggil("admin", { body: Object.assign({}, dasar, { harga: "0" }) });
    eq(r.statusCode, 400); ok(/Harga promo/.test(r.json.error), r.json.error);
    eq((await E.panggil("admin", { body: Object.assign({}, dasar, { promo: "25000", promoSampai: "2026-12-31" }) })).statusCode, 400, "promo harus < normal");
    eq((await E.panggil("admin", { body: Object.assign({}, dasar, { promo: "500", promoSampai: "2026-12-31" }) })).statusCode, 400, "promo min 1000");
    eq((await E.panggil("admin", { body: Object.assign({}, dasar, { promo: "15000" }) })).statusCode, 400, "wajib tanggal");
    r = await E.panggil("admin", { body: Object.assign({}, dasar, { promo: "15.000", promoSampai: "2026-12-31", labelPromo: "Promo Tahun Baru",
      ketentuan: "Gunakan email yang belum pernah terdaftar di plan family lainnya kurang dari 1 tahun." }) });
    eq(r.statusCode, 200, r.body);
    const row = E.sheet("onb", "Paket_Pricing").rows[iS];
    eq(row[12], 15000); eq(D.tampil(D.parseTanggal(row[13])), "31/12/2026"); eq(E.fmt("onb", "Paket_Pricing", bS, 14), "dd/MM/yyyy"); eq(row[14], "Promo Tahun Baru");
    eq(E.sheet("onb", "Paket_Pricing").rows[0].slice(11, 15).join("|"), "Ketentuan|Harga Promo|Promo Sampai|Label Promo");
    let pk = (await E.panggil("paket")).json.paket.find((p) => p.paket === "Spotify");
    eq(pk.promoAktif, true); eq(pk.harga, 25000); eq(pk.hargaDaftar, 15000); eq(pk.labelPromo, "Promo Tahun Baru"); eq(pk.promoSampai, "31 Desember 2026");
    eq(pk.ketentuan.length, 1);
    eq((await E.panggil("admin")).json.layanan.find((l) => l.paket === "Spotify").promoSampaiKunci, "2026-12-31");
    // daftar dengan promo
    E.cookie = "";
    r = await E.panggil("daftar", { body: { nama: "Fani", email: "fani@mail.test", wa: "086666666666", paket: ["Spotify", "Netflix"] } });
    eq(r.statusCode, 200, r.body); eq(r.json.harga, 15000 + 52000);
    eq(JSON.stringify(r.json.rincian[0]), JSON.stringify({ paket: "Spotify", harga: 15000, normal: 25000, promo: true }));
    const regId = r.json.regId, k = r.json.kode;
    eq(r.json.qris, "https://www.elcastment.site/api/qris?n=" + (67000 + k), "QR = harga promo + kode");
    const om = E.sheet("onb", "Onboarding_Master").rows;
    eq(om.find((x) => x[0] === regId && x[4] === "Spotify")[10], 15000, "harga daftar dicatat"); eq(om.find((x) => x[0] === regId && x[4] === "Netflix")[10], 52000);
    eq((await E.panggil("konfirmasi", { query: { id: regId } })).json.harga, 67000);
    // promo berakhir: pendaftar yang sudah daftar tetap dengan harga promo
    setNow("2027-01-02T10:00:00+07:00");
    pk = (await E.panggil("paket")).json.paket.find((p) => p.paket === "Spotify");
    eq(pk.promoAktif, false); eq(pk.hargaDaftar, 25000);
    eq((await E.panggil("konfirmasi", { query: { id: regId } })).json.harga, 67000, "tagihan yang sudah dikirim tidak berubah");
    await E.masuk("admin@elc.test");
    r = await E.panggil("admin", { body: { aksi: "cari_nominal", nominal: String(67000 + k) } });
    eq(r.json.hasil.length, 1); eq(r.json.hasil[0].id, regId);
    const bSp = om.findIndex((x) => x[0] === regId && x[4] === "Spotify") + 1;
    r = await E.panggil("admin", { body: { aksi: "aktifkan", baris: bSp, regId, userId: "EL0030", paidUntil: "2027-01-25", detail: "https://www.spotify.com/id-id/family/join/invite/XYZ/" } });
    eq(r.statusCode, 200, r.body);
    const bm = E.sheet("bill", "Billing_Master").rows.find((x) => x[0] === "EL0030");
    eq(bm[5], 25000, "iuran bulanan normal");
    const h = E.sheet("bill", "Payment_History").rows.slice(-1)[0];
    eq(h[2], "EL0030"); eq(h[6], 15000, "bulan pertama tercatat harga promo");
  });

  await test("55 Bayar 4 bulan (kode unik & tanpa kode), nominal diterima di e-receipt, perpanjang manual + e-receipt", async () => {
    const E = dunia({ kodeUnik: "Ya" });
    await E.masuk("admin@elc.test");
    // 4 x 45.000 + kode 24 = 180.024
    let r = await E.panggil("admin", { body: { aksi: "cari_nominal", nominal: "180.024" } });
    eq(r.statusCode, 200, r.body);
    const h = r.json.hasil[0];
    eq(h.id, "EL0024"); eq(h.durasi, 4); eq(h.kode, 24); eq(!!h.tanpaKode, false); eq(h.sampai, "25/03/2027");
    r = await E.panggil("admin", { body: { aksi: "cari_nominal", nominal: "180000" } });
    ok(r.json.hasil.some((x) => x.id === "EL0024" && x.durasi === 4 && x.tanpaKode), "4 bulan tanpa kode");
    // admin lihat pilihan 1..12
    eq(JSON.stringify((await E.panggil("admin")).json.durasi), JSON.stringify([1,2,3,4,5,6,7,8,9,10,11,12]));
    // verifikasi 4 bulan dengan nominal diterima
    r = await E.panggil("admin", { body: { aksi: "verifikasi_manual", baris: h.baris, id: h.id, durasi: 4, nominal: 180024, catatan: "Cocok nominal 180024" } });
    eq(r.statusCode, 200, r.body);
    let hist = E.sheet("bill", "Payment_History").rows.slice(-1)[0];
    eq(hist[5], 4); eq(hist[6], 180024, "riwayat = nominal masuk");
    ok(/180\.024/.test(E.email[E.email.length - 1].html), "e-receipt menulis nominal masuk");
    eq(D.tampil(D.parseTanggal(E.sel("bill", "Billing_Master", 2, 7))), "25/03/2027");
    eq((await E.panggil("admin", { body: { aksi: "verifikasi_manual", baris: h.baris, id: h.id, durasi: 1, nominal: "500" } })).statusCode, 400);
    // perpanjang manual lewat Paid Until TANPA centang: tidak ada riwayat/e-receipt
    const nEmail = E.email.length, nHist = E.sheet("bill", "Payment_History").rows.length;
    r = await E.panggil("admin", { body: { aksi: "paiduntil", baris: h.baris, id: h.id, tanggal: "2027-04-25" } });
    eq(r.statusCode, 200, r.body); eq(E.email.length, nEmail); eq(E.sheet("bill", "Payment_History").rows.length, nHist);
    // dengan centang (tanggal sama = kirim e-receipt yang terlewat)
    r = await E.panggil("admin", { body: { aksi: "paiduntil", baris: h.baris, id: h.id, tanggal: "2027-04-25", catatBayar: true, durasi: 1, nominal: 45024 } });
    eq(r.statusCode, 200, r.body); ok(/E-receipt terkirim/.test(r.json.pesan), r.json.pesan);
    eq(E.email.length, nEmail + 1); ok(/E-Receipt/.test(E.email[E.email.length - 1].subject)); ok(/25\/04\/2027/.test(E.email[E.email.length - 1].html));
    hist = E.sheet("bill", "Payment_History").rows.slice(-1)[0];
    eq(hist[6], 45024); eq(D.tampil(D.parseTanggal(hist[7])), "25/04/2027");
    eq((await E.panggil("admin", { body: { aksi: "paiduntil", baris: h.baris, id: h.id, tanggal: "2027-04-25", catatBayar: true, durasi: 0 } })).statusCode, 400);
  });

  await test("56 Keuangan: bayar lebih awal masuk periode yang dibayar; mutasi tercatat", async () => {
    const K = require(ROOT + "/lib/keuangan");
    const S = (t) => D.dateKeSerial(D.parseTanggal(t));
    const hist = [["h"],
      [S("2026-12-01"), "INV-A", "EL002", "A", "Netflix", 1, 45000, S("2026-12-25")],   // bayar periode ini
      [S("2026-12-23"), "INV-B", "EL003", "B", "Netflix", 1, 45024, S("2027-01-25")],   // bayar lebih awal (periode 25 Des)
      [S("2026-12-23"), "INV-C", "EL009", "C", "YouTube", 4, 100009, S("2027-04-25")],  // 4 bulan, mulai 25 Des
      [S("2026-12-10"), "INV-D", "EL004", "D", "Spotify", 1, 25000, S("2026-12-25")],   // bayar telat periode lalu -> periode ini
      [S("2026-12-05"), "INV-E", "EL001", "Pemilik", "Netflix", 1, 45000, S("2027-01-25")]];
    const k = K.hitungKeuangan({ hist, pengeluaran: [], settings: { OwnerUserId: "EL001" }, now: new Date("2026-12-23T12:00:00+07:00") });
    eq(k.pendapatanBulanIni, 70000, "hanya periode 25 Nov–24 Des"); eq(k.transaksiBulanIni, 2);
    eq(k.lebihAwal, 145033); eq(k.transaksiLebihAwal, 2);
    eq(k.mutasi.length, 5); ok(k.mutasi.find((m) => m.id === "EL009").lebihAwal); ok(k.mutasi.find((m) => m.id === "EL001").pemilik);
    eq(k.mutasi.find((m) => m.id === "EL003").periode, "25 Des 2026");
    // setelah tanggal 25 masuk periode baru
    const k2 = K.hitungKeuangan({ hist, pengeluaran: [], settings: { OwnerUserId: "EL001" }, now: new Date("2026-12-26T12:00:00+07:00") });
    eq(k2.pendapatanBulanIni, 145033); eq(k2.lebihAwal, 0);
  });

  await test("57 /api/paket: link iklan Rinciarta dari Settings (hanya https)", async () => {
    let E = dunia();
    let r = await E.panggil("paket");
    eq(r.statusCode, 200); eq(r.json.iklan.rinciarta, ""); ok(Array.isArray(r.json.paket));
    const set = E.sheet("bill", "Settings").rows;
    set.push(["RinciartaURL", "https://rinciarta.example/app"]);
    eq((await E.panggil("paket")).json.iklan.rinciarta, "https://rinciarta.example/app");
    set[set.length - 1][1] = "javascript:alert(1)";
    eq((await E.panggil("paket")).json.iklan.rinciarta, "", "bukan https ditolak");
  });

  await test("58 Layanan bawaan iCloud+: dibuat sekali saat Admin dibuka, Pre-Order, tidak dobel/tidak dibuat ulang", async () => {
    const tanpaPenanda = (E) => { const st = E.sheet("onb", "Settings").rows; st.splice(st.findIndex((r) => r[0] === "LayananICloud"), 1); };
    let E = dunia(); tanpaPenanda(E);
    await E.masuk("admin@elc.test");
    eq((await E.panggil("admin")).statusCode, 200);
    let rows = E.sheet("onb", "Paket_Pricing").rows.filter((r) => /icloud/i.test(r[0]));
    eq(rows.length, 1); eq(rows[0][0], "iCloud+"); eq(rows[0][1], 35000); eq(rows[0][3], "Buka"); eq(rows[0][4], 0); eq(rows[0][10], 6); eq(rows[0][8], 199000);
    ok(/^data:image\/webp;base64,/.test(rows[0][5]), "logo tersimpan");
    ok(E.sheet("onb", "Template_Layanan").rows.some((r) => r[0] === "iCloud+" && /Family Sharing/.test(r[2])), "template email");
    ok(/Ditambahkan otomatis/.test((E.sheet("onb", "Settings").rows.find((r) => r[0] === "LayananICloud") || [])[1]), "penanda");
    const pk = (await E.panggil("paket")).json.paket.find((x) => x.paket === "iCloud+");
    eq(pk.kapasitas, 0); eq(pk.kuota, 6); ok(pk.logo && pk.fitur.length === 8 && pk.ketentuan.length === 7);
    ok(pk.fitur.some((f) => /Apple TV/.test(f)) && pk.fitur.some((f) => /Arcade/.test(f)) && pk.ketentuan.some((k) => /bukan seluruh katalog/.test(k)), "fitur hiburan");
    // baris versi pertama (dibuat sebelum fitur hiburan) diperbarui sekali
    const st = E.sheet("onb", "Settings").rows.find((r) => r[0] === "LayananICloud"); st[1] = "Ditambahkan otomatis 23/12/2026";
    const rI = E.sheet("onb", "Paket_Pricing").rows.find((r) => r[0] === "iCloud+");
    rI[6] = "2 TB dipakai bersama hingga 6 orang (Family Sharing)\nBatas wajar ±330 GB per orang\nApple ID sendiri, foto & file tetap privat\nBackup iPhone, iCloud Foto & iCloud Drive\nTermasuk Private Relay & Hide My Email";
    await E.panggil("admin");
    ok(/Apple TV/.test(rI[6]) && /v2/.test(st[1]), "diperbarui ke v2");
    rI[6] = "Isian admin sendiri"; st[1] = "Ditambahkan otomatis 23/12/2026";
    await E.panggil("admin");
    eq(rI[6], "Isian admin sendiri", "isian admin tidak ditimpa");
    await E.panggil("admin"); await E.panggil("admin");
    eq(E.sheet("onb", "Paket_Pricing").rows.filter((r) => /icloud/i.test(r[0])).length, 1, "tidak dobel");
    // dihapus admin -> tidak dibuat ulang
    const pr = E.sheet("onb", "Paket_Pricing").rows; pr.splice(pr.findIndex((r) => r[0] === "iCloud+"), 1);
    await E.panggil("admin");
    eq(E.sheet("onb", "Paket_Pricing").rows.filter((r) => /icloud/i.test(r[0])).length, 0, "tidak dibuat ulang");
    // sudah ada layanan iCloud dengan nama lain -> tidak menambah
    E = dunia(); tanpaPenanda(E); await E.masuk("admin@elc.test");
    E.sheet("onb", "Paket_Pricing").rows.push(["iCloud", 35000, "", "Tutup", 0]);
    await E.panggil("admin");
    eq(E.sheet("onb", "Paket_Pricing").rows.filter((r) => /icloud/i.test(r[0])).length, 1);
    ok(/Sudah ada/.test(E.sheet("onb", "Settings").rows.find((r) => r[0] === "LayananICloud")[1]));
  });

  await test("59 Email: logo & QRIS bernominal ditempel inline (cid), tidak bergantung SITE_URL", async () => {
    const E = dunia({ kodeUnik: "Ya", qrisDinamis: "Ya" });
    E.sheet("bill", "Settings").rows.push(["QrisDinamis", "Ya"]);
    const r = await E.panggil("daftar", { body: { nama: "Budi Santoso", email: "budi@mail.test", wa: "081234567890", paket: "Spotify" } });
    eq(r.statusCode, 200, r.body);
    const m = E.email.find((x) => x.to === "budi@mail.test");
    ok(m, "email terkirim");
    ok(!/src="https?:\/\/[^"]*\/assets\/img\/logo-elcastment/.test(m.htmlKirim), "logo tidak lagi dari URL");
    ok(/src="cid:elc\d+@elcastment"/.test(m.htmlKirim), "memakai cid");
    const lamp = m.attachments || [];
    ok(lamp.some((a) => a.filename === "logo-elcastment.png" && a.content.length > 1000), "logo terlampir");
    const q = lamp.find((a) => /^qris(-\d+)?\.png$/.test(a.filename));
    ok(q && q.content.slice(1, 4).toString() === "PNG", "QRIS terlampir sebagai PNG");
    lamp.forEach((a) => ok(m.htmlKirim.includes("cid:" + a.cid), "setiap lampiran dipakai di HTML"));
    // tempelGambar langsung: nominal ikut nama file, URL asing dibiarkan
    const M = require(ROOT + "/lib/mail");
    const g = await M.tempelGambar('<img src="https://salah.contoh/api/qris?n=35085"><img src="https://lain.test/x.png">');
    eq(g.lampiran.length, 1); eq(g.lampiran[0].filename, "qris-35085.png"); ok(/src="https:\/\/lain\.test\/x\.png"/.test(g.html));
    // SITE_URL tanpa https / dengan garis miring dirapikan
    const C = require(ROOT + "/lib/config"), lama = process.env.SITE_URL;
    process.env.SITE_URL = " www.elcastment.site/ "; eq(C.siteUrl(), "https://www.elcastment.site");
    process.env.SITE_URL = '"https://Elcastment.site/daftar"'; eq(C.siteUrl(), "https://elcastment.site");
    process.env.SITE_URL = "https://elcastment.vercel.app"; eq(C.siteUrl(), "https://www.elcastment.site", "alamat lama diganti domain utama");
    process.env.SITE_URL = ""; eq(C.siteUrl(), "https://www.elcastment.site", "kosong = domain utama");
    // vercel.json: alamat lama dialihkan ke domain baru, kecuali /api (webhook & GAS tetap jalan)
    const vj = JSON.parse(require("fs").readFileSync(ROOT + "/vercel.json", "utf8"));
    const rd = (vj.redirects || []).find((x) => (x.has || []).some((h) => h.value === "elcastment.vercel.app"));
    ok(rd && rd.destination === "https://www.elcastment.site/$1" && /\(\?!api\//.test(rd.source), "redirect alamat lama");
    process.env.SITE_URL = lama;
  });

  await test("60 Ubah layanan pelanggan (tambah/kurangi, iuran otomatis, slot penuh) & tolak pendaftaran (banyak, ganda, tanpa email)", async () => {
    const E = dunia();
    await E.masuk("admin@elc.test");
    let d = (await E.panggil("admin")).json;
    let p = d.pelanggan.find((x) => x.id === "EL0024");
    eq(JSON.stringify(p.layanan), JSON.stringify(["YouTube"]));
    // tambah Spotify: iuran otomatis 45.000 + 25.000
    let r = await E.panggil("admin", { body: { aksi: "ubah_layanan", baris: p.baris, id: p.id, layanan: ["YouTube", "Spotify"] } });
    eq(r.statusCode, 200, r.body); ok(/\+ Spotify/.test(r.json.pesan), r.json.pesan);
    const row = E.sheet("bill", "Billing_Master").rows[p.baris - 1];
    eq(row[4], "YouTube, Spotify"); eq(row[5], 70000); eq(D.tampil(D.parseTanggal(row[6])), "25/11/2026", "Paid Until tetap");
    ok(E.telegram.some((t) => /UBAH LAYANAN/.test(t.text)));
    // kurangi YouTube, iuran diisi manual
    r = await E.panggil("admin", { body: { aksi: "ubah_layanan", baris: p.baris, id: p.id, layanan: ["Spotify"], harga: "24.000" } });
    eq(r.statusCode, 200, r.body); eq(row[4], "Spotify"); eq(row[5], 24000); ok(/− YouTube/.test(r.json.pesan));
    // kosong ditolak, layanan tak dikenal ditolak, Inactive ditolak
    eq((await E.panggil("admin", { body: { aksi: "ubah_layanan", baris: p.baris, id: p.id, layanan: [] } })).statusCode, 400);
    eq((await E.panggil("admin", { body: { aksi: "ubah_layanan", baris: p.baris, id: p.id, layanan: ["Disney"] } })).statusCode, 400);
    const pi = d.pelanggan.find((x) => x.id === "EL020");
    eq((await E.panggil("admin", { body: { aksi: "ubah_layanan", baris: pi.baris, id: pi.id, layanan: ["Netflix"] } })).statusCode, 409);
    // slot penuh: Netflix slot 1 sudah terisi -> tolak, kecuali paksa
    const pr = E.sheet("onb", "Paket_Pricing").rows; pr[0][4] = "Slot"; pr.find((x) => x[0] === "Netflix")[4] = 0;
    r = await E.panggil("admin", { body: { aksi: "ubah_layanan", baris: p.baris, id: p.id, layanan: ["Spotify", "Netflix"] } });
    eq(r.statusCode, 409); ok(/penuh/.test(r.json.error));
    r = await E.panggil("admin", { body: { aksi: "ubah_layanan", baris: p.baris, id: p.id, layanan: ["Spotify", "Netflix"], paksa: true } });
    eq(r.statusCode, 200, r.body); eq(row[4], "Spotify, Netflix"); eq(row[5], 77000);

    // ---- tolak pendaftaran
    const om = E.sheet("onb", "Onboarding_Master").rows;
    om.push(["ELREG-20261128090500", "Sari", "sari@mail.test", "081200000000", "Netflix", "Pending", "", ser(2026, 11, 28), "", ""]);
    d = (await E.panggil("admin")).json;
    const sari = d.pendaftar.filter((x) => x.email === "sari@mail.test");
    eq(sari.length, 2); eq(sari.filter((x) => x.ganda).length, 1, "satu ditandai ganda");
    eq(sari.find((x) => x.ganda).id, "ELREG-20261128090000", "yang lama = ganda");
    const nEmail = E.email.length;
    const target = [d.pendaftar.find((x) => x.ganda), d.pendaftar.find((x) => x.id === "ELREG-20261110181640")];
    r = await E.panggil("admin", { body: { aksi: "tolak_pendaftar", item: target.map((x) => ({ baris: x.baris, regId: x.id })), alasan: "Uji coba" } });
    eq(r.statusCode, 200, r.body); ok(/2 pendaftaran ditolak/.test(r.json.pesan), r.json.pesan);
    eq(E.email.length, nEmail, "tanpa email");
    eq(om[1][5], "Batal"); ok(/Ditolak: Uji coba/.test(om[1][9]), "alasan di log");
    d = (await E.panggil("admin")).json;
    ok(!d.pendaftar.some((x) => target.some((t) => t.id === x.id)), "hilang dari daftar");
    // yang sudah Approved tidak bisa ditolak; data berubah -> 409
    eq((await E.panggil("admin", { body: { aksi: "tolak_pendaftar", item: [{ baris: 4, regId: "EL0099" }] } })).statusCode, 409);
    eq((await E.panggil("admin", { body: { aksi: "tolak_pendaftar", item: [{ baris: 2, regId: "ELREG-SALAH" }] } })).statusCode, 409);
    eq((await E.panggil("admin", { body: { aksi: "tolak_pendaftar", item: [] } })).statusCode, 400);
  });

  await test("26 Logout menghapus cookie", async () => {
    const E = dunia();
    await E.masuk("rio@mail.test");
    const r = await E.panggil("auth", { body: { aksi: "keluar" } });
    ok(/Max-Age=0/.test(r.headers["set-cookie"]));
    eq((await E.panggil("akun")).statusCode, 401);
  });

  let lulus = 0;
  hasil.forEach((r) => { console.log((r[0] ? "PASS " : "FAIL ") + r[1]); if (!r[0]) console.log("     " + r[2].split("\n").slice(0, 4).join("\n     ")); else lulus++; });
  console.log("\n" + lulus + "/" + hasil.length + " lulus");
  process.exitCode = lulus === hasil.length ? 0 : 1;
})();
