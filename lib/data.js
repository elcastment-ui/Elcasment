// Logika bisnis Elcastment di atas Google Sheets. Struktur kolom sama dengan Apps Script.
const crypto = require("crypto");
const S = require("./sheets");
const D = require("./dates");
const cfg = require("./config");
const { render } = require("./render");
const { kirimEmail, emailValid } = require("./mail");
const { kirimTelegram } = require("./telegram");
const { UserError } = require("./http");
const { hashKode } = require("./session");
const K = require("./keuangan");
const Q = require("./qris");
const M = require("./midtrans");

const B = { MASTER: "Billing_Master", KONF: "Billing_Confirmation", HIST: "Payment_History", SET: "Settings", LOGIN: "Web_Login", LOG: "Web_Log" };
const O = { MASTER: "Onboarding_Master", HARGA: "Paket_Pricing", TPL: "Template_Layanan", SET: "Settings" };
// Kolom Billing_Master (sama dengan code.gs V3)
const CB = { ID: 1, NAMA: 2, EMAIL: 3, D: 4, PAKET: 5, HARGA: 6, PAID: 7, STATUS: 8, FREEZE: 9, INV: 10, TAGIHAN: 11, GOODBYE: 12, SUSPEND: 13 };
// Kolom Onboarding_Master (sama dengan Kode.gs onboarding V2)
const CO = { ID: 1, NAMA: 2, EMAIL: 3, WA: 4, PAKET: 5, STATUS: 6, DETAIL: 7, TGL: 8, INFO: 9, LOG: 10, HARGA_DAFTAR: 11 };
const DURASI = [1, 3, 6, 9, 12];
/** Admin boleh memverifikasi durasi berapa pun 1–12 bulan (mis. pelanggan bayar 4 bulan sekaligus). */
const DURASI_ADMIN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const NAMA_BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const PLACEHOLDER = /\[ISI[^\]]*\]/i;
const TPL_HEADER = ["Paket", "Subjek Email", "Kalimat Pembuka", "Label Detail", "Tampilkan Tombol (Ya/Tidak)", "Teks Tombol", "Label Info Tambahan", "Isi Info Tambahan", "Langkah (satu per baris)", "Catatan Penting"];

const str = (v) => String(v === undefined || v === null ? "" : v).trim();
const sel = (row, c) => (row && row[c - 1] !== undefined ? row[c - 1] : "");
const samaId = (a, b) => str(a).toUpperCase() === str(b).toUpperCase();
const isUrl = (s) => /^https?:\/\/\S+$/i.test(str(s));
const namaDepan = (n) => str(n).split(/\s+/)[0] || "Pelanggan";

function settingsDari(rows) {
  const s = {};
  (rows || []).forEach((r) => { if (r[0]) s[str(r[0])] = r[1]; });
  return s;
}

// ---------------------------------------------------------------- membaca data
async function bacaBilling() {
  const id = cfg.sheetBilling();
  const r = await S.bacaSheets(id, [B.MASTER, B.KONF, B.HIST, B.SET, K.SHEET, ORDER]);
  if (!r[B.MASTER]) throw new Error("Sheet Billing_Master tidak ditemukan di spreadsheet billing.");
  return { id, master: r[B.MASTER], konf: r[B.KONF] || [], hist: r[B.HIST] || [], settings: settingsDari(r[B.SET]), settingsRows: r[B.SET],
           pengeluaranRows: r[K.SHEET], pengeluaran: K.bacaPengeluaran(r[K.SHEET]), orderRows: r[ORDER] || [] };
}

async function bacaOnboarding() {
  const id = cfg.sheetOnboarding();
  const r = await S.bacaSheets(id, [O.MASTER, O.HARGA, O.TPL, O.SET]);
  if (!r[O.MASTER] || !r[O.HARGA]) throw new Error("Sheet Onboarding_Master / Paket_Pricing tidak ditemukan di spreadsheet onboarding.");
  return { id, master: r[O.MASTER], harga: r[O.HARGA], tpl: r[O.TPL] || [], adaTpl: !!r[O.TPL], settings: settingsDari(r[O.SET]), settingsRows: r[O.SET] };
}

function pelangganDari(row, i) {
  const paid = D.parseTanggal(sel(row, CB.PAID));
  const freeze = D.parseTanggal(sel(row, CB.FREEZE));
  return {
    baris: i + 1, id: str(sel(row, CB.ID)), nama: str(sel(row, CB.NAMA)), email: str(sel(row, CB.EMAIL)).toLowerCase(),
    paket: str(sel(row, CB.PAKET)), harga: Number(sel(row, CB.HARGA)) || 0, paidUntil: paid, paidKey: paid ? D.kunci(paid) : "",
    status: str(sel(row, CB.STATUS)), freeze, invoice: str(sel(row, CB.INV)), goodbye: sel(row, CB.GOODBYE), suspendLog: str(sel(row, CB.SUSPEND))
  };
}

function pendaftarDari(row, i) {
  const tgl = D.parseTanggal(sel(row, CO.TGL));
  return {
    baris: i + 1, id: str(sel(row, CO.ID)), nama: str(sel(row, CO.NAMA)), email: str(sel(row, CO.EMAIL)).toLowerCase(),
    wa: str(sel(row, CO.WA)), paket: str(sel(row, CO.PAKET)), status: str(sel(row, CO.STATUS)), detail: str(sel(row, CO.DETAIL)),
    tanggal: tgl ? D.tampilJam(tgl) : str(sel(row, CO.TGL)), info: str(sel(row, CO.INFO)), log: str(sel(row, CO.LOG)),
    hargaDaftar: Number(sel(row, CO.HARGA_DAFTAR)) || 0
  };
}

// Paket_Pricing: A Paket | B Harga | C QR | D Status | E Slot | F Logo | G Fitur (per baris) | H Warna | I Harga Resmi | J Nama Tampilan
const JUDUL_HARGA = ["Paket", "Harga", "QR", "Status", "Slot", "Logo", "Fitur", "Warna", "Harga Resmi", "Nama Tampilan", "Kuota Grup",
                     "Ketentuan", "Harga Promo", "Promo Sampai", "Label Promo"];
function semuaPaket(rows) {
  return (rows || []).map((r, i) => ({ baris: i + 1, r })).slice(1).filter((x) => str(x.r[0])).map((x) => {
    const slotMentah = str(x.r[4]);
    return { baris: x.baris, paket: str(x.r[0]), harga: Number(x.r[1]) || 0, qris: str(x.r[2]),
             tutup: /^tutup/i.test(str(x.r[3])), slot: slotMentah === "" ? null : Math.max(0, parseInt(slotMentah, 10) || 0),
             logo: logoAman(x.r[5]), fitur: str(x.r[6]).split(/\r?\n/).map((f) => f.trim()).filter(Boolean).slice(0, 8),
             warna: /^#[0-9a-f]{6}$/i.test(str(x.r[7])) ? str(x.r[7]) : "", resmi: Number(x.r[8]) || 0, judul: str(x.r[9]), kuota: Math.max(0, parseInt(x.r[10], 10) || 0),
             ketentuan: str(x.r[11]).split(/\r?\n/).map((f) => f.trim()).filter(Boolean).slice(0, 8),
             promo: Number(x.r[12]) || 0, promoSampai: D.parseTanggal(x.r[13]), labelPromo: str(x.r[14]) };
  }).map((p) => {
    // Promo hanya untuk tagihan pendaftaran (bulan pertama). Aktif bila 1.000 ≤ promo < harga dan belum lewat tanggalnya.
    p.promoAktif = p.promo >= 1000 && p.promo < p.harga && (!p.promoSampai || D.kunci(p.promoSampai) >= D.kunci(new Date()));
    p.hargaDaftar = p.promoAktif ? p.promo : p.harga;
    p.promoSampaiKunci = p.promoSampai ? D.kunci(p.promoSampai) : "";
    return p;
  });
}
/** Harga yang ditagihkan ke pendaftar: yang tercatat saat daftar (kolom K), atau harga daftar saat ini. */
function hargaPendaftar(hp, r) {
  if (r.hargaDaftar > 0) return r.hargaDaftar;
  const p = hp.find((h) => h.paket.toLowerCase() === str(r.paket).toLowerCase());
  return p ? p.hargaDaftar : 0;
}
/** Logo layanan: gambar kecil tersimpan di sel (data:image/...;base64) atau link https (bukan Google Drive). */
function logoAman(v) {
  const t = str(v);
  if (/^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(t) && t.length <= 45000) return t;
  if (/^https:\/\/[^\s"'<>]+$/.test(t) && !linkDrive(t)) return t;
  return "";
}
function daftarPaket(rows) {
  return semuaPaket(rows).filter((p) => p.harga > 0);
}

const normal = (t) => " " + str(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
/** Layanan di dalam teks paket gabungan, mis. "Netflix, Spotify, & Youtube" -> ["Netflix", "Spotify", "YouTube"]. */
function layananDalam(teks, namaLayanan) {
  const t = normal(teks);
  const hasil = namaLayanan.filter((n) => t.indexOf(normal(n)) >= 0);
  return hasil.length ? hasil : (str(teks) ? [str(teks)] : []);
}

/**
 * Slot per layanan. Kolom E Paket_Pricing = kapasitas (jumlah anggota maksimal).
 * Terisi = pelanggan Active/Suspend yang memakai layanan itu (paket gabungan dihitung per layanan)
 *          + pendaftar yang sudah konfirmasi bayar tapi belum diaktifkan.
 */
// Waiting list: status di Onboarding_Master, dan penanda di kolom I untuk pendaftar yang sudah ditawari slot dari antrean.
const WAITING = "Waiting List";
const PENANDA_ANTRE = /^\[ANTREAN\]/;
function hitungSlot(bl, ob) {
  const paket = semuaPaket(ob.harga);
  const nama = paket.map((p) => p.paket);
  const aktif = {}, terisi = {}, menunggu = {};
  bl.master.slice(1).forEach((r) => {
    const st = str(r[CB.STATUS - 1]);
    if (!str(r[0]) || (st !== "Active" && st !== "Suspend")) return;
    layananDalam(r[CB.PAKET - 1], nama).forEach((n) => {
      terisi[n] = (terisi[n] || 0) + 1;
      if (st === "Active") aktif[n] = (aktif[n] || 0) + 1;
    });
  });
  const antre = {};
  ob.master.slice(1).forEach((r) => {
    const st = str(r[CO.STATUS - 1]);
    const dipesan = st === "Payment Confirmed" || (st === "Pending" && PENANDA_ANTRE.test(str(r[CO.INFO - 1])));
    if (st === WAITING) layananDalam(r[CO.PAKET - 1], nama).forEach((n) => { antre[n] = (antre[n] || 0) + 1; });
    if (!dipesan) return;
    layananDalam(r[CO.PAKET - 1], nama).forEach((n) => { menunggu[n] = (menunggu[n] || 0) + 1; });
  });
  const per = {};
  paket.forEach((p) => {
    const t = terisi[p.paket] || 0, m = menunggu[p.paket] || 0;
    per[p.paket] = { kapasitas: p.slot, terisi: t, menunggu: m, aktif: aktif[p.paket] || 0, sisa: p.slot === null ? null : Math.max(0, p.slot - t - m),
                     antre: antre[p.paket] || 0, kuota: p.kuota || p.slot || 0 };
  });
  return { per, aktif };
}

/** Template_Layanan -> objek per paket (aturan sama dengan Kode.gs onboarding V2). */
function templateLayanan(rows, paket) {
  const kunciPaket = str(paket).toLowerCase();
  for (let i = 1; i < (rows || []).length; i++) {
    const r = rows[i];
    if (str(r[0]).toLowerCase() !== kunciPaket) continue;
    return {
      paket: str(r[0]), subjek: str(r[1]), pembuka: str(r[2]), labelDetail: str(r[3]) || "Link/Akun",
      tombol: /^(ya|y|yes|true)$/i.test(str(r[4])) || r[4] === true, teksTombol: str(r[5]) || "GABUNG SEKARANG",
      infoLabel: str(r[6]) || "Info Tambahan", infoIsi: str(r[7]),
      langkah: str(r[8]).split(/\r?\n/).map((x) => x.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean),
      catatan: str(r[9])
    };
  }
  return null;
}

const situs = () => cfg.siteUrl() || "https://elcastment.vercel.app";

/**
 * Link gambar Google Drive "lh3.googleusercontent.com/u/0/d/ID" hanya tampil bagi pemilik akun yang sedang login.
 * Ubah ke bentuk publik "lh3.googleusercontent.com/d/ID" (file Drive harus dibagikan "Siapa saja yang memiliki link").
 */
function gambarPublik(url) {
  const s = str(url);
  let m = /^https?:\/\/lh3\.googleusercontent\.com\/u\/\d+\/d\/([\w-]+)/.exec(s);
  if (!m) m = /^https?:\/\/drive\.google\.com\/file\/d\/([\w-]+)/.exec(s);
  if (!m) m = /^https?:\/\/drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([\w-]+)/.exec(s);
  return m ? "https://lh3.googleusercontent.com/d/" + m[1] : s;
}
// Logo email selalu dari web sendiri (PNG, aman untuk semua aplikasi email).
const logo = () => situs() + "/assets/img/logo-elcastment.png";
// QRIS: kolom C Paket_Pricing -> Settings QrisURL -> /assets/img/qris.png di web.
// Link Google Drive dilewati: sering tidak bisa dibuka pelanggan (file tidak dibagikan publik).
const linkDrive = (u) => /googleusercontent\.com|drive\.google\.com/i.test(u);
const qrisDari = (...calon) => calon.map(str).find((u) => u && !linkDrive(u)) || situs() + "/assets/img/qris.png";
// ---------------------------------------------------------------- Midtrans (pembayaran otomatis)
const ORDER = "Midtrans_Order";
// A Order ID | B Waktu | C Tipe | D ID | E Nama | F Durasi | G Tagihan | H Biaya | I Total | J Metode | K Status | L Diproses | M Keterangan | N Link Bayar
const HEADER_ORDER = ["Order ID", "Waktu", "Tipe", "ID", "Nama", "Durasi", "Tagihan", "Biaya", "Total", "Metode", "Status", "Diproses", "Keterangan", "Link Bayar"];
const tidakYa = (v) => /^(tidak|no|off|0|false)$/i.test(str(v));
const midtransAktif = (settings) => M.siap() && !tidakYa(settings.Midtrans);
const biayaVA = (settings) => (str(settings.BiayaVA) !== "" ? K.angka(settings.BiayaVA) : 4440);
/** Variabel template email: tombol Bayar Sekarang (Midtrans) & tampil/tidaknya QRIS manual. */
const varBayarEmail = (settings, id) => { const b = infoBayar(settings); return { linkBayar: b.midtrans ? situs() + "/konfirmasi?id=" + encodeURIComponent(id) : "", tampilQris: b.qrisManual }; };
/** Info pembayaran untuk halaman: tombol Midtrans, biaya VA, dan apakah QRIS manual tetap ditampilkan. */
const infoBayar = (settings) => ({ midtrans: midtransAktif(settings), biayaVA: biayaVA(settings), qrisManual: !midtransAktif(settings) || !tidakYa(settings.QrisManual) });

/** Kode unik (rupiah) untuk ID ini, 0 bila dimatikan di Settings KodeUnik. */
const kodeDari = (settings, id) => (Q.kodeAktif(settings) ? Q.kodeUnik(id) : 0);
/** Baris Telegram: nominal yang harus muncul di notifikasi GoPay Merchant. */
const baris$ = (nominal, kode) => "\n💳 Cek GoPay Merchant: " + D.rupiah(nominal) + (kode ? " (kode unik " + kode + ")" : "");
/** QRIS dengan nominal terisi (/api/qris?n=...) bila QRIS dinamis aktif; selain itu gambar QRIS statis. */
const qrisNominal = (settings, nominal, ...cadangan) =>
  Q.aktif(settings) && Number(nominal) >= 1000 ? situs() + "/api/qris?n=" + Math.round(Number(nominal)) : qrisDari(...cadangan);

// ---------------------------------------------------------------- paket & pendaftaran
/** Status pembayaran publik (dibaca juga oleh GAS untuk email tagihan). Tidak berisi rahasia. */
async function statusBayar() {
  const bl = await bacaBilling();
  return infoBayar(bl.settings);
}

async function paketPublik() {
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const slot = hitungSlot(bl, ob).per;
  return daftarPaket(ob.harga).filter((p) => !p.tutup).map((p) => {
    const s = slot[p.paket];
    return { paket: p.paket, harga: p.harga, hargaTeks: D.rupiah(p.harga), kapasitas: s.kapasitas, sisa: s.sisa, penuh: s.sisa === 0,
             judul: p.judul, logo: p.logo, warna: p.warna, fitur: p.fitur, resmi: p.resmi, antre: s.antre, kuota: s.kuota, ketentuan: p.ketentuan,
             promoAktif: p.promoAktif, hargaDaftar: p.hargaDaftar, labelPromo: p.promoAktif ? p.labelPromo : "",
             promoSampai: p.promoAktif && p.promoSampai ? D.tampilTanggalPanjang(p.promoSampai) : "" };
  });
}

/** Link tujuan banner iklan di Beranda (Settings file Billing, mis. RinciartaURL). Hanya https. */
async function iklanPublik() {
  const bl = await bacaBilling();
  const u = str(bl.settings.RinciartaURL);
  return { rinciarta: /^https:\/\/[^\s"'<>]+$/.test(u) ? u : "" };
}

async function daftar(input) {
  const nama = str(input.nama).replace(/\s+/g, " ").slice(0, 100);
  const email = str(input.email).toLowerCase();
  let wa = str(input.wa).replace(/[^\d+]/g, "");
  if (wa.startsWith("+62")) wa = "0" + wa.slice(3); else if (wa.startsWith("62")) wa = "0" + wa.slice(2);
  const mentah = Array.isArray(input.paket) ? input.paket : str(input.paket).split(",");
  const paketDipilih = [];
  mentah.map(str).filter(Boolean).forEach((x) => { if (!paketDipilih.some((y) => y.toLowerCase() === x.toLowerCase())) paketDipilih.push(x); });
  if (nama.length < 2) throw new UserError("Nama wajib diisi.");
  if (!emailValid(email)) throw new UserError("Alamat email tidak valid.");
  if (!/^0\d{8,14}$/.test(wa)) throw new UserError("Nomor WhatsApp tidak valid. Contoh: 081234567890");

  if (!paketDipilih.length) throw new UserError("Pilih minimal satu layanan.");
  if (paketDipilih.length > 6) throw new UserError("Terlalu banyak layanan dipilih.");

  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const slot = hitungSlot(bl, ob).per;
  const cariP = (nm) => {
    const p = daftarPaket(ob.harga).find((x) => x.paket.toLowerCase() === nm.toLowerCase());
    if (!p || p.tutup) throw new UserError("Paket " + nm + " sedang tidak tersedia. Silakan hubungi Elmin.");
    return p;
  };
  // Waiting list: hanya satu layanan, dan hanya bila memang penuh (kalau ternyata ada slot, daftar biasa).
  if (input.tunggu && paketDipilih.length === 1) {
    const p = cariP(paketDipilih[0]);
    if (slot[p.paket].sisa === 0) return daftarAntrean({ nama, email, wa, p, ob, slot: slot[p.paket] });
  }
  const pilihan = paketDipilih.map((nm) => {
    const p = cariP(nm);
    if (slot[p.paket].sisa === 0) throw new UserError("Maaf, slot " + p.paket + " sedang penuh. Silakan gabung waiting list " + p.paket + " dari halaman Beranda.");
    return p;
  });
  const total = pilihan.reduce((a, p) => a + p.hargaDaftar, 0);
  const paketTeks = pilihan.map((p) => p.paket).join(" + ");

  const now = new Date();
  const ids = new Set(ob.master.map((r) => str(r[0]).toUpperCase()));
  const dasar = "ELREG-" + D.stempel(now);
  let regId = dasar, n = 2;
  while (ids.has(regId)) regId = dasar + "-" + (n++);

  // Satu baris per layanan dengan Registration ID yang sama (aktivasi tiap layanan bisa berbeda link/akun).
  for (const p of pilihan) {
    await S.tambahBaris(ob.id, O.MASTER, [regId, nama, email, wa, p.paket, "Pending", "", D.dateKeSerial(now), "", "", p.hargaDaftar], { 8: "datetime" });
  }

  const { kode, nominal, qris, terkirim: emailTerkirim } = await kirimTagihanPendaftar(ob, { regId, nama, email, pilihan }, "Pendaftaran Langganan Elcastment");
  await kirimTelegram(ob.settings, "🆕 Pendaftar baru (web)\nID: " + regId + "\nNama: " + nama + "\nPaket: " + paketTeks + " (" + D.rupiah(total) + ")" + baris$(nominal, kode) + "\nWA: " + wa +
                      (emailTerkirim ? "" : "\n⚠️ Email tagihan GAGAL terkirim, mohon hubungi manual."));
  return { regId, paket: paketTeks, rincian: pilihan.map((p) => ({ paket: p.paket, harga: p.hargaDaftar, normal: p.harga, promo: p.promoAktif })), harga: total, hargaTeks: D.rupiah(total), kode, nominal, qris, bayar: infoBayar(ob.settings), emailTerkirim };
}

/** Email tagihan pendaftar (QRIS + kode unik). Dipakai saat daftar dan saat slot dari waiting list dibuka. */
async function kirimTagihanPendaftar(ob, d, subjek) {
  const total = d.pilihan.reduce((a, p) => a + (p.hargaDaftar || p.harga), 0);
  const kode = kodeDari(ob.settings, d.regId), nominal = total + kode;
  const qris = qrisNominal(ob.settings, nominal, d.pilihan.length === 1 ? d.pilihan[0].qris : "", ob.settings.QrisURL);
  let terkirim = true;
  try {
    await kirimEmail({
      to: d.email, subject: subjek, nama: "Elcastment Support",
      html: render("Email_Welcome_Billing", Object.assign(varBayarEmail(ob.settings, d.regId), { nama: d.nama, paket: d.pilihan.map((p) => p.paket).join(" + "), harga: total, kodeUnik: kode,
        nominalBayar: D.rupiah(nominal), regId: d.regId, qris, logoUrl: logo(ob.settings), linkKonfirmasi: cfg.siteUrl() + "/konfirmasi?id=" + encodeURIComponent(d.regId) }))
    });
  } catch (e) {
    terkirim = false;
    console.log("Email tagihan pendaftar gagal: " + e.message);
  }
  return { total, kode, nominal, qris, terkirim };
}

/** Pendaftaran ke waiting list (gratis, bayar setelah grup dibuka). */
async function daftarAntrean(d) {
  const { nama, email, wa, p, ob } = d;
  const sudah = ob.master.slice(1).find((r) => str(r[CO.STATUS - 1]) === WAITING && str(r[CO.EMAIL - 1]).toLowerCase() === email && str(r[CO.PAKET - 1]).toLowerCase() === p.paket.toLowerCase());
  if (sudah) throw new UserError("Email ini sudah ada di waiting list " + p.paket + " (ID " + str(sudah[0]) + "). Kami kabari lewat email begitu grup dibuka.", 409);
  const now = new Date();
  const ids = new Set(ob.master.map((r) => str(r[0]).toUpperCase()));
  const dasar = "ELREG-" + D.stempel(now);
  let regId = dasar, n = 2;
  while (ids.has(regId)) regId = dasar + "-" + (n++);
  await S.tambahBaris(ob.id, O.MASTER, [regId, nama, email, wa, p.paket, WAITING, "", D.dateKeSerial(now)], { 8: "datetime" });
  const urutan = d.slot.antre + 1, kuota = d.slot.kuota || 0;
  let emailTerkirim = true;
  try {
    await kirimEmail({ to: email, subject: "Kamu masuk Waiting List " + p.paket + " - Elcastment", nama: "Elcastment Support",
      html: render("Email_Waiting_List", { nama, paket: p.paket, harga: D.rupiah(p.harga), regId, urutan, kuota, logoUrl: logo(ob.settings) }) });
  } catch (e) { emailTerkirim = false; console.log("Email waiting list gagal: " + e.message); }
  const penuh = kuota && urutan >= kuota;
  await kirimTelegram(ob.settings, (penuh
      ? "🎉 Waiting list " + p.paket + " sudah " + urutan + "/" + kuota + " orang!\nSilakan buat akun " + p.paket + " baru, lalu tekan Buka Grup Baru di Admin > Pendaftar."
      : "🕒 Waiting list " + p.paket + ": " + urutan + (kuota ? "/" + kuota : "") + " orang") +
    "\n\nBaru: " + nama + " (" + regId + ")\nWA: " + wa + (emailTerkirim ? "" : "\n⚠️ Email waiting list GAGAL terkirim."));
  return { antre: true, regId, paket: p.paket, urutan, kuota, harga: p.harga, hargaTeks: D.rupiah(p.harga), emailTerkirim };
}

// ---------------------------------------------------------------- konfirmasi pembayaran (tanpa login)
function normalisasiId(id) {
  const v = str(id).toUpperCase();
  if (!/^[A-Z0-9-]{3,40}$/.test(v)) throw new UserError("ID tidak valid. Gunakan User ID atau Registration ID dari email.");
  return v;
}

function cariPelanggan(bl, id) {
  for (let i = 1; i < bl.master.length; i++) if (samaId(bl.master[i][0], id)) return pelangganDari(bl.master[i], i);
  return null;
}
function cariPendaftarSemua(ob, id) {
  const hasil = [];
  for (let i = 1; i < ob.master.length; i++) if (samaId(ob.master[i][0], id)) hasil.push(pendaftarDari(ob.master[i], i));
  return hasil;
}

/**
 * Konfirmasi "Pending" lama yang sebenarnya sudah selesai: ada pembayaran tercatat di Payment_History
 * untuk User ID itu setelah konfirmasi dibuat, atau Paid Until sudah > 20 hari melewati tanggal konfirmasi.
 * Mengembalikan alasan (teks) atau "" bila masih benar-benar menunggu.
 */
function alasanSelesai(bl, k) {
  const t = D.parseTanggal(k[0]);
  if (!t) return "";
  const id = k[1];
  const bayar = bl.hist.slice(1).find((r) => { const w = D.parseTanggal(r[0]); return samaId(r[2], id) && w && w.getTime() >= t.getTime() - 10 * 60000; });
  if (bayar) return "sudah ada pembayaran " + str(bayar[1]);
  // Konfirmasi > 35 hari yang Paid Until-nya sudah jauh melewatinya (mis. Paid Until diubah manual tanpa riwayat).
  // Batas umur ini mencegah pembayaran di muka yang masih baru ikut tersembunyi.
  const p = cariPelanggan(bl, id);
  if (Date.now() - t.getTime() > 35 * D.HARI && p && p.paidUntil && p.paidUntil.getTime() > t.getTime() + 20 * D.HARI) return "Paid Until sudah " + D.tampil(p.paidUntil);
  return "";
}

function konfirmasiPending(bl, id) {
  const hasil = [];
  for (let i = 1; i < bl.konf.length; i++) {
    const k = bl.konf[i];
    if (samaId(k[1], id) && str(k[6]) === "Pending" && !alasanSelesai(bl, k)) hasil.push({ baris: i + 1, waktu: D.parseTanggal(k[0]) });
  }
  return hasil;
}

async function infoKonfirmasi(idMentah) {
  const id = normalisasiId(idMentah);
  if (!id.startsWith("ELREG-")) {
    const bl = await bacaBilling();
    const p = cariPelanggan(bl, id);
    if (p) {
      return {
        tipe: "pelanggan", id: p.id, nama: namaDepan(p.nama), paket: p.paket, harga: p.harga, hargaTeks: D.rupiah(p.harga),
        status: p.status, paidUntil: p.paidUntil ? D.tampil(p.paidUntil) : "-", jatuhTempo: !!p.paidKey && p.paidKey <= D.kunci(new Date()),
        pending: konfirmasiPending(bl, p.id).length > 0, kode: kodeDari(bl.settings, p.id), qris: qrisNominal(bl.settings, p.harga + kodeDari(bl.settings, p.id), bl.settings.QrisURL), qrisDinamis: Q.aktif(bl.settings), bayar: infoBayar(bl.settings), durasi: DURASI
      };
    }
  }
  const ob = await bacaOnboarding();
  const rows = cariPendaftarSemua(ob, id);
  if (!rows.length) throw new UserError("ID tidak ditemukan. Pastikan sama persis dengan yang ada di email.", 404);
  const harga = daftarPaket(ob.harga);
  const hargaDari = (r) => hargaPendaftar(harga, r);
  const status = rows.some((r) => r.status === "Pending") ? "Pending" : rows.some((r) => r.status === "Payment Confirmed") ? "Payment Confirmed" : rows[0].status;
  if (status === WAITING) {
    const urutan = ob.master.slice(1).filter((r) => str(r[CO.STATUS - 1]) === WAITING && str(r[CO.PAKET - 1]).toLowerCase() === rows[0].paket.toLowerCase())
      .findIndex((r) => samaId(r[0], rows[0].id)) + 1;
    return { tipe: "pendaftar", id: rows[0].id, nama: namaDepan(rows[0].nama), paket: rows[0].paket, status, urutan, harga: 0, hargaTeks: "-", rincian: [], qris: "", bayar: {}, durasi: [1] };
  }
  const total = rows.reduce((a, r) => a + hargaDari(r), 0);
  const satu = rows.length === 1 ? harga.find((x) => x.paket.toLowerCase() === rows[0].paket.toLowerCase()) : null;
  return { tipe: "pendaftar", id: rows[0].id, nama: namaDepan(rows[0].nama), paket: rows.map((r) => r.paket).join(" + "), harga: total, hargaTeks: D.rupiah(total),
           rincian: rows.map((r) => ({ paket: r.paket, harga: hargaDari(r) })), status, kode: kodeDari(ob.settings, rows[0].id), qris: qrisNominal(ob.settings, total + kodeDari(ob.settings, rows[0].id), satu ? satu.qris : "", ob.settings.QrisURL), qrisDinamis: Q.aktif(ob.settings), bayar: infoBayar(ob.settings), durasi: [1] };
}

async function kirimKonfirmasi(idMentah, durasiMentah) {
  const id = normalisasiId(idMentah);
  if (!id.startsWith("ELREG-")) {
    const bl = await bacaBilling();
    const p = cariPelanggan(bl, id);
    if (p) return konfirmasiPelanggan(bl, p, durasiMentah);
  }
  const ob = await bacaOnboarding();
  const rows = cariPendaftarSemua(ob, id);
  if (!rows.length) throw new UserError("ID tidak ditemukan. Pastikan sama persis dengan yang ada di email.", 404);
  const tunggu = rows.filter((r) => r.status === "Pending");
  if (!tunggu.length) {
    if (rows.some((r) => r.status === "Payment Confirmed")) return { ok: true, pesan: "Konfirmasi untuk ID ini sudah Elmin terima sebelumnya. Mohon ditunggu, Elmin sedang memprosesnya ya Kak." };
    if (rows.every((r) => r.status === "Approved")) return { ok: true, pesan: "Layanan untuk ID ini sudah aktif. Silakan cek email Kakak (termasuk folder spam)." };
    throw new UserError("Pendaftaran ini berstatus " + rows[0].status + ". Silakan hubungi Elmin.");
  }
  const r = rows[0];
  const hp = daftarPaket(ob.harga);
  const totalTunggu = tunggu.reduce((a, x) => a + hargaPendaftar(hp, x), 0);
  const kodeR = kodeDari(ob.settings, r.id);
  await S.tulisSel(ob.id, O.MASTER, tunggu.map((x) => ({ row: x.baris, col: CO.STATUS, value: "Payment Confirmed" })));
  await kirimTelegram(ob.settings, "✅ Konfirmasi Pembayaran Pendaftar (web)\n\nID: " + r.id + "\nNama: " + r.nama + "\nPaket: " + tunggu.map((x) => x.paket).join(" + ") +
                      " (" + D.rupiah(totalTunggu) + ")" + baris$(totalTunggu + kodeR, kodeR) + "\nWA: " + r.wa + "\n\nCek pembayaran, lalu aktifkan dari menu Admin > Pendaftar.");
  return { ok: true, pesan: "Terima kasih, konfirmasi sudah dikirim ke Elmin. Detail akses akan dikirim ke email Kakak setelah pembayaran diverifikasi." };
}

async function konfirmasiPelanggan(bl, p, durasiMentah) {
  if (p.status === "Inactive") throw new UserError("Langganan ini sudah tidak aktif. Silakan hubungi Elmin untuk berlangganan kembali.");
  const durasi = DURASI.indexOf(parseInt(durasiMentah, 10)) >= 0 ? parseInt(durasiMentah, 10) : 1;
  const tigaHari = Date.now() - 3 * D.HARI;
  if (konfirmasiPending(bl, p.id).some((k) => !k.waktu || k.waktu.getTime() >= tigaHari)) {
    return { ok: true, pesan: "Konfirmasi Kakak sudah tercatat dan sedang menunggu verifikasi Elmin. Tidak perlu mengirim ulang ya Kak." };
  }
  const now = new Date();
  const total = p.harga * durasi;
  const baris = await S.tambahBaris(bl.id, B.KONF,
    [D.dateKeSerial(now), p.id, p.nama, p.paket, p.harga, "Konfirmasi Web - " + durasi + " bln (" + D.rupiah(total) + ")", "Pending", durasi], { 1: "datetime" });
  // Tombol sama dengan code.gs, jadi verifikasi lewat Telegram tetap berfungsi.
  const t = (d) => ({ text: "✓ " + d + " Bln", callback_data: "approve_" + baris + "_" + d + "_" + p.id });
  await kirimTelegram(bl.settings,
    "🔔 Konfirmasi Baru (web)\nID: " + p.id + "\nNama: " + p.nama + "\nPaket: " + p.paket + "\nPilihan: " + durasi + " bln = " + D.rupiah(total) + baris$(total + kodeDari(bl.settings, p.id), kodeDari(bl.settings, p.id)) +
    "\nStatus: " + p.status + "\n\nVerifikasi di sini atau di web admin.",
    { inline_keyboard: [[t(1), t(3), t(6)], [t(9), t(12)], [{ text: "❌ REJECT", callback_data: "reject_" + baris + "_" + p.id }]] });
  return { ok: true, pesan: "Terima kasih, konfirmasi pembayaran " + durasi + " bulan (" + D.rupiah(total) + ") sudah dikirim ke Elmin. E-receipt akan dikirim ke email Kakak setelah diverifikasi (maks. 1x24 jam)." };
}

// ---------------------------------------------------------------- login kode OTP
async function emailTerdaftar(email) {
  if (cfg.adminEmails().indexOf(email) >= 0) return true;
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  return bl.master.slice(1).some((r) => str(r[CB.EMAIL - 1]).toLowerCase() === email) ||
         ob.master.slice(1).some((r) => str(r[CO.EMAIL - 1]).toLowerCase() === email);
}

async function barisLogin(email) {
  const id = cfg.sheetBilling();
  await S.pastikanSheet(id, B.LOGIN, ["Email", "Kode (hash)", "Kedaluwarsa (ms)", "Percobaan", "Dikirim (ms)"]);
  const rows = (await S.bacaSheets(id, [B.LOGIN]))[B.LOGIN] || [];
  for (let i = 1; i < rows.length; i++) if (str(rows[i][0]).toLowerCase() === email) return { id, baris: i + 1, r: rows[i] };
  return { id, baris: 0, r: null };
}

async function mintaKode(emailMentah) {
  const email = str(emailMentah).toLowerCase();
  if (!emailValid(email)) throw new UserError("Alamat email tidak valid.");
  if (!(await emailTerdaftar(email))) throw new UserError("Email ini belum terdaftar di Elcastment. Gunakan email yang dipakai saat mendaftar.", 404);
  const L = await barisLogin(email);
  if (L.r && Date.now() - (Number(L.r[4]) || 0) < 60000) throw new UserError("Kode baru saja dikirim. Tunggu 1 menit sebelum meminta lagi.", 429);
  const kode = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  const nilai = [email, hashKode(email, kode), Date.now() + 10 * 60000, 0, Date.now()];
  if (L.baris) await S.tulisSel(L.id, B.LOGIN, nilai.map((v, j) => ({ row: L.baris, col: j + 1, value: v })));
  else await S.tambahBaris(L.id, B.LOGIN, nilai);
  await kirimEmailAtauGagal({
    to: email, subject: "Kode Masuk Elcastment: " + kode, nama: "Elcastment",
    html: '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:420px;margin:0 auto;padding:24px;border-top:6px solid #08385B;background:#fff">' +
          '<p style="color:#F18613;font-weight:bold;letter-spacing:2px;font-size:11px;margin:0">ELCASTMENT</p>' +
          '<h2 style="color:#08385B;margin:8px 0 16px">Kode masuk Kakak</h2>' +
          '<p style="font-size:34px;font-weight:bold;letter-spacing:8px;color:#08385B;margin:0 0 16px">' + kode + '</p>' +
          '<p style="font-size:13px;color:#555">Kode berlaku 10 menit. Jangan bagikan kode ini kepada siapa pun, termasuk yang mengaku Elmin.</p>' +
          '<p style="font-size:12px;color:#888">Jika Kakak tidak meminta kode ini, abaikan email ini.</p></div>'
  });
  return { ok: true };
}

async function cekKode(emailMentah, kodeMentah) {
  const email = str(emailMentah).toLowerCase();
  const kode = str(kodeMentah).replace(/\D/g, "");
  const L = await barisLogin(email);
  if (!L.r || !str(L.r[1])) throw new UserError("Silakan minta kode masuk terlebih dahulu.");
  if (Date.now() > Number(L.r[2])) throw new UserError("Kode sudah kedaluwarsa. Silakan minta kode baru.");
  const percobaan = Number(L.r[3]) || 0;
  if (percobaan >= 5) throw new UserError("Terlalu banyak percobaan. Silakan minta kode baru.", 429);
  const harap = Buffer.from(str(L.r[1]));
  const dapat = Buffer.from(hashKode(email, kode));
  if (kode.length !== 6 || harap.length !== dapat.length || !crypto.timingSafeEqual(harap, dapat)) {
    await S.tulisSel(L.id, B.LOGIN, [{ row: L.baris, col: 4, value: percobaan + 1 }]);
    throw new UserError("Kode salah. Sisa percobaan: " + (4 - percobaan) + ".");
  }
  await S.tulisSel(L.id, B.LOGIN, [{ row: L.baris, col: 2, value: "" }, { row: L.baris, col: 4, value: 0 }]);
  return email;
}

// ---------------------------------------------------------------- area pelanggan
async function dataAkun(email, admin) {
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const hariIni = D.kunci(new Date());
  const layanan = [];
  for (let i = 1; i < bl.master.length; i++) {
    const p = pelangganDari(bl.master[i], i);
    if (!p.id || p.email !== email) continue;
    const batas = p.paidUntil ? D.batasSuspend(p.paidUntil) : null;
    layanan.push({
      id: p.id, paket: p.paket, status: p.status || "-", harga: p.harga, hargaTeks: D.rupiah(p.harga), kode: kodeDari(bl.settings, p.id),
      paidUntil: p.paidUntil ? D.tampil(p.paidUntil) : "-", jatuhTempo: !!p.paidKey && p.paidKey <= hariIni,
      batasSuspend: batas ? D.tampil(batas) : "-", pending: konfirmasiPending(bl, p.id).length > 0
    });
  }
  const ids = new Set(layanan.map((l) => l.id.toUpperCase()));
  const terakhir = {};
  const riwayat = bl.hist.slice(1).filter((r) => ids.has(str(r[2]).toUpperCase())).map((r) => {
    const t = D.parseTanggal(r[0]);
    const pu = D.parseTanggal(r[7]);
    return { t: t ? t.getTime() : 0, tanggal: t ? D.tampil(t) : str(r[0]), waktu: t ? D.tampilPanjang(t) : str(r[0]), invoice: str(r[1]), id: str(r[2]),
             paket: str(r[4]), durasi: Number(r[5]) || 0, total: Number(r[6]) || 0, totalTeks: D.rupiah(r[6]), paidUntil: pu ? D.tampilTanggalPanjang(pu) : "" };
  }).sort((a, b) => b.t - a.t);
  // Tagihan selanjutnya: dari kolom H (pembayaran via web) atau, untuk invoice terbaru, Paid Until saat ini.
  riwayat.forEach((h) => {
    if (h.paidUntil || terakhir[h.id.toUpperCase()]) return;
    terakhir[h.id.toUpperCase()] = true;
    const l = bl.master.slice(1).find((r) => samaId(r[0], h.id));
    const pu = l ? D.parseTanggal(l[CB.PAID - 1]) : null;
    if (pu) h.paidUntil = D.tampilTanggalPanjang(pu);
  });
  const konfirmasi = bl.konf.slice(1).filter((r) => ids.has(str(r[1]).toUpperCase())).map((r) => {
    const t = D.parseTanggal(r[0]);
    let status = str(r[6]);
    if (status === "Pending" && alasanSelesai(bl, r)) status = "Verified"; // konfirmasi lama yang sebenarnya sudah lunas
    if (status === "Arsip") status = "Verified";
    return { t: t ? t.getTime() : 0, tanggal: t ? D.tampilJam(t) : "", id: str(r[1]), paket: str(r[3]), keterangan: str(r[5]), status };
  }).sort((a, b) => b.t - a.t).slice(0, 50);
  const pendaftaran = ob.master.slice(1).map((r, i) => pendaftarDari(r, i + 1))
    .filter((r) => r.email === email && (r.status === "Pending" || r.status === "Payment Confirmed"))
    .map((r) => ({ id: r.id, paket: r.paket, status: r.status, tanggal: r.tanggal }));
  const nama = (bl.master.slice(1).find((r) => str(r[CB.EMAIL - 1]).toLowerCase() === email) ||
                ob.master.slice(1).find((r) => str(r[CO.EMAIL - 1]).toLowerCase() === email) || [])[1];
  return { email, admin, nama: str(nama) || email, layanan, pendaftaran, riwayat: riwayat.slice(0, 50), konfirmasi, qris: qrisDari(bl.settings.QrisURL), qrisDinamis: Q.aktif(bl.settings), bayar: infoBayar(bl.settings), durasi: DURASI };
}

// ---------------------------------------------------------------- area admin
function saranUserId(bl) {
  let maks = 0;
  bl.master.slice(1).forEach((r) => { const m = /^EL0*(\d+)$/i.exec(str(r[0])); if (m) maks = Math.max(maks, parseInt(m[1], 10)); });
  return "EL" + String(maks + 1).padStart(4, "0");
}

async function dataAdmin() {
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const now = new Date();
  const hariIni = D.kunci(now);
  const pratinjauDari = (paid) => { const o = {}; DURASI_ADMIN.forEach((d) => { o[d] = D.tampil(D.hitungPembayaranSelanjutnya(d, paid, now)); }); return o; };
  const pelanggan = bl.master.slice(1).map((r, i) => pelangganDari(r, i + 1)).filter((p) => p.id).map((p) => ({
    baris: p.baris, id: p.id, nama: p.nama, email: p.email, paket: p.paket, harga: p.harga, hargaTeks: D.rupiah(p.harga), status: p.status || "-", pratinjau: pratinjauDari(p.paidUntil),
    paidUntil: p.paidUntil ? D.tampil(p.paidUntil) : "-", paidKey: p.paidKey, jatuhTempo: p.status === "Active" && !!p.paidKey && p.paidKey <= hariIni,
    goodbye: !!str(p.goodbye), suspendLog: p.suspendLog,
    layanan: layananDalam(p.paket, semuaPaket(ob.harga).map((x) => x.paket))
  }));
  const perId = {};
  bl.master.slice(1).forEach((r, i) => { const p = pelangganDari(r, i + 1); if (p.id) perId[p.id.toUpperCase()] = p; });

  const verifikasi = [], verifikasiLama = [];
  for (let i = 1; i < bl.konf.length; i++) {
    const k = bl.konf[i];
    if (str(k[6]) !== "Pending") continue;
    const alasan = alasanSelesai(bl, k);
    const p = perId[str(k[1]).toUpperCase()];
    const pilihan = parseInt(k[7], 10) || parseInt((/(\d+)\s*bln/i.exec(str(k[5])) || [])[1], 10) || 1;
    const t = D.parseTanggal(k[0]);
    const pratinjau = {};
    DURASI_ADMIN.forEach((d) => { pratinjau[d] = D.tampil(D.hitungPembayaranSelanjutnya(d, p ? p.paidUntil : null, now)); });
    (alasan ? verifikasiLama : verifikasi).push({
      baris: i + 1, waktu: t ? D.tampilJam(t) : "", id: str(k[1]), nama: str(k[2]), paket: str(k[3]), harga: p ? p.harga : Number(k[4]) || 0,
      keterangan: str(k[5]), durasi: pilihan, statusPelanggan: p ? p.status : "(tidak ditemukan)", paidUntil: p && p.paidUntil ? D.tampil(p.paidUntil) : "-",
      pratinjau, hargaTeks: D.rupiah(p ? p.harga : Number(k[4]) || 0), alasan, kode: kodeDari(bl.settings, str(k[1]))
    });
  }

  const paketHarga = daftarPaket(ob.harga);
  const slotSemua = hitungSlot(bl, ob).per;
  const antrean = Object.keys(slotSemua).filter((k) => slotSemua[k].antre > 0)
    .map((k) => ({ paket: k, antre: slotSemua[k].antre, kuota: slotSemua[k].kuota, sisa: slotSemua[k].sisa, kapasitas: slotSemua[k].kapasitas }));
  const pendaftar = ob.master.slice(1).map((r, i) => pendaftarDari(r, i + 1))
    .filter((r) => r.id && r.status !== "Approved" && r.status !== "Batal")
    .map((r) => {
      const tpl = templateLayanan(ob.tpl, r.paket);
      const h = paketHarga.find((x) => x.paket.toLowerCase() === r.paket.toLowerCase());
      return Object.assign(r, {
        hargaTeks: D.rupiah(hargaPendaftar(paketHarga, r)) + (h && hargaPendaftar(paketHarga, r) < h.harga ? " (promo, normal " + D.rupiah(h.harga) + ")" : ""), kode: kodeDari(ob.settings, r.id),
        template: tpl ? { labelDetail: tpl.labelDetail, tombol: tpl.tombol, infoLabel: tpl.infoLabel, infoBawaan: tpl.infoIsi, placeholder: PLACEHOLDER.test(tpl.infoIsi) } : null,
        sudahPelanggan: pelanggan.some((p) => p.email === r.email && normal(p.paket).indexOf(normal(r.paket)) >= 0 && p.status !== "Inactive"),
        // Pelanggan dengan email sama yang masih berlangganan: layanan baru bisa digabung ke User ID-nya.
        gabung: pelanggan.filter((p) => p.email === r.email && p.status !== "Inactive").map((p) => ({ id: p.id, paket: p.paket, paidUntil: p.paidUntil }))
      });
    })
    .sort((a, b) => (a.status === "Payment Confirmed" ? 0 : 1) - (b.status === "Payment Confirmed" ? 0 : 1));
  // Pendaftaran ganda: email + layanan sama muncul lebih dari sekali. Yang terbaru dianggap utama, sisanya "ganda".
  const kelompok = {};
  pendaftar.forEach((r) => { const k = r.email + "|" + normal(r.paket); (kelompok[k] = kelompok[k] || []).push(r); });
  Object.values(kelompok).forEach((g) => {
    if (g.length < 2) return;
    const urut = g.slice().sort((a, b) => b.baris - a.baris); // baris terbawah = paling baru
    urut.forEach((r, k) => { r.jumlahSama = g.length; r.ganda = k > 0; });
  });

  // ---- Dashboard: pendapatan 6 bulan (Payment_History), pelanggan per paket, perlu perhatian
  const keu = K.hitungKeuangan({ hist: bl.hist, pengeluaran: bl.pengeluaran, settings: bl.settings, now });
  const bulan = keu.bulan;
  // Per layanan: paket gabungan ("Netflix, Spotify, & Youtube") dihitung ke masing-masing layanan.
  const slot = hitungSlot(bl, ob);
  const perPaket = slot.aktif;
  // Log dibaca lebih awal: dipakai untuk "pengingat terakhir" di daftar perlu perhatian.
  const logRows = (await S.bacaSheets(bl.id, [B.LOG]))[B.LOG] || [];
  const waPerEmail = {};
  ob.master.slice(1).forEach((r) => { const e = str(sel(r, CO.EMAIL)).toLowerCase(), w = nomorWa(sel(r, CO.WA)); if (e && w) waPerEmail[e] = w; });
  const perhatian = bl.master.slice(1).map((r, i) => Object.assign(pelangganDari(r, i + 1), { kolomD: sel(r, CB.D) }))
    .filter((p) => p.id && p.status === "Active" && p.paidKey && p.paidKey <= hariIni)
    .map((p) => { const b = D.batasSuspend(p.paidUntil); const lewat = D.kunci(b) <= hariIni; const wa = nomorWa(p.kolomD) || waPerEmail[p.email] || "";
      return { baris: p.baris, id: p.id, nama: p.nama, paket: p.paket, harga: p.harga, hargaTeks: D.rupiah(p.harga), kode: kodeDari(bl.settings, p.id),
      paidUntil: D.tampil(p.paidUntil), batas: D.tampil(b), lewat, pending: konfirmasiPending(bl, p.id).length > 0, pratinjau: pratinjauDari(p.paidUntil),
      email: p.email, emailOk: emailValid(p.email), wa, waTeks: teksPengingatWa(p, b, lewat, kodeDari(bl.settings, p.id)), diingatkan: pengingatTerakhir(logRows, p.id) }; })
    .sort((a, b) => (a.lewat === b.lewat ? 0 : a.lewat ? -1 : 1));

  // ---- Layanan & Harga
  const layanan = semuaPaket(ob.harga).map((p) => {
    const t = templateLayanan(ob.tpl, p.paket);
    return Object.assign(p, {
      hargaTeks: D.rupiah(p.harga), aktif: perPaket[p.paket] || 0, terisi: slot.per[p.paket].terisi, menunggu: slot.per[p.paket].menunggu, sisa: slot.per[p.paket].sisa,
      template: t ? { subjek: t.subjek, pembuka: t.pembuka, labelDetail: t.labelDetail, tombol: t.tombol, teksTombol: t.teksTombol,
                      infoLabel: t.infoLabel, infoIsi: t.infoIsi, langkah: t.langkah.join("\n"), catatan: t.catatan } : null
    });
  });

  // ---- Log aktivitas & pengaturan
  const log = logRows.slice(1).slice(-150).reverse().map((r) => { const t = D.parseTanggal(r[0]); return { waktu: t ? D.tampilJam(t) : str(r[0]), admin: str(r[1]), aksi: str(r[2]), detail: str(r[3]) }; });
  const pengaturan = {
    autoSuspendMode: /^live$/i.test(str(bl.settings.AutoSuspendMode)) ? "LIVE" : "DRY_RUN",
    suspendDay: parseInt(bl.settings.SuspendDay, 10) || 5,
    qrisUrl: str(bl.settings.QrisURL), qrisTampil: qrisDari(bl.settings.QrisURL), qrisDinamis: Q.aktif(bl.settings), kodeUnik: Q.kodeAktif(bl.settings),
    midtrans: { siap: M.siap(), produksi: M.produksi(), aktif: midtransAktif(bl.settings), qrisManual: !tidakYa(bl.settings.QrisManual), biayaVA: biayaVA(bl.settings),
                signature: M.signatureTerpasang(), notifUrl: situs() + "/api/midtrans", order: bl.orderRows.slice(1).slice(-10).reverse().map((r) => ({ id: str(r[0]), waktu: D.parseTanggal(r[1]) ? D.tampilJam(D.parseTanggal(r[1])) : "", user: str(r[3]), total: Number(r[8]) || 0, metode: str(r[9]), status: str(r[10]) })) },
    ownerUserId: keu.owner,
    adminEmails: cfg.adminEmails()
  };

  return {
    dashboard: { bulan, perPaket: semuaPaket(ob.harga).map((p) => ({ paket: p.paket, jumlah: perPaket[p.paket] || 0 })).sort((a, b) => b.jumlah - a.jumlah), perhatian },
    verifikasiLama,
    layanan, log, pengaturan,
    keuangan: keu,
    ringkasan: {
      pendapatanBulanIni: keu.pendapatanBulanIni, transaksiBulanIni: keu.transaksiBulanIni, saldo: keu.saldo, labaBersih: keu.labaBersih, biayaBulanan: keu.biayaBulanan,
      aktif: pelanggan.filter((p) => p.status === "Active").length,
      suspend: pelanggan.filter((p) => p.status === "Suspend").length,
      jatuhTempo: pelanggan.filter((p) => p.jatuhTempo).length,
      verifikasi: verifikasi.length,
      pendaftar: pendaftar.filter((r) => r.status === "Payment Confirmed").length
    },
    verifikasi, pendaftar, antrean, pelanggan, saranUserId: saranUserId(bl),
    saranPaidUntil: D.kunci(D.hitungPembayaranSelanjutnya(1, null, now)), durasi: DURASI_ADMIN, hariIni
  };
}

function ambilBarisKonf(bl, baris, id) {
  const k = bl.konf[baris - 1];
  if (!k || baris < 2 || !samaId(k[1], id)) throw new UserError("Data konfirmasi berubah. Muat ulang halaman lalu coba lagi.", 409);
  const status = str(k[6]);
  if (status !== "Pending") throw new UserError("Konfirmasi ini sudah diproses (" + (status || "kosong") + "), mungkin lewat Telegram.", 409);
  return k;
}

function ambilBarisPelanggan(bl, baris, id) {
  const r = bl.master[baris - 1];
  if (r && baris >= 2 && samaId(r[0], id)) return pelangganDari(r, baris - 1);
  const p = cariPelanggan(bl, id); // baris bergeser -> cari ulang dengan ID
  if (!p) throw new UserError("Pelanggan " + id + " tidak ditemukan. Muat ulang halaman.", 404);
  return p;
}

async function adminVerifikasi(input, admin) {
  const bl = await bacaBilling();
  const baris = parseInt(input.baris, 10);
  const id = str(input.id);
  const k = ambilBarisKonf(bl, baris, id);

  if (input.aksi === "tolak") {
    await S.tulisSel(bl.id, B.KONF, [{ row: baris, col: 7, value: "Rejected" }]);
    const p = cariPelanggan(bl, id);
    let emailTerkirim = false;
    if (p && emailValid(p.email)) {
      try {
        await kirimEmail({ to: p.email, subject: "[⚠️ PERLU TINDAKAN] Pembayaran Ditolak - " + p.id, nama: "Elcastment Billing",
                           html: render("Email_Reject_Notification", { nama: p.nama, userId: p.id }) });
        emailTerkirim = true;
      } catch (e) { console.log("Email tolak gagal: " + e.message); }
    }
    await kirimTelegram(bl.settings, "🔴 REJECTED (web, " + admin + "): konfirmasi " + id + " ditolak.");
    return { ok: true, pesan: "Konfirmasi " + id + " ditolak." + (emailTerkirim ? " Email pemberitahuan terkirim." : " (Email pemberitahuan tidak terkirim.)") };
  }

  if (input.aksi !== "setujui") throw new UserError("Aksi tidak dikenal.");
  const p = cariPelanggan(bl, id);
  if (!p) throw new UserError("Pelanggan " + id + " tidak ditemukan di Billing_Master.", 404);
  // Tandai Verified lebih dulu agar tombol Telegram untuk baris ini tidak memproses ulang.
  await S.tulisSel(bl.id, B.KONF, [{ row: baris, col: 7, value: "Verified" }]);
  return setujuiPembayaran(bl, p, input.durasi, input.aktifkan, admin, Number(k[4]) || 0);
}

/** Verifikasi manual oleh admin (bukti bayar via WA / pelanggan lupa konfirmasi). */
async function adminVerifikasiManual(input, admin) {
  const bl = await bacaBilling();
  const p = ambilBarisPelanggan(bl, parseInt(input.baris, 10), str(input.id));
  if (p.status === "Inactive") throw new UserError("Pelanggan ini sudah berhenti (Inactive). Aktifkan dulu statusnya bila memang berlangganan lagi.");
  const durasi = parseInt(input.durasi, 10);
  const pending = konfirmasiPending(bl, p.id);
  const now = new Date();
  if (pending.length) {
    // Ada konfirmasi yang masih menunggu: tandai juga agar tidak disetujui dua kali.
    await S.tulisSel(bl.id, B.KONF, pending.map((k) => ({ row: k.baris, col: 7, value: "Verified" })));
  } else {
    await S.tambahBaris(bl.id, B.KONF, [D.dateKeSerial(now), p.id, p.nama, p.paket, p.harga, "Verifikasi manual admin - " + durasi + " bln" + (str(input.catatan) ? " (" + str(input.catatan).slice(0, 80) + ")" : ""), "Verified", durasi], { 1: "datetime" });
  }
  return setujuiPembayaran(bl, p, durasi, input.aktifkan, admin, p.harga, nominalDiterima(input.nominal));
}

/** Nominal yang benar-benar masuk (opsional). Kosong = harga × durasi. */
function nominalDiterima(v) {
  const t = String(v == null ? "" : v).replace(/[^\d]/g, "");
  if (!t) return 0;
  const n = Number(t);
  if (!(n >= 1000 && n <= 100000000)) throw new UserError("Nominal diterima tidak valid (minimal Rp1.000).");
  return n;
}

async function setujuiPembayaran(bl, p, durasiMentah, aktifkan, admin, hargaCadangan, totalDiterima) {
  const durasi = parseInt(durasiMentah, 10);
  if (!durasi || durasi < 1 || durasi > 24) throw new UserError("Durasi tidak valid.");
  const now = new Date();
  const paidBaru = D.hitungPembayaranSelanjutnya(durasi, p.paidUntil, now);
  const inv = "INV-" + D.stempel(now).slice(0, 8) + "-" + p.id;
  const harga = p.harga || hargaCadangan || 0;
  // E-receipt & riwayat memakai nominal yang benar-benar masuk bila admin mengisinya.
  const total = totalDiterima || harga * durasi;

  const sel2 = [{ row: p.baris, col: CB.PAID, value: D.dateKeSerial(paidBaru), format: "date" }, { row: p.baris, col: CB.INV, value: inv }];
  if (aktifkan && p.status === "Suspend") sel2.push({ row: p.baris, col: CB.STATUS, value: "Active" });
  await S.tulisSel(bl.id, B.MASTER, sel2);
  // Kolom H = Paid Until setelah pembayaran (untuk invoice digital "Tagihan Selanjutnya").
  await S.tambahBaris(bl.id, B.HIST, [D.dateKeSerial(now), inv, p.id, p.nama, p.paket, durasi, total, D.dateKeSerial(paidBaru)], { 1: "datetime", 8: "date" });

  let emailTerkirim = false;
  try {
    await kirimEmail({
      to: p.email, subject: "[E-Receipt] ElCastment - " + inv, nama: "Elcastment Billing",
      html: render("Email_Invoice_Lunas", { nama: p.nama, userId: p.id, paket: p.paket, durasi, logoUrl: logo(bl.settings), total: D.rupiah(total),
                                             invoiceNo: inv, pembayaranSelanjutnya: D.tampil(paidBaru), masaAktif: D.tampil(paidBaru) })
    });
    emailTerkirim = true;
  } catch (e) { console.log("E-receipt gagal: " + e.message); }
  await kirimTelegram(bl.settings, "🟢 VERIFIED (web, " + admin + ")\nUser: " + p.id + "\nDurasi: " + durasi + " Bln\nInv: " + inv +
                      "\nPaid Until: " + D.tampil(paidBaru) + (emailTerkirim ? "" : "\n⚠️ E-receipt gagal terkirim"));
  return { ok: true, pesan: "Pembayaran " + p.id + " disetujui. Paid Until " + D.tampil(paidBaru) + "." + (emailTerkirim ? " E-receipt terkirim." : " PERHATIAN: e-receipt gagal terkirim."),
           invoice: inv, paidUntil: D.tampil(paidBaru) };
}

async function adminAktifkanPendaftar(input, admin) {
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const baris = parseInt(input.baris, 10);
  const row = ob.master[baris - 1];
  if (!row || baris < 2 || !samaId(row[0], input.regId)) throw new UserError("Data pendaftar berubah. Muat ulang halaman.", 409);
  const r = pendaftarDari(row, baris - 1);
  if (r.status === "Approved") throw new UserError("Pendaftar ini sudah diaktifkan.", 409);

  const tpl = templateLayanan(ob.tpl, r.paket);
  if (!tpl) throw new UserError('Paket "' + r.paket + '" belum ada di sheet Template_Layanan.');
  const detail = str(input.detail);
  const info = str(input.info) || tpl.infoIsi;
  if (!detail) throw new UserError(tpl.labelDetail + " wajib diisi.");
  if (tpl.tombol && !isUrl(detail)) throw new UserError(tpl.labelDetail + " untuk " + r.paket + " harus berupa link (diawali https://).");
  if (PLACEHOLDER.test(detail) || PLACEHOLDER.test(info)) throw new UserError("Masih ada isian [ISI ...]. Lengkapi dulu (mis. alamat di Template_Layanan).");
  if (!emailValid(r.email)) throw new UserError("Email pendaftar tidak valid.");

  const userId = str(input.userId).toUpperCase();
  if (!/^[A-Z0-9-]{2,20}$/.test(userId)) throw new UserError("User ID tidak valid (huruf, angka, tanda -).");
  const lama = cariPelanggan(bl, userId);
  const gabung = !!input.gabung;
  if (gabung) {
    if (!lama) throw new UserError("Pelanggan " + userId + " tidak ditemukan untuk digabung.", 404);
    if (lama.email !== r.email) throw new UserError("Email pelanggan " + userId + " berbeda dengan email pendaftar; tidak bisa digabung.", 409);
    if (lama.status === "Inactive") throw new UserError("Pelanggan " + userId + " sudah berhenti; buat User ID baru.", 409);
  } else if (lama) throw new UserError("User ID " + userId + " sudah dipakai pelanggan lain.", 409);
  const hp = daftarPaket(ob.harga);
  const harga = (hp.find((x) => x.paket.toLowerCase() === r.paket.toLowerCase()) || {}).harga; // iuran bulanan normal
  if (!harga) throw new UserError("Harga paket " + r.paket + " tidak ditemukan di Paket_Pricing.");
  const dibayar = hargaPendaftar(hp, r) || harga; // bulan pertama: harga saat daftar (bisa promo)
  const now = new Date();
  const paid = gabung && lama.paidUntil ? lama.paidUntil : input.paidUntil ? D.parseTanggal(str(input.paidUntil)) : D.hitungPembayaranSelanjutnya(1, null, now);
  if (!paid) throw new UserError("Tanggal Paid Until tidak valid.");
  const inv = "INV-" + D.stempel(now).slice(0, 8) + "-" + userId;

  // 1) Email lebih dulu: bila gagal, belum ada data yang berubah.
  const detailBaris = detail.split(/\r?\n/);
  await kirimEmailAtauGagal({
    to: r.email, subject: tpl.subjek || ("Layanan " + r.paket + " Kakak Sudah Aktif - Elcastment"), nama: "Elcastment Support",
    html: render("Email_Akun_Aktif", {
      nama: r.nama, paket: r.paket, userId, logoUrl: logo(ob.settings),
      pembuka: tpl.pembuka || ("Pembayaran Kakak sudah Elmin verifikasi dan layanan " + r.paket + " Kakak kini sudah aktif."),
      labelDetail: tpl.labelDetail, detail, detailBaris, tombol: tpl.tombol && isUrl(detail), teksTombol: tpl.teksTombol,
      infoLabel: tpl.infoLabel, infoBaris: info ? info.split(/\r?\n/).filter((x) => x.trim()) : [], langkah: tpl.langkah, catatan: tpl.catatan
    })
  });

  // 2) Billing_Master: baris baru, atau digabung ke baris pelanggan lama (paket ditambah, iuran dijumlah).
  if (gabung) {
    const nama = semuaPaket(ob.harga).map((x) => x.paket);
    const sudah = layananDalam(lama.paket, nama).some((n) => n.toLowerCase() === r.paket.toLowerCase());
    await S.tulisSel(bl.id, B.MASTER, [
      { row: lama.baris, col: CB.PAKET, value: sudah ? lama.paket : (lama.paket ? lama.paket + ", " + r.paket : r.paket) },
      { row: lama.baris, col: CB.HARGA, value: sudah ? lama.harga : lama.harga + harga }, { row: lama.baris, col: CB.INV, value: inv }
    ]);
  } else {
    const judulD = str((bl.master[0] || [])[CB.D - 1]);
    const nilaiD = /wa|whats|hp|telp|phone|kontak/i.test(judulD) ? r.wa : "";
    await S.tambahBaris(bl.id, B.MASTER, [userId, r.nama, r.email, nilaiD, r.paket, harga, D.dateKeSerial(paid), "Active", "", inv, "", "", ""], { 7: "date" });
  }
  await S.tambahBaris(bl.id, B.HIST, [D.dateKeSerial(now), inv, userId, r.nama, r.paket, 1, dibayar, D.dateKeSerial(paid)], { 1: "datetime", 8: "date" });

  // 3) Tandai pendaftar selesai.
  await S.tulisSel(ob.id, O.MASTER, [
    { row: baris, col: CO.ID, value: userId }, { row: baris, col: CO.STATUS, value: "Approved" },
    { row: baris, col: CO.DETAIL, value: detail }, { row: baris, col: CO.INFO, value: str(input.info) },
    { row: baris, col: CO.LOG, value: "Terkirim " + D.tampilJam(now) + " (" + r.paket + ") via web" }
  ]);
  await kirimTelegram(ob.settings, "🎉 Pelanggan baru aktif (web, " + admin + ")\n" + userId + " - " + r.nama + "\nPaket: " + r.paket + "\nPaid Until: " + D.tampil(paid));
  return { ok: true, pesan: r.nama + " aktif " + (gabung ? "(digabung ke " + userId + ", iuran bulanan bertambah " + D.rupiah(harga) + ")" : "sebagai " + userId) +
                            ". Email akses " + r.paket + " terkirim, Paid Until " + D.tampil(paid) + "." };
}

async function kirimEmailAtauGagal(opsi) {
  try {
    await kirimEmail(opsi);
  } catch (e) {
    console.log("Email akses gagal: " + e.message);
    throw new UserError("Email akses gagal terkirim (" + e.message.slice(0, 80) + "). Belum ada data yang diubah, silakan coba lagi.", 502);
  }
}

async function adminRapikanKonfirmasi() {
  const bl = await bacaBilling();
  const sel2 = [];
  for (let i = 1; i < bl.konf.length; i++) if (str(bl.konf[i][6]) === "Pending" && alasanSelesai(bl, bl.konf[i])) sel2.push({ row: i + 1, col: 7, value: "Arsip" });
  if (sel2.length) await S.tulisSel(bl.id, B.KONF, sel2);
  return { ok: true, pesan: sel2.length + " konfirmasi lama ditandai Arsip (sudah lunas)." };
}

// ---------------------------------------------------------------- admin: waiting list
/** Baris Waiting List untuk satu layanan, urut sesuai waktu daftar (urutan baris). */
function barisAntrean(ob, paket) {
  return ob.master.map((r, i) => ({ r, i })).slice(1)
    .filter((x) => str(x.r[CO.STATUS - 1]) === WAITING && str(x.r[CO.PAKET - 1]).toLowerCase() === paket.toLowerCase())
    .map((x) => pendaftarDari(x.r, x.i));
}

/** Ubah antrean -> Pending (slot dipesan) lalu kirim email tagihan ke masing-masing. */
async function tawarkanKe(ob, rows, p, alasan) {
  const tgl = D.tampil(new Date());
  await S.tulisSel(ob.id, O.MASTER, rows.flatMap((x) => [
    { row: x.baris, col: CO.STATUS, value: "Pending" },
    { row: x.baris, col: CO.INFO, value: "[ANTREAN] " + alasan + " " + tgl },
    { row: x.baris, col: CO.HARGA_DAFTAR, value: p.hargaDaftar }
  ]));
  let gagal = 0;
  for (const x of rows) {
    const r = await kirimTagihanPendaftar(ob, { regId: x.id, nama: x.nama, email: x.email, pilihan: [p] }, "Slot " + p.paket + " siap! Silakan lakukan pembayaran - Elcastment");
    if (!r.terkirim) gagal++;
  }
  return gagal;
}

async function adminBukaGrup(input) {
  const ob = await bacaOnboarding();
  const p = semuaPaket(ob.harga).find((x) => x.paket.toLowerCase() === str(input.paket).toLowerCase());
  if (!p) throw new UserError("Layanan tidak ditemukan.");
  const kuota = p.kuota || p.slot || 0;
  if (!(kuota > 0)) throw new UserError("Isi dulu Kuota grup / Slot untuk " + p.paket + " di Layanan & Harga.");
  const antre = barisAntrean(ob, p.paket);
  if (!antre.length) throw new UserError("Waiting list " + p.paket + " kosong.");
  const dipilih = antre.slice(0, kuota);
  // Kapasitas bertambah satu grup; kuota disimpan supaya ukuran grup berikutnya tetap sama.
  const sel = [];
  if (p.slot !== null) sel.push({ row: p.baris, col: 5, value: p.slot + kuota });
  if (!p.kuota) sel.push({ row: p.baris, col: 11, value: kuota });
  if (!str((ob.harga[0] || [])[10])) sel.push({ row: 1, col: 11, value: "Kuota Grup" });
  if (sel.length) await S.tulisSel(ob.id, O.HARGA, sel);
  const gagal = await tawarkanKe(ob, dipilih, p, "grup baru");
  await kirimTelegram(ob.settings, "✅ Grup baru " + p.paket + " dibuka (" + dipilih.length + " orang). Kapasitas slot kini " + (p.slot !== null ? p.slot + kuota : "-") +
    ".\nEmail tagihan sudah dikirim ke: " + dipilih.map((x) => x.nama + " (" + x.id + ")").join(", ") + (gagal ? "\n⚠️ " + gagal + " email gagal terkirim." : ""));
  return { ok: true, pesan: "Grup baru " + p.paket + " dibuka: " + dipilih.length + " orang dikirimi tagihan" + (p.slot !== null ? ", kapasitas slot " + p.slot + " → " + (p.slot + kuota) : "") + "." +
                            (antre.length > dipilih.length ? " Masih " + (antre.length - dipilih.length) + " orang di waiting list." : "") + (gagal ? " " + gagal + " email gagal, hubungi manual." : "") };
}

async function adminTawarkanAntre(input) {
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const p = semuaPaket(ob.harga).find((x) => x.paket.toLowerCase() === str(input.paket).toLowerCase());
  if (!p) throw new UserError("Layanan tidak ditemukan.");
  const s = hitungSlot(bl, ob).per[p.paket];
  if (!(s.sisa > 0)) throw new UserError("Belum ada slot kosong di " + p.paket + ". Gunakan Buka Grup Baru bila sudah membuat akun baru.");
  const antre = barisAntrean(ob, p.paket);
  if (!antre.length) throw new UserError("Waiting list " + p.paket + " kosong.");
  const dipilih = antre.slice(0, Math.min(s.sisa, Math.max(1, parseInt(input.jumlah, 10) || 1)));
  const gagal = await tawarkanKe(ob, dipilih, p, "slot kosong");
  return { ok: true, pesan: "Slot " + p.paket + " ditawarkan ke " + dipilih.map((x) => x.nama + " (" + x.id + ")").join(", ") + ". Email tagihan dikirim." + (gagal ? " Email gagal, hubungi manual." : "") };
}

/** Telegram bila ada slot kosong sementara masih ada yang antre. */
async function kabariSlotKosong(paketList) {
  try {
    const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
    const per = hitungSlot(bl, ob).per;
    for (const nm of paketList) {
      const s = per[nm];
      if (s && s.sisa > 0 && s.antre > 0)
        await kirimTelegram(ob.settings, "🔔 Ada " + s.sisa + " slot kosong di " + nm + ", sementara " + s.antre + " orang di waiting list.\nTawarkan ke antrean pertama di Admin > Pendaftar.");
    }
  } catch (e) { console.log("Cek slot kosong gagal: " + e.message); }
}

/** Tolak satu atau beberapa pendaftaran (uji coba, ganda, dll). Status jadi "Batal", alasan dicatat di kolom Log.
 *  Tidak ada email ke pendaftar. Slot yang tadinya dipesan otomatis kosong lagi. */
async function adminTolakPendaftar(input) {
  const ob = await bacaOnboarding();
  const daftar = Array.isArray(input.item) ? input.item : [];
  if (!daftar.length) throw new UserError("Pilih pendaftaran yang akan ditolak.");
  if (daftar.length > 100) throw new UserError("Maksimal 100 pendaftaran sekali tolak.");
  const alasan = str(input.alasan).slice(0, 120) || "Ditolak admin";
  const stempel = D.tampilJam(new Date());
  const sel2 = [], paketKena = [], id = [];
  daftar.forEach((x) => {
    const baris = parseInt(x.baris, 10), row = ob.master[baris - 1];
    if (!row || baris < 2 || !samaId(row[0], x.regId)) throw new UserError("Data pendaftar berubah (" + str(x.regId) + "). Muat ulang halaman.", 409);
    const st = str(row[CO.STATUS - 1]);
    if (st === "Approved") throw new UserError(str(x.regId) + " sudah aktif sebagai pelanggan, tidak bisa ditolak.", 409);
    if (st === "Batal") return;
    const log = str(row[CO.LOG - 1]);
    sel2.push({ row: baris, col: CO.STATUS, value: "Batal" }, { row: baris, col: CO.LOG, value: (log ? log + "\n" : "") + "[" + stempel + "] Ditolak: " + alasan });
    paketKena.push(str(row[CO.PAKET - 1])); id.push(str(row[0]));
  });
  if (!sel2.length) return { ok: true, pesan: "Pendaftaran yang dipilih sudah berstatus Batal." };
  await S.tulisSel(ob.id, O.MASTER, sel2);
  const nama = semuaPaket(ob.harga).map((x) => x.paket);
  await kabariSlotKosong([...new Set([].concat(...paketKena.map((t) => layananDalam(t, nama))))]);
  return { ok: true, pesan: id.length + " pendaftaran ditolak (" + alasan + "): " + [...new Set(id)].join(", ") + ". Tidak ada email yang dikirim." };
}

async function adminBatalPendaftar(input) {
  const ob = await bacaOnboarding();
  const baris = parseInt(input.baris, 10);
  const row = ob.master[baris - 1];
  if (!row || baris < 2 || !samaId(row[0], input.regId)) throw new UserError("Data pendaftar berubah. Muat ulang halaman.", 409);
  if (str(row[CO.STATUS - 1]) === "Approved") throw new UserError("Pendaftar sudah aktif, tidak bisa dibatalkan di sini.", 409);
  await S.tulisSel(ob.id, O.MASTER, [{ row: baris, col: CO.STATUS, value: "Batal" }]);
  await kabariSlotKosong(layananDalam(row[CO.PAKET - 1], semuaPaket(ob.harga).map((x) => x.paket)));
  return { ok: true, pesan: "Pendaftaran " + input.regId + " ditandai Batal." };
}

async function adminUbahStatus(input, admin) {
  const status = str(input.status);
  if (["Active", "Suspend", "Inactive"].indexOf(status) < 0) throw new UserError("Status tidak dikenal.");
  const bl = await bacaBilling();
  const p = ambilBarisPelanggan(bl, parseInt(input.baris, 10), str(input.id));
  if (p.status === status) return { ok: true, pesan: p.id + " sudah berstatus " + status + "." };
  const now = new Date();
  await S.tulisSel(bl.id, B.MASTER, [{ row: p.baris, col: CB.STATUS, value: status }]);
  let catatan = "";

  if (status === "Suspend") {
    // Penanda kolom M memakai format code.gs V3, sehingga job harian GAS mengenali & mengulang bila gagal.
    const periode = p.paidKey || D.kunci(now);
    const marker = (state, n, info) => [periode, state, n + "x", D.waktuMarker(new Date()), info || "web"].join(" | ");
    if (!emailValid(p.email)) {
      await S.tulisSel(bl.id, B.MASTER, [{ row: p.baris, col: CB.SUSPEND, value: marker("EMAIL_INVALID", 0, "alamat email kosong/tidak valid") }]);
      catatan = " Email suspend tidak dikirim (email tidak valid).";
    } else {
      await S.tulisSel(bl.id, B.MASTER, [{ row: p.baris, col: CB.SUSPEND, value: marker("MENGIRIM", 1) }]);
      let ok = true;
      try {
        await kirimEmail({ to: p.email, subject: "[PEMBERITAHUAN] Langganan Elcastment Ditangguhkan Sementara", nama: "Elcastment Billing",
                           html: render("Email_Suspention", { nama: p.nama, logoUrl: logo(bl.settings) }) });
      } catch (e) { ok = false; }
      await S.tulisSel(bl.id, B.MASTER, [{ row: p.baris, col: CB.SUSPEND, value: marker(ok ? "TERKIRIM" : "GAGAL", 1, ok ? "web" : "web; diulang otomatis oleh GAS") }]);
      catatan = ok ? " Email suspend terkirim." : " Email suspend GAGAL, akan diulang otomatis oleh job harian.";
    }
  } else if (status === "Inactive") {
    if (str(p.goodbye)) catatan = " Email Goodbye sudah pernah dikirim sebelumnya.";
    else if (!emailValid(p.email)) catatan = " Email Goodbye tidak dikirim (email tidak valid).";
    else {
      try {
        await kirimEmail({ to: p.email, subject: "[LANGGANAN BERAKHIR] Terima Kasih Telah Menjadi Bagian dari Elcastment 🤍", nama: "Elcastment Billing",
                           html: render("Email_Goodbye", { nama: p.nama, logoUrl: logo(bl.settings) }) });
        await S.tulisSel(bl.id, B.MASTER, [{ row: p.baris, col: CB.GOODBYE, value: D.dateKeSerial(now), format: "datetime" }]);
        catatan = " Email Goodbye terkirim.";
      } catch (e) { catatan = " Email Goodbye GAGAL terkirim."; }
    }
  }
  await kirimTelegram(bl.settings, "✏️ Status " + p.id + " (" + p.nama + "): " + (p.status || "-") + " → " + status + " oleh " + admin + "." + catatan);
  if (status === "Inactive") await kabariSlotKosong(layananDalam(p.paket, semuaPaket((await bacaOnboarding()).harga).map((x) => x.paket)));
  return { ok: true, pesan: "Status " + p.id + " diubah menjadi " + status + "." + catatan };
}

async function adminUbahPaidUntil(input, admin) {
  const tgl = D.parseTanggal(str(input.tanggal));
  if (!tgl) throw new UserError("Tanggal tidak valid.");
  const bl = await bacaBilling();
  const p = ambilBarisPelanggan(bl, parseInt(input.baris, 10), str(input.id));
  if (input.catatBayar) return perpanjangDenganReceipt(bl, p, tgl, input, admin);
  await S.tulisSel(bl.id, B.MASTER, [{ row: p.baris, col: CB.PAID, value: D.dateKeSerial(tgl), format: "date" }]);
  await kirimTelegram(bl.settings, "✏️ Paid Until " + p.id + ": " + (p.paidUntil ? D.tampil(p.paidUntil) : "-") + " → " + D.tampil(tgl) + " oleh " + admin + ".");
  return { ok: true, pesan: "Paid Until " + p.id + " diubah menjadi " + D.tampil(tgl) + "." };
}

/** Perpanjang manual ke tanggal tertentu + catat Payment_History + kirim e-receipt.
 *  Tanggal boleh sama dengan Paid Until sekarang (untuk mengirim e-receipt yang dulu terlewat). */
async function perpanjangDenganReceipt(bl, p, tgl, input, admin) {
  const durasi = parseInt(input.durasi, 10);
  if (!(durasi >= 1 && durasi <= 24)) throw new UserError("Isi jumlah bulan yang dibayar (1–24).");
  const total = nominalDiterima(input.nominal) || (p.harga || 0) * durasi;
  if (!(total >= 1000)) throw new UserError("Isi nominal yang diterima.");
  const now = new Date();
  const inv = "INV-" + D.stempel(now).slice(0, 8) + "-" + p.id;
  const sel2 = [{ row: p.baris, col: CB.PAID, value: D.dateKeSerial(tgl), format: "date" }, { row: p.baris, col: CB.INV, value: inv }];
  if (input.aktifkan && p.status === "Suspend") sel2.push({ row: p.baris, col: CB.STATUS, value: "Active" });
  await S.tulisSel(bl.id, B.MASTER, sel2);
  await S.tambahBaris(bl.id, B.HIST, [D.dateKeSerial(now), inv, p.id, p.nama, p.paket, durasi, total, D.dateKeSerial(tgl)], { 1: "datetime", 8: "date" });
  const pending = konfirmasiPending(bl, p.id);
  if (pending.length) await S.tulisSel(bl.id, B.KONF, pending.map((k) => ({ row: k.baris, col: 7, value: "Verified" })));
  let emailTerkirim = false;
  try {
    await kirimEmail({
      to: p.email, subject: "[E-Receipt] ElCastment - " + inv, nama: "Elcastment Billing",
      html: render("Email_Invoice_Lunas", { nama: p.nama, userId: p.id, paket: p.paket, durasi, logoUrl: logo(bl.settings), total: D.rupiah(total),
                                             invoiceNo: inv, pembayaranSelanjutnya: D.tampil(tgl), masaAktif: D.tampil(tgl) })
    });
    emailTerkirim = true;
  } catch (e) { console.log("E-receipt gagal: " + e.message); }
  await kirimTelegram(bl.settings, "🟢 PERPANJANG MANUAL (web, " + admin + ")\nUser: " + p.id + "\nDurasi: " + durasi + " Bln · " + D.rupiah(total) + "\nInv: " + inv +
                      "\nPaid Until: " + (p.paidUntil ? D.tampil(p.paidUntil) : "-") + " → " + D.tampil(tgl) + (emailTerkirim ? "" : "\n⚠️ E-receipt gagal terkirim"));
  return { ok: true, pesan: "Paid Until " + p.id + " menjadi " + D.tampil(tgl) + ", pembayaran " + D.rupiah(total) + " tercatat." + (emailTerkirim ? " E-receipt terkirim." : " PERHATIAN: e-receipt gagal terkirim.") };
}

// ---------------------------------------------------------------- admin: layanan, pelanggan, pengaturan, log
/** Buka / tutup pendaftaran satu layanan (kolom D Paket_Pricing) tanpa mengubah isian lain. */
// ---------------------------------------------------------------- layanan bawaan: iCloud+ (dibuat sekali)
// Fitur iCloud+ Indonesia sejak 15 Des 2026: termasuk Apple TV, Apple Arcade & Apple Music Select (stasiun pilihan, bukan katalog penuh).
const FITUR_ICLOUD = ["Penyimpanan 2 TB bersama hingga 6 orang (±330 GB per orang)", "Apple TV: semua film & serial Apple Original",
  "Apple Arcade: 200+ game tanpa iklan & tanpa pembelian dalam app", "Apple Music Select: stasiun musik pilihan tanpa iklan",
  "Apple ID sendiri, foto & file tetap privat", "Relai Pribadi, Sembunyikan Email Saya & Domain Email Kustom",
  "Video Aman HomeKit tanpa batas kamera", "Akses lengkap Undangan Apple"];
const KETENTUAN_ICLOUD = ["Layanan ini Pre-Order: ikut PO gratis, tagihan dikirim setelah 6 peserta terkumpul dan grup Family Sharing dibuat.",
  "Penyimpanan 2 TB adalah ruang bersama dan tidak dikunci per orang oleh Apple. Mohon gunakan maksimal ±330 GB agar semua anggota kebagian.",
  "Apple Music Select hanya berisi stasiun musik pilihan, bukan seluruh katalog lagu. Untuk Apple Music penuh, pilih layanan Apple Music Family.",
  "Apple TV tidak termasuk saluran pihak ketiga. Ketersediaan game Apple Arcade bergantung pada perangkat.",
  "Satu Apple ID hanya bisa berada di satu grup Family Sharing. Pastikan Kakak tidak sedang tergabung di grup keluarga lain.",
  "Bila Kakak sudah berlangganan iCloud+ pribadi, langganan itu berhenti saat pindah ke paket keluarga dan sisa masanya dikembalikan oleh Apple.",
  "Nama dan Apple ID anggota terlihat oleh sesama anggota di daftar Family Sharing."];
// Isi versi pertama (untuk memperbarui baris yang dibuat otomatis sebelum fitur hiburan ditambahkan).
const FITUR_ICLOUD_V1 = "2 TB dipakai bersama hingga 6 orang (Family Sharing)\nBatas wajar ±330 GB per orang\nApple ID sendiri, foto & file tetap privat\nBackup iPhone, iCloud Foto & iCloud Drive\nTermasuk Private Relay & Hide My Email";
const LOGO_ICLOUD = "data:image/webp;base64,UklGRk4LAABXRUJQVlA4WAoAAAAQAAAAnwAAnwAAQUxQSMsCAAABoCOBkiLHepnZS6aCTqGQzXADPsHCCaTbjDcdIa9PsGDN7memAzB/V+rKzPdBMKNQl6uImABMVcwAPFh+MXo54Z0/eTl6sfwAgJngthqA+aPxV+cczPOvxkfzAOx2qADbZ7+RpHvE3RfhTpK/nW0DorMTA47fkQyP5GBmeJB8dwyYzMiA3ffI8OTgpgf53i5gs5AGS+OkBwc6nDleQiNTE8HW90zngHvy+y2ITElVT8jCgS/kiapORUQ7RnDwI9ipyBRUtWPPKuzZqeqNRK1jz0rs2ZnKDUS1Y89q7NmpyrXE0LFnRfbsYHKdBqfsWZU9T9Fcw7DOknWRheuwK9Tmf85gZUb+PG96maFlYXUWtrBLDBvuWR/pvgEDIKqf0Vmhzs9UBTDssbBKC/dggDQfp9eJ58eNoMEqg5UaXEVjaLPUSskWhrm/mbWS/HsOOKCzWp0HQJulXkq2ePIdo16C3z1Zucisl8yLlafprFjPpyNGzQRHb2rnzaR2Jrz3/73/7/1/H8AJo2aCkze182ZUO6On6TXj+XTlIrNeMi9WnnzHqJfgd0/QZqmXki1wQK8X5wEw9zezVpJ/z8HQZqmVki2swSqjVoKraCDNx+l14vlxI4Bhj6VOCvdggKh+Rq8R52eqAsCw4Z71ke4bMPzf0LLUR2ELw6Vq8z9n1Ebkz/Oml8GwzpJ1kYXrMFzd4JR9XfQ8RYNriqFjXxM9O5hcB6Lasa+Hnp2q4Pqi1rGvhZ6dqeCmqtqxr4Oenari5iLaMWL4ItipCKapqidkGbpCnqgqpiuCre+ZPmSe/H4LIpi2NFgaJz2GKpw5XkIjmKEBu++R4Tk86UG+twsYZisGHL8jGR45HBkeJN8dAyaYuQqwffYbSbpH3H0R7iT529k2IIpbaQDmj8ZfnXMwz78aH80DMNxWMQPwYPnF6OXk7pu8HL1YfgDATDBVAFZQOCBcCAAAsDEAnQEqoACgAD5RJpBFI6IhlKrErDgFBLGXxQVsc0X3TskPR+A/K/oD+8ZWL7fnDoAeYN+m3Sz8wHnT/zn9Zvcv/lfUA/pn+v6wr0APLe9kj9v/3O9sDVQsAHlZ/m+WLSN/ciNza439jkfdI6ul1byK0yX+t/871ac+/1R/2/cG/kn9E/0X2z/MV7If2w9l39XBeGxMHd0WP/9UchLAMwXbb0aVM4bUBdZb+Va/YkW+FZWpSNHv5ILrsrKC6V8rLi3RAeF1tjbGhfHB7eaY4P8rR9/tdkWWmG4wQO8VemLJgQsQGEGQ6sza39t2sx1YDPBg5I0nHXes53jGdCTsAas7suGzyqoyQGUDn9IGmePKLFPpLzUjbhfgg3zSUyzpt8CwJEOV/DgeF9FWio4X+UMHHxkZ0/B+ZwISxlAf64AG7ACQx3U8XMLxL+lOg5epezZkebfmecKp8Ge61MlsICZ6WZt119VGXYPtplyTfp87OUNwvms20JUF8IzyhnSuz/czoPkTklJrrbUCm+Nlt/X9bMiAAAD++Z6v0wUj/uLpKneTw6UC+Jrivha/us3Wfl1/zo/6nnnAOsefyli62DqZXZp459MTDPyW5NXQxwF29UKojEcxy3+OivEXtSVMgXr7CtXzWE26MgxkmANf+McHyFpgWx9if/tO4RzgifZyR5mtF07W8bVnaEO08kXqJRJP9gU4fl3jXeixNjbrrR4WHQvFcsjEZSZI/p+WSwmM+VfVo1Qk68tXBoySCk2+m4MK1bwQ1DNFu/oCKTQiU8xYedMW+awhxG+Q7Qn9Qmxg/vhGAHVz4uOor5sFI0NR9LdORvbV8pG9k5wJj1UA0za8Ef7+Pu5HXfn64BCtW/nrjqQjyqgOc9bc+I7CkPBmDhCbXzmwwtNLJOUYlhSSGRUEhQzhAL3uzcj3yycaXs0NZOu8ADRRMDOkfP3Uca/bJBe9XB4shzfhyzrkGj4MnrfCNUlXH/52p86vyRVO7DAuSdIKPY57yOG8Uh/dOzdI5FcAweLcrHhHaz93K/IoInrAgAQ75/LAE1nHGtW2/OI6DwnP5M5uG2k+kxh0wa57U499vkfPxUfrycJLYNqaWqmaZ/qHD3xDLh/SmyVlOe04UHq/2OY/ddN2eZgVB9xZIKWnt3rtnOuPomJJ0+/7kML3dXTA+QvcoMdWb41eph0mrA+wZzFFE5U79oy3vP15f9j9EaSJMyL03AL2a+lymQmivEp9zKBRHim/nWNRQnDi8qkzpUSEzLQnfidxsfl1k4HdClY/kj7k5DowLwaIhXO3VgOqcweGsgw/scyVqjeO9w423W9/smmoeayg4KnZsBo2K6viaql/ZAUe6iXS6w1GX8SBSPhlnmVvnztLdZJbZ8FSv8ZZGB1E1eQN58VrBxgJd9HmKaCzg+GTbPlGV+vahg9UHDexWBs0avREkme8tI2aN7K7I5z7JXM88xXkKCq0pEMK0IJBivxLk+SDMXV/O21orIxV/UIyYaWUh3SsMehjlWPBjUhtaQwaQB0Qg23BYUwJzrPjAv854pPCdWBV2Hh9QMnv4fc/xy8YiBC0AUQhpnTT9qgREjEUon0pMsBxihOae5vJPZxVgAiTttDoIL79/9qT7bl+Fn5KvArrArBXAXBRhRQpysTG+wblqCY4HavriwDlNWInRaUashlro2rxvJCIBEbux2hJ/GJM9pElTLTArqZB/4yjm6uz20/8cxBY1N6CABf9CkYpx4XbPIpiIph68qmSfqoYMHCGzsHO8JetOxyRVfpT0oNnicrJK9Fe+HAM7vG4wGc/UjCTLiiFwO3FaeuSTXcG9LgMRLW9bEFVwUw+PvfLbuPh0SfGIh2g3EbkiV+I70hZ6Hxwm72wGXdXasGY1x2fSyp8cEmcjUMkVTARCI7TCfE02AhCIw6K5CJ2LO0cKbrMvRnlMRj4Lk/oWh8Xo9U/wuHVDEjebjrRwoUeSBPUl2v/bdGPgcPLwHOuKV0Ft6vWj3/KYcEdZMpdym+H3tRjfQ+XzzCvH6yVN8IKPMAkRNNp3pjk/IYePu2McTLE7QUIrPnDtWNwZHNyoBFxSV08ahkJCo05pQjH8ZD9zjGV/PnxkUA2WpDVeyV4rxa8s5ed6JkGujhMblP4nW2c04TwN1SgfxkwFH38SvW3FmlPzz+gaweQ7CIvd0Cr+LYJMfT82kjK8YSKELsrLr17yf86H/VR8ehhHLQn/l7Yq5RoF72uDsC8DjkLlRPiyyd1C3rIF/jgXEXQZulzerYCITW/IZqD7+XWI1DffQ4scEgq0qiG22VVGI/qon5otathTpeLk1vwWXVegZYs1lpSPhSsLoE60IAftZCEnTUy6128DkLcKHoxM4w+3MMGYx253hIbq7HZ+iL89BC6Y8RON/8o8Kx+4rCxFz001fxw2Cy8aVkM7AkwZfqvERVwC39qR8V6Ws5Pp5kOVOFePlscKAHmlhfgENwTy0fDsP/+Cl4Br7jXLCuADJ7IPO3NUACqhVK+uROKTonImSSlT1G9Cwyo+UeCpAcR9qn/9UguGdDRAWVgBUOPPYi3f8gNBtzxcL4T8iEhyPn3ekx2tkBvxfdV/DG2/wEnHf+yqOB9iTZi5Mqmz7phyCwZsuD5xZlKJWyIIafSqShoAD+gzzJOCNshGk5lyFcqTw/t8UREBGBiX+k14Y7Ie+7BSyrY33MtZiCJV63+h6BxGarzFu0MpKXE6Uv4yZa6v3YKIGZbuCwAIqp4v6oZeL00zy+rzTAC7cBHc+m1zVJmkO39hynS8RwhtRhDX4lJhTyt3X0XQfo3uYM3DOfH0NPULQf5jHzMAwflV0E//fApOs/ielAAAA==";
/** Menambahkan layanan iCloud+ 2 TB (Pre-Order) ke Paket_Pricing + template email, SEKALI saja.
 *  Dilewati bila sudah ada layanan bernama "icloud..." atau penanda Settings "LayananICloud" sudah terisi
 *  (jadi bila admin menghapusnya, tidak dibuat ulang). Dipanggil saat halaman Admin dibuka. */
async function pastikanLayananBawaan() {
  const ob = await bacaOnboarding();
  if (!ob.settingsRows) return null;
  const tanda = str(ob.settings.LayananICloud);
  if (/^Ditambahkan otomatis/.test(tanda) && !/v2/.test(tanda)) {
    // Baris buatan otomatis versi pertama: perbarui fitur & ketentuan, hanya bila admin belum mengubahnya.
    const p = semuaPaket(ob.harga).find((x) => x.paket === "iCloud+");
    if (p && p.fitur.join("\n") === FITUR_ICLOUD_V1) {
      await S.tulisSel(ob.id, O.HARGA, [{ row: p.baris, col: 7, value: FITUR_ICLOUD.join("\n") }, { row: p.baris, col: 12, value: KETENTUAN_ICLOUD.join("\n") }]);
    }
    await simpanSetting(ob.id, O.SET, ob.settingsRows, "LayananICloud", tanda + " · v2");
    return p ? { pesan: "Fitur iCloud+ diperbarui (Apple TV, Arcade, Music Select)." } : null;
  }
  if (tanda) return null;
  const tandai = (v) => simpanSetting(ob.id, O.SET, ob.settingsRows, "LayananICloud", v + " " + D.tampil(new Date()));
  if (semuaPaket(ob.harga).some((p) => /icloud/i.test(p.paket))) { await tandai("Sudah ada"); return null; }
  const r = await adminSimpanLayanan({
    baris: 0, paket: "iCloud+", harga: "35000", slot: "0", kuota: "6", resmi: "199000", judul: "iCloud+ 2 TB Sharing", warna: "#0a84ff", logo: LOGO_ICLOUD,
    fitur: FITUR_ICLOUD.join("\n"),
    ketentuan: KETENTUAN_ICLOUD.join("\n"),
    template: {
      subjek: "Undangan iCloud+ 2 TB Sharing - Elcastment",
      pembuka: "Elmin sudah mengirim undangan Family Sharing ke Apple ID Kakak. Terima undangannya supaya penyimpanan iCloud+ 2 TB bisa langsung dipakai.",
      labelDetail: "Apple ID yang diundang", tombol: false,
      langkah: ["Di iPhone/iPad buka Pengaturan, ketuk nama Kakak, lalu Keluarga", "Terima undangan dari Elcastment",
                "Buka Pengaturan > nama Kakak > iCloud, lalu pilih Gunakan Paket Bersama", "Gunakan penyimpanan maksimal ±330 GB agar adil untuk semua anggota"].join("\n"),
      catatan: "Satu Apple ID hanya bisa berada di satu grup Family Sharing."
    }
  });
  const ob2 = await bacaOnboarding();
  await simpanSetting(ob2.id, O.SET, ob2.settingsRows, "LayananICloud", "Ditambahkan otomatis " + D.tampil(new Date()) + " · v2");
  return r;
}

async function adminStatusLayanan(input) {
  const ob = await bacaOnboarding();
  const p = semuaPaket(ob.harga).find((x) => x.baris === parseInt(input.baris, 10));
  if (!p || p.paket.toLowerCase() !== str(input.paket).toLowerCase()) throw new UserError("Data layanan berubah. Muat ulang halaman.", 409);
  const tutup = !!input.tutup;
  await S.tulisSel(ob.id, O.HARGA, [{ row: p.baris, col: 4, value: tutup ? "Tutup" : "Buka" }].concat(str((ob.harga[0] || [])[3]) ? [] : [{ row: 1, col: 4, value: "Status" }]));
  if (!tutup) await kabariSlotKosong([p.paket]);
  return { ok: true, pesan: "Layanan " + p.paket + (tutup ? " ditutup. Tidak tampil di Beranda & Daftar." : " dibuka kembali dan tampil di Beranda.") };
}

async function adminSimpanLayanan(input) {
  const ob = await bacaOnboarding();
  const baris = parseInt(input.baris, 10) || 0;
  const daftar = semuaPaket(ob.harga);
  let paket;
  if (baris) {
    const ada = daftar.find((p) => p.baris === baris);
    if (!ada || ada.paket.toLowerCase() !== str(input.paket).toLowerCase()) throw new UserError("Data layanan berubah. Muat ulang halaman.", 409);
    paket = ada.paket; // nama paket tidak diubah: dipakai sebagai kunci di Billing_Master
  } else {
    paket = str(input.paket).replace(/\s+/g, " ");
    if (!/^[\w .&+-]{2,40}$/.test(paket)) throw new UserError("Nama layanan tidak valid (2–40 huruf/angka).");
    if (daftar.some((p) => p.paket.toLowerCase() === paket.toLowerCase())) throw new UserError("Layanan " + paket + " sudah ada.", 409);
  }
  const harga = Math.round(Number(String(input.harga).replace(/[^\d]/g, "")));
  if (!harga || harga < 1000 || harga > 10000000) throw new UserError("Harga normal minimal Rp1.000. Untuk potongan harga, isi Harga promo di bawahnya.");
  const slotTeks = str(input.slot);
  if (slotTeks !== "" && !/^\d{1,4}$/.test(slotTeks)) throw new UserError("Slot harus angka (kosongkan bila tanpa batas).");
  const status = input.tutup ? "Tutup" : "Buka";
  const qris = str(input.qris);
  if (qris && !/^https:\/\/\S+$/.test(qris)) throw new UserError("Link QRIS harus diawali https://");
  // Tampilan di halaman depan (opsional)
  const logo = str(input.logo);
  if (logo && !logoAman(logo)) {
    if (linkDrive(logo)) throw new UserError("Link Google Drive tidak bisa tampil untuk pengunjung. Unggah gambar logonya langsung, atau pakai link gambar publik lain.");
    throw new UserError(/^data:/.test(logo) ? "Gambar logo terlalu besar atau formatnya tidak didukung. Pakai PNG/JPG/WebP." : "Link logo harus diawali https://");
  }
  const fitur = str(input.fitur).split(/\r?\n/).map((f) => f.trim().slice(0, 80)).filter(Boolean);
  if (fitur.length > 8) throw new UserError("Maksimal 8 baris fitur.");
  const warna = str(input.warna);
  if (warna && !/^#[0-9a-f]{6}$/i.test(warna)) throw new UserError("Warna tidak valid.");
  const resmi = input.resmi === undefined || str(input.resmi) === "" ? "" : Math.round(Number(String(input.resmi).replace(/[^\d]/g, "")));
  if (resmi !== "" && !(resmi >= 0 && resmi <= 100000000)) throw new UserError("Harga resmi tidak valid.");
  const namaTampil = str(input.judul).slice(0, 40);
  const kuotaTeks = str(input.kuota);
  if (kuotaTeks && !/^\d{1,3}$/.test(kuotaTeks)) throw new UserError("Kuota grup harus angka.");
  const ketentuan = str(input.ketentuan).split(/\r?\n/).map((f) => f.trim().slice(0, 200)).filter(Boolean);
  if (ketentuan.length > 8) throw new UserError("Maksimal 8 baris ketentuan.");
  // Promo bulan pertama untuk pendaftar baru
  const promoTeks = str(input.promo).replace(/[^\d]/g, "");
  const promo = promoTeks === "" ? "" : Number(promoTeks);
  if (promo !== "" && (promo < 1000 || promo >= harga)) throw new UserError("Harga promo harus minimal Rp1.000 dan lebih kecil dari harga normal (" + D.rupiah(harga) + ").");
  const promoSampai = str(input.promoSampai) ? D.parseTanggal(str(input.promoSampai)) : null;
  if (str(input.promoSampai) && !promoSampai) throw new UserError("Tanggal akhir promo tidak valid.");
  if (promo !== "" && !promoSampai) throw new UserError("Isi tanggal berakhirnya promo.");
  const labelPromo = str(input.labelPromo).slice(0, 30);

  // Judul kolom D-J (sekali saja)
  const judul = ob.harga[0] || [];
  const sel = [];
  JUDUL_HARGA.forEach((j, c) => { if (c >= 3 && !str(judul[c])) sel.push({ row: 1, col: c + 1, value: j }); });
  const nilai = [harga, qris, status, slotTeks === "" ? "" : Number(slotTeks), logo, fitur.join("\n"), warna, resmi, namaTampil, kuotaTeks === "" ? "" : Number(kuotaTeks),
                 ketentuan.join("\n"), promo, promoSampai ? D.dateKeSerial(promoSampai) : "", labelPromo];
  if (baris) nilai.forEach((v, j) => sel.push(Object.assign({ row: baris, col: j + 2, value: v }, j + 2 === 14 && v !== "" ? { format: "date" } : {})));
  if (sel.length) await S.tulisSel(ob.id, O.HARGA, sel);
  if (!baris) await S.tambahBaris(ob.id, O.HARGA, [paket].concat(nilai), promoSampai ? { 14: "date" } : undefined);

  // Template email Akun Aktif
  const t = input.template || {};
  const barisTpl = [paket, str(t.subjek), str(t.pembuka), str(t.labelDetail) || "Link/Akun", t.tombol ? "Ya" : "Tidak", str(t.teksTombol),
                    str(t.infoLabel), str(t.infoIsi), str(t.langkah), str(t.catatan)];
  if (!ob.adaTpl) await S.pastikanSheet(ob.id, O.TPL, TPL_HEADER);
  const iTpl = (ob.tpl || []).findIndex((r, i) => i > 0 && str(r[0]).toLowerCase() === paket.toLowerCase());
  if (iTpl > 0) await S.tulisSel(ob.id, O.TPL, barisTpl.slice(1).map((v, j) => ({ row: iTpl + 1, col: j + 2, value: v })));
  else await S.tambahBaris(ob.id, O.TPL, barisTpl);

  // Opsional: terapkan harga baru ke pelanggan yang masih berlangganan paket ini
  let diubah = 0;
  if (input.terapkan) {
    const bl = await bacaBilling();
    const sel2 = [];
    bl.master.slice(1).forEach((r, i) => {
      if (str(r[CB.PAKET - 1]).toLowerCase() === paket.toLowerCase() && str(r[CB.STATUS - 1]) !== "Inactive" && Number(r[CB.HARGA - 1]) !== harga) sel2.push({ row: i + 2, col: CB.HARGA, value: harga });
    });
    if (sel2.length) await S.tulisSel(bl.id, B.MASTER, sel2);
    diubah = sel2.length;
  }
  await kabariSlotKosong([paket]);
  return { ok: true, pesan: "Layanan " + paket + " disimpan (" + D.rupiah(harga) + ", " + status + (slotTeks !== "" ? ", slot " + slotTeks : "") + ")." +
                            (input.terapkan ? " Harga " + diubah + " pelanggan diperbarui mulai tagihan berikutnya." : "") };
}

async function adminTambahPelanggan(input) {
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const userId = str(input.userId).toUpperCase();
  if (!/^[A-Z0-9-]{2,20}$/.test(userId)) throw new UserError("User ID tidak valid (huruf, angka, tanda -).");
  if (cariPelanggan(bl, userId)) throw new UserError("User ID " + userId + " sudah dipakai.", 409);
  const nama = str(input.nama).slice(0, 100);
  const email = str(input.email).toLowerCase();
  if (nama.length < 2) throw new UserError("Nama wajib diisi.");
  if (!emailValid(email)) throw new UserError("Email tidak valid.");
  const pk = semuaPaket(ob.harga).find((x) => x.paket.toLowerCase() === str(input.paket).toLowerCase());
  if (!pk) throw new UserError("Paket tidak dikenal.");
  const harga = Math.round(Number(String(input.harga || "").replace(/[^\d]/g, ""))) || pk.harga;
  const paid = D.parseTanggal(str(input.paidUntil));
  if (!paid) throw new UserError("Tanggal Paid Until wajib diisi.");
  const judulD = str((bl.master[0] || [])[CB.D - 1]);
  await S.tambahBaris(bl.id, B.MASTER, [userId, nama, email, /wa|whats|hp|telp|phone|kontak/i.test(judulD) ? str(input.wa) : "", pk.paket, harga,
                                        D.dateKeSerial(paid), "Active", "", "", "", "", ""], { 7: "date" });
  return { ok: true, pesan: "Pelanggan " + userId + " (" + nama + ") ditambahkan, aktif sampai " + D.tampil(paid) + ". Tidak ada email yang dikirim." };
}

/** Tambah/kurangi layanan seorang pelanggan (satu User ID bisa berisi beberapa layanan, dipisah koma).
 *  Paid Until tidak berubah; iuran baru berlaku untuk tagihan berikutnya. Slot layanan yang ditambah dicek dulu. */
async function adminUbahLayanan(input) {
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const p = ambilBarisPelanggan(bl, parseInt(input.baris, 10), str(input.id));
  if (p.status === "Inactive") throw new UserError("Pelanggan " + p.id + " sudah berhenti (Inactive). Aktifkan dulu bila ingin mengubah layanannya.", 409);
  const paket = semuaPaket(ob.harga), nama = paket.map((x) => x.paket);
  const dipilih = [...new Set((Array.isArray(input.layanan) ? input.layanan : []).map(str).filter(Boolean))];
  if (!dipilih.length) throw new UserError("Pilih minimal satu layanan. Bila pelanggan berhenti dari semua layanan, ubah statusnya ke Inactive.");
  const baru = dipilih.map((n) => { const k = paket.find((x) => x.paket.toLowerCase() === n.toLowerCase()); if (!k) throw new UserError("Layanan " + n + " tidak dikenal."); return k; });
  const lama = layananDalam(p.paket, nama).map((n) => n.toLowerCase());
  const tambah = baru.filter((k) => lama.indexOf(k.paket.toLowerCase()) < 0);
  const kurang = layananDalam(p.paket, nama).filter((n) => !baru.some((k) => k.paket.toLowerCase() === n.toLowerCase()));
  if (!tambah.length && !kurang.length && input.harga === undefined) throw new UserError("Tidak ada perubahan layanan.");
  // Slot layanan yang ditambahkan harus masih ada (kecuali admin sengaja menambah walau penuh).
  const slot = hitungSlot(bl, ob).per;
  const penuh = tambah.filter((k) => slot[k.paket] && slot[k.paket].sisa === 0);
  if (penuh.length && !input.paksa) throw new UserError("Slot " + penuh.map((k) => k.paket).join(", ") + " sudah penuh. Buka grup baru / tambah Slot di Layanan & Harga, atau centang \"Tambahkan walau slot penuh\".", 409);
  const saran = baru.reduce((t, k) => t + (k.harga || 0), 0);
  const hargaIn = input.harga === undefined || input.harga === "" ? saran : Math.round(Number(String(input.harga).replace(/[^\d]/g, "")));
  if (!(hargaIn >= 1000)) throw new UserError("Iuran per bulan tidak valid (minimal Rp1.000).");
  const teks = baru.map((k) => k.paket).join(", ");
  await S.tulisSel(bl.id, B.MASTER, [{ row: p.baris, col: CB.PAKET, value: teks }, { row: p.baris, col: CB.HARGA, value: hargaIn }]);
  const ringkas = (tambah.length ? "+ " + tambah.map((k) => k.paket).join(", ") : "") + (tambah.length && kurang.length ? " · " : "") + (kurang.length ? "− " + kurang.join(", ") : "");
  await kirimTelegram(bl.settings, "🔁 UBAH LAYANAN (web)\nUser: " + p.id + " (" + p.nama + ")\n" + (ringkas || "Iuran saja") + "\nLayanan: " + teks +
                      "\nIuran: " + D.rupiah(p.harga) + " → " + D.rupiah(hargaIn) + "\nPaid Until tetap: " + (p.paidUntil ? D.tampil(p.paidUntil) : "-"));
  if (kurang.length) await kabariSlotKosong(kurang);
  return { ok: true, pesan: "Layanan " + p.id + " sekarang: " + teks + " (" + D.rupiah(hargaIn) + "/bulan)." + (ringkas ? " Perubahan: " + ringkas + "." : "") +
                       " Paid Until tetap " + (p.paidUntil ? D.tampil(p.paidUntil) : "-") + "; iuran baru berlaku untuk tagihan berikutnya." +
                       (tambah.length ? " Jangan lupa kirim akses layanan baru ke pelanggan." : "") };
}

async function adminEditPelanggan(input) {
  const bl = await bacaBilling();
  const p = ambilBarisPelanggan(bl, parseInt(input.baris, 10), str(input.id));
  const nama = str(input.nama).slice(0, 100);
  const email = str(input.email).toLowerCase();
  const harga = Math.round(Number(String(input.harga).replace(/[^\d]/g, "")));
  if (nama.length < 2) throw new UserError("Nama wajib diisi.");
  if (!emailValid(email)) throw new UserError("Email tidak valid.");
  if (!harga) throw new UserError("Harga tidak valid.");
  await S.tulisSel(bl.id, B.MASTER, [{ row: p.baris, col: CB.NAMA, value: nama }, { row: p.baris, col: CB.EMAIL, value: email }, { row: p.baris, col: CB.HARGA, value: harga }]);
  const ubah = [];
  if (nama !== p.nama) ubah.push("nama");
  if (email !== p.email) ubah.push("email " + p.email + " → " + email);
  if (harga !== p.harga) ubah.push("harga " + D.rupiah(p.harga) + " → " + D.rupiah(harga));
  return { ok: true, pesan: "Data " + p.id + " disimpan" + (ubah.length ? " (" + ubah.join(", ") + ")." : " (tidak ada perubahan).") };
}

async function simpanSetting(id, judul, rows, kunci, nilai) {
  const i = (rows || []).findIndex((r) => str(r[0]) === kunci);
  if (i >= 0) await S.tulisSel(id, judul, [{ row: i + 1, col: 2, value: nilai }]);
  else await S.tambahBaris(id, judul, [kunci, nilai]);
}

async function adminPengaturan(input) {
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  if (!bl.settingsRows || !ob.settingsRows) throw new UserError("Sheet Settings tidak ditemukan.");
  const pesan = [];
  if (input.autoSuspendMode !== undefined) {
    const mode = input.autoSuspendMode === "LIVE" ? "LIVE" : "DRY_RUN";
    await simpanSetting(bl.id, B.SET, bl.settingsRows, "AutoSuspendMode", mode);
    pesan.push("Suspend otomatis: " + (mode === "LIVE" ? "AKTIF (LIVE)" : "uji coba (DRY_RUN)"));
  }
  if (input.qrisUrl !== undefined) {
    const q = str(input.qrisUrl);
    if (q && !/^https:\/\/\S+$/.test(q)) throw new UserError("Link QRIS harus diawali https://");
    await simpanSetting(bl.id, B.SET, bl.settingsRows, "QrisURL", q);
    await simpanSetting(ob.id, O.SET, ob.settingsRows, "QrisURL", q);
    pesan.push("QRIS diperbarui di kedua spreadsheet");
  }
  if (input.midtrans !== undefined || input.qrisManual !== undefined || input.biayaVA !== undefined) {
    const ubah = [];
    if (input.midtrans !== undefined) ubah.push(["Midtrans", input.midtrans ? "Ya" : "Tidak"]);
    if (input.qrisManual !== undefined) ubah.push(["QrisManual", input.qrisManual ? "Ya" : "Tidak"]);
    if (input.biayaVA !== undefined) {
      const b = K.angka(input.biayaVA);
      if (b < 0 || b > 50000) throw new UserError("Biaya VA tidak valid.");
      ubah.push(["BiayaVA", b]);
    }
    for (const [kunci, v] of ubah) {
      const [b3, o3] = await Promise.all([bacaBilling(), bacaOnboarding()]);
      await simpanSetting(b3.id, B.SET, b3.settingsRows, kunci, v);
      await simpanSetting(o3.id, O.SET, o3.settingsRows, kunci, v);
    }
    pesan.push("Pengaturan Midtrans disimpan (" + ubah.map((x) => x[0] + " = " + x[1]).join(", ") + ")");
  }
  if (input.kodeUnik !== undefined) {
    const v = input.kodeUnik ? "Ya" : "Tidak";
    const [bl2, ob2] = await Promise.all([bacaBilling(), bacaOnboarding()]);
    await simpanSetting(bl2.id, B.SET, bl2.settingsRows, "KodeUnik", v);
    await simpanSetting(ob2.id, O.SET, ob2.settingsRows, "KodeUnik", v);
    pesan.push(input.kodeUnik ? "Kode unik AKTIF: nominal transfer + angka dari User ID" : "Kode unik nonaktif: nominal transfer sama dengan tagihan");
  }
  if (input.qrisDinamis !== undefined) {
    const v = input.qrisDinamis ? "Ya" : "Tidak";
    const [bl2, ob2] = await Promise.all([bacaBilling(), bacaOnboarding()]);
    await simpanSetting(bl2.id, B.SET, bl2.settingsRows, "QrisDinamis", v);
    await simpanSetting(ob2.id, O.SET, ob2.settingsRows, "QrisDinamis", v);
    pesan.push(input.qrisDinamis ? "QRIS dinamis AKTIF: nominal otomatis terisi" : "QRIS dinamis nonaktif: memakai gambar QRIS statis");
  }
  return { ok: true, pesan: pesan.join(". ") + "." };
}

// ---------------------------------------------------------------- admin: pengingat tagihan & keuangan
/** Nomor WA -> format internasional 62xxxxxxxx. Kosong bila bukan nomor HP. */
function nomorWa(v) {
  let n = str(v).replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (/^0/.test(n)) n = "62" + n.slice(1);
  else if (/^8/.test(n)) n = "62" + n;
  return /^628\d{7,12}$/.test(n) ? n : "";
}

/** Pesan WA singkat (teks disetujui pemilik, 30/11/2026). */
function teksPengingatWa(p, batas, lewat, kode) {
  const tgl = D.tampilTanggalPanjang;
  return "Assalamu'alaikum Kak " + namaDepan(p.nama) + " 👋\n\n" +
    "Semoga dalam keadaan sehat, pesan ini dikirimkan secara otomatis dikarenakan Elmin belum menerima konfirmasi pembayaran tagihan *Elcastment* Kakak:\n" +
    "• Layanan: " + p.paket + "\n• User ID: " + p.id + "\n• Tagihan: *" + D.rupiah(p.harga).replace("Rp ", "Rp") + "*\n" +
    (kode ? "• Nominal transfer: *" + D.rupiah(p.harga + kode).replace("Rp ", "Rp") + "* (termasuk kode unik)\n" : "") +
    "• Jatuh tempo: " + tgl(p.paidUntil) + "\n\n" +
    (lewat ? "Batas pembayaran *" + tgl(batas) + "* sudah terlewati, layanan dapat ditangguhkan sewaktu-waktu. Mohon segera diselesaikan ya Kak."
           : "Mohon diselesaikan sebelum *" + tgl(batas) + "* agar layanan tidak ditangguhkan ya Kak.") +
    (kode ? " Mohon bayar tepat sesuai nominal transfer di atas, Kakak tidak perlu konfirmasi manual lagi." : "") +
    " Jika Kakak sudah bayar, abaikan pesan ini ya Kak, Elmin segera memverifikasinya.\n\n" +
    "Lihat tagihan & QRIS di sini:\n" + situs() + "/konfirmasi?id=" + encodeURIComponent(p.id) + "\n\nTerima kasih 🙏\n— Elmin";
}

/** Pengingat terakhir untuk User ID dari Web_Log, mis. "29/11/2026 10:00 (WA)". */
function pengingatTerakhir(logRows, id) {
  const re = new RegExp("(^|[^A-Z0-9])" + str(id).replace(/[^A-Za-z0-9]/g, "") + "([^A-Z0-9]|$)", "i");
  for (let i = logRows.length - 1; i >= 1; i--) {
    const r = logRows[i];
    if (/^Pengingat/i.test(str(r[2])) && re.test(str(r[3]))) {
      const t = D.parseTanggal(r[0]);
      return (t ? D.tampilJam(t) : str(r[0])) + (/wa/i.test(str(r[2])) ? " (WA)" : " (Email)");
    }
  }
  return "";
}

async function adminKirimPengingat(input) {
  const bl = await bacaBilling();
  const p = ambilBarisPelanggan(bl, Number(input.baris), str(input.id));
  if (p.status === "Inactive") throw new UserError(p.id + " sudah berhenti berlangganan.");
  if (!emailValid(p.email)) throw new UserError("Email " + p.id + " tidak valid. Perbaiki dulu di menu Pelanggan, atau kirim lewat WA.");
  const linkKonfirmasi = situs() + "/konfirmasi?id=" + encodeURIComponent(p.id);
  try {
    await kirimEmail({
      to: p.email, subject: "[PENGINGAT] Tagihan Iuran Bulanan - " + p.id, nama: "Elcastment Billing",
      html: render("Reminder_Email_Tagihan_Rutin", Object.assign(varBayarEmail(bl.settings, p.id), { nama: p.nama, userId: p.id, paket: p.paket, harga: D.rupiah(p.harga),
                                                     kodeUnik: kodeDari(bl.settings, p.id), nominalBayar: D.rupiah(p.harga + kodeDari(bl.settings, p.id)),
                                                     logoUrl: logo(bl.settings), qrisUrl: qrisNominal(bl.settings, p.harga + kodeDari(bl.settings, p.id), bl.settings.QrisURL), linkKonfirmasi }))
    });
  } catch (e) {
    console.log("Pengingat gagal: " + e.message);
    throw new UserError("Email pengingat gagal terkirim (" + e.message.slice(0, 80) + "). Silakan coba lagi.", 502);
  }
  return { ok: true, pesan: "Email pengingat terkirim ke " + p.id + " (" + p.nama + ")." };
}

/** Cocokkan nominal yang masuk (mis. dari notifikasi GoPay Merchant) dengan tagihan + kode unik. */
async function adminCariNominal(input) {
  const n = Math.round(Number(String(input.nominal || "").replace(/[^\d]/g, "")));
  if (!(n >= 1000)) throw new UserError("Masukkan nominal yang diterima, mis. 45024.");
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  const hasil = [];
  bl.master.slice(1).forEach((r, i) => {
    const p = pelangganDari(r, i + 1);
    if (!p.id || p.status === "Inactive" || !(p.harga > 0)) return;
    const kode = kodeDari(bl.settings, p.id);
    DURASI_ADMIN.forEach((d) => {
      // Cocok dengan kode unik (pasti orangnya), atau tanpa kode unik (mis. bayar sebelum email tagihan: perlu dicek).
      const denganKode = kode && p.harga * d + kode === n, tanpaKode = p.harga * d === n;
      if (denganKode || tanpaKode) hasil.push({ tipe: "pelanggan", baris: p.baris, id: p.id, nama: p.nama, paket: p.paket, status: p.status, durasi: d, harga: p.harga,
        kode: denganKode ? kode : 0, tanpaKode: !denganKode,
        paidUntil: p.paidUntil ? D.tampil(p.paidUntil) : "-", sampai: D.tampil(D.hitungPembayaranSelanjutnya(d, p.paidUntil, new Date())) });
    });
  });
  const hp = daftarPaket(ob.harga), grup = {};
  ob.master.slice(1).forEach((r, i) => {
    const x = pendaftarDari(r, i + 1);
    if (!x.id || x.status !== "Pending") return;
    (grup[x.id] = grup[x.id] || []).push(x);
  });
  Object.keys(grup).forEach((id) => {
    const rows = grup[id], kode = kodeDari(ob.settings, id);
    const total = rows.reduce((a, x) => a + hargaPendaftar(hp, x), 0);
    if (total + kode === n || total === n) hasil.push({ tipe: "pendaftar", id, nama: rows[0].nama, paket: rows.map((x) => x.paket).join(" + "), total, kode: total + kode === n ? kode : 0, tanpaKode: total + kode !== n });
  });
  // Yang cocok dengan kode unik paling atas; yang tanpa kode bisa lebih dari satu orang.
  hasil.sort((a, b) => (a.tanpaKode ? 1 : 0) - (b.tanpaKode ? 1 : 0));
  return { ok: true, nominal: n, hasil, pesan: hasil.length ? "" : "Tidak ada tagihan yang cocok dengan " + D.rupiah(n) + ". Bila Kakak tahu siapa yang membayar, buka menu Pelanggan → Verifikasi manual, pilih jumlah bulan, lalu isi Nominal diterima " + D.rupiah(n) + "." };
}

/** Tombol WA hanya membuka WhatsApp admin; ini sekadar mencatat di log. */
async function adminCatatPengingatWa(input) {
  const id = str(input.id).toUpperCase();
  if (!/^[A-Z0-9-]{2,20}$/.test(id)) throw new UserError("User ID tidak valid.");
  return { ok: true, pesan: "Pengingat WA dibuka untuk " + id + "." };
}

async function adminKeuangan(input) {
  const bl = await bacaBilling();
  if (!bl.settingsRows) throw new UserError("Sheet Settings tidak ditemukan.");
  const pesan = [];
  if (Array.isArray(input.pengeluaran)) {
    const baru = input.pengeluaran.map((p) => ({ layanan: str(p.layanan).slice(0, 60), biaya: K.angka(p.biaya), tanggal: parseInt(p.tanggal, 10), aktif: p.aktif !== false, catatan: str(p.catatan).slice(0, 200) }))
      .filter((p) => p.layanan);
    if (baru.length > 30) throw new UserError("Maksimal 30 baris pengeluaran.");
    baru.forEach((p) => {
      if (p.biaya < 0 || p.biaya > 100000000) throw new UserError("Biaya " + p.layanan + " tidak valid.");
      if (!(p.tanggal >= 1 && p.tanggal <= 31)) throw new UserError("Tanggal auto-debet " + p.layanan + " harus 1-31.");
    });
    await S.pastikanSheet(bl.id, K.SHEET, K.HEADER);
    const lama = (bl.pengeluaranRows || []).length;
    const sel2 = [];
    for (let i = 0; i < Math.max(baru.length, lama - 1); i++) {
      const p = baru[i];
      const v = p ? [p.layanan, p.biaya, p.tanggal, p.aktif ? "Ya" : "Tidak", p.catatan] : ["", "", "", "", ""];
      v.forEach((x, c) => sel2.push({ row: i + 2, col: c + 1, value: x }));
    }
    await S.tulisSel(bl.id, K.SHEET, sel2);
    pesan.push(baru.length + " langganan tersimpan (total " + D.rupiah(baru.filter((p) => p.aktif).reduce((a, p) => a + p.biaya, 0)) + "/bulan)");
  }
  if (input.ownerUserId !== undefined) {
    const o = str(input.ownerUserId).toUpperCase();
    if (o && !/^[A-Z0-9-]{2,20}$/.test(o)) throw new UserError("User ID pemilik tidak valid.");
    const bl3 = await bacaBilling();
    await simpanSetting(bl3.id, B.SET, bl3.settingsRows, "OwnerUserId", o || "-");
    pesan.push(o ? "Pembayaran " + o + " tidak dihitung sebagai pendapatan" : "Semua pembayaran dihitung sebagai pendapatan");
  }
  if (!pesan.length) throw new UserError("Tidak ada yang disimpan.");
  return { ok: true, pesan: pesan.join(". ") + "." };
}

// ---------------------------------------------------------------- Midtrans: buat pembayaran & terima notifikasi
async function buatPembayaran(input) {
  const id = str(input.id).toUpperCase();
  const metode = str(input.metode) === "va" ? "va" : "qris";
  const [bl, ob] = await Promise.all([bacaBilling(), bacaOnboarding()]);
  if (!midtransAktif(bl.settings)) throw new UserError("Pembayaran otomatis belum aktif. Silakan bayar lewat QRIS lalu tekan konfirmasi.");
  let o;
  const p = id && cariPelanggan(bl, id);
  if (p) {
    if (p.status === "Inactive") throw new UserError("Langganan ini sudah tidak aktif. Silakan hubungi Elmin untuk berlangganan kembali.");
    const durasi = DURASI.indexOf(parseInt(input.durasi, 10)) >= 0 ? parseInt(input.durasi, 10) : 1;
    o = { tipe: "pelanggan", id: p.id, nama: p.nama, email: p.email, paket: p.paket, durasi, tagihan: p.harga * durasi };
  } else {
    const rows = id ? cariPendaftarSemua(ob, id) : [];
    if (!rows.length) throw new UserError("ID tidak ditemukan. Pastikan sama persis dengan yang ada di email.", 404);
    const tunggu = rows.filter((r) => r.status === "Pending");
    if (!tunggu.length) {
      if (rows.some((r) => r.status === "Payment Confirmed")) throw new UserError("Pembayaran untuk ID ini sudah Elmin terima. Mohon ditunggu, akses sedang diproses ya Kak.", 409);
      throw new UserError("Pendaftaran ini berstatus " + rows[0].status + ". Silakan hubungi Elmin.", 409);
    }
    const hp = daftarPaket(ob.harga);
    const tagihan = tunggu.reduce((a, x) => a + hargaPendaftar(hp, x), 0);
    o = { tipe: "pendaftar", id: rows[0].id, nama: rows[0].nama, email: rows[0].email, paket: tunggu.map((x) => x.paket).join(" + "), durasi: 1, tagihan };
  }
  if (!(o.tagihan >= 1000)) throw new UserError("Nominal tagihan belum tersedia. Silakan hubungi Elmin.");
  const biaya = metode === "va" ? biayaVA(bl.settings) : 0;
  const total = o.tagihan + biaya;

  // Pakai ulang link yang sama (≤ 12 jam) agar tidak menumpuk order bila tombol ditekan berkali-kali.
  const batas = Date.now() - 12 * 3600 * 1000;
  const lama = bl.orderRows.slice(1).reverse().find((r) => samaId(r[3], o.id) && Number(r[5]) === o.durasi && str(r[9]) === metode &&
    Number(r[8]) === total && /^(DIBUAT|MENUNGGU)$/.test(str(r[10])) && str(r[13]) && (D.parseTanggal(r[1]) || new Date(0)).getTime() >= batas);
  if (lama) {
    // Tanya Midtrans dulu: link lama bisa saja sudah dibayar tapi notifikasinya terlewat.
    let n = null;
    try { n = await M.cekStatus(str(lama[0])); } catch (e) { console.log("Cek status order lama gagal: " + e.message); n = { gagal: true }; }
    const st = n && n.transaction_status ? M.statusDari(n) : "";
    if (st === "LUNAS") {
      await prosesStatusMidtrans(n);
      return { ok: true, sudahLunas: true, orderId: str(lama[0]), total,
               pesan: "Pembayaran " + o.id + " sebelumnya sudah lunas dan kini sudah tercatat. E-receipt dikirim ke email Kakak." };
    }
    if (n && !n.gagal && (st === "MENUNGGU" || !n.transaction_status)) return { ok: true, redirect_url: str(lama[13]), orderId: str(lama[0]), total };
    if (st) await prosesStatusMidtrans(n); // kedaluwarsa/batal -> catat statusnya, lalu buat order baru
  }

  // Unik walau ditekan bersamaan: ID-durasi-metode-waktu-acak (maks. 50 karakter sesuai batas Midtrans).
  const orderId = (o.id + "-" + o.durasi + "B-" + metode.toUpperCase() + "-" + D.stempel(new Date()) + require("crypto").randomBytes(2).toString("hex").toUpperCase()).slice(-50);
  const items = [{ id: "langganan", name: (o.paket + " " + o.durasi + " bln").slice(0, 50), price: o.tagihan, quantity: 1 }];
  if (biaya) items.push({ id: "biaya-va", name: "Biaya layanan transfer bank", price: biaya, quantity: 1 });
  let r;
  try {
    r = await M.buatTransaksi({ orderId, gross: total, items, nama: o.nama, email: emailValid(o.email) ? o.email : "", metode,
                                finishUrl: situs() + "/konfirmasi?id=" + encodeURIComponent(o.id) + "&bayar=selesai" });
  } catch (e) {
    console.log("Midtrans gagal: " + e.message);
    throw new UserError("Pembayaran otomatis sedang bermasalah. Silakan coba lagi sebentar lagi, atau bayar lewat QRIS lalu tekan konfirmasi.", 502);
  }
  await S.pastikanSheet(bl.id, ORDER, HEADER_ORDER);
  await S.tambahBaris(bl.id, ORDER, [orderId, D.dateKeSerial(new Date()), o.tipe, o.id, o.nama, o.durasi, o.tagihan, biaya, total, metode, "DIBUAT", "", "", r.redirect_url], { 2: "datetime" });
  return { ok: true, redirect_url: r.redirect_url, orderId, total };
}

/** Webhook Midtrans. Selalu menjawab 200 untuk notifikasi sah agar Midtrans tidak mengulang tanpa henti. */
async function notifMidtrans(n) {
  if (!M.signatureValid(n)) {
    console.log("Notifikasi Midtrans ditolak (signature): order " + String(n && n.order_id).slice(0, 60) + (M.signatureTerpasang() ? "" : " | MIDTRANS_SIGNATURE_KEY belum diisi"));
    throw new UserError("Signature tidak valid.", 403);
  }
  return prosesStatusMidtrans(n);
}

/** Admin: tanya status order ke Midtrans lalu proses seperti notifikasi (untuk notifikasi yang terlewat). */
async function adminCekMidtrans(input) {
  const orderId = str(input.orderId);
  if (!/^[A-Za-z0-9-]{5,50}$/.test(orderId)) throw new UserError("Order ID tidak valid.");
  if (!M.siap()) throw new UserError("Kunci Midtrans belum terpasang.");
  let n;
  try { n = await M.cekStatus(orderId); } catch (e) { throw new UserError("Gagal menghubungi Midtrans (" + e.message + "). Coba lagi.", 502); }
  if (String(n.status_code) === "404" || !n.transaction_status) return { ok: true, pesan: "Order " + orderId + " belum dibayar / belum ada transaksi di Midtrans." };
  const h = await prosesStatusMidtrans(n);
  return { ok: true, pesan: "Status Midtrans: " + n.transaction_status + ". " + h.pesan + "." };
}

async function prosesStatusMidtrans(n) {
  const status = M.statusDari(n);
  const bl = await bacaBilling();
  const i = bl.orderRows.findIndex((r, k) => k > 0 && str(r[0]) === str(n.order_id));
  if (i < 1) { console.log("Notifikasi Midtrans untuk order tak dikenal: " + n.order_id); return { ok: true, pesan: "Order tidak dikenal" }; }
  const o = bl.orderRows[i], baris = i + 1;
  const tulis = (st, ket) => S.tulisSel(bl.id, ORDER, [{ row: baris, col: 11, value: st }, { row: baris, col: 12, value: D.dateKeSerial(new Date()), format: "datetime" }]
    .concat(ket !== undefined ? [{ row: baris, col: 13, value: String(ket).slice(0, 300) }] : []));
  const lama = str(o[10]);
  if (/^(LUNAS|MEMPROSES|PERLU_CEK)$/.test(lama)) return { ok: true, pesan: "Sudah diproses (" + lama + ")" };
  if (!status) return { ok: true, pesan: "Status diabaikan" };
  const ket = str(n.payment_type) + (n.transaction_id ? " · " + str(n.transaction_id) : "");
  if (status !== "LUNAS") { await tulis(status, ket); return { ok: true, pesan: "Status " + status }; }

  const tipe = str(o[2]), id = str(o[3]), durasi = Number(o[5]) || 1, tagihan = Number(o[6]) || 0, total = Number(o[8]) || 0;
  if (Math.round(Number(n.gross_amount)) !== total) {
    await tulis("PERLU_CEK", "Nominal Midtrans " + n.gross_amount + " ≠ order " + total + " · " + ket);
    await kirimTelegram(bl.settings, "⚠️ Midtrans: nominal tidak cocok untuk " + id + " (order " + n.order_id + "). Mohon cek manual.");
    return { ok: true, pesan: "Nominal tidak cocok" };
  }
  await tulis("MEMPROSES", ket); // klaim dulu supaya notifikasi ganda tidak memproses dua kali
  try {
    if (tipe === "pelanggan") {
      const p = cariPelanggan(bl, id);
      if (!p) throw new Error("User ID " + id + " tidak ditemukan di Billing_Master");
      const hasil = await setujuiPembayaran(bl, p, durasi, true, "Midtrans otomatis", tagihan / durasi);
      const pending = konfirmasiPending(bl, p.id);
      if (pending.length) await S.tulisSel(bl.id, B.KONF, pending.map((k) => ({ row: k.baris, col: 7, value: "Verified" })));
      await tulis("LUNAS", ket + " · " + hasil.invoice);
    } else {
      const ob = await bacaOnboarding();
      const rows = cariPendaftarSemua(ob, id).filter((r) => r.status === "Pending");
      if (rows.length) await S.tulisSel(ob.id, O.MASTER, rows.map((x) => ({ row: x.baris, col: CO.STATUS, value: "Payment Confirmed" })));
      const r0 = cariPendaftarSemua(ob, id)[0] || {};
      await kirimTelegram(ob.settings, "💰 LUNAS via Midtrans (pendaftar)\nID: " + id + "\nNama: " + (r0.nama || str(o[4])) + "\nPaket: " + (rows.map((x) => x.paket).join(" + ") || r0.paket || "-") +
        "\nTotal: " + D.rupiah(total) + "\n\nPembayaran sudah pasti masuk. Isi link/akun lalu aktifkan di Admin > Pendaftar.");
      await tulis("LUNAS", ket);
    }
    await catatLog("Midtrans", "Pembayaran otomatis", "Lunas " + id + " · " + D.rupiah(total) + " · " + str(n.payment_type));
    return { ok: true, pesan: "Lunas" };
  } catch (e) {
    console.log("Proses Midtrans gagal: " + e.message);
    await tulis("PERLU_CEK", "Gagal diproses: " + e.message + " · " + ket).catch(() => {});
    await kirimTelegram(bl.settings, "⚠️ Midtrans: pembayaran " + id + " (" + D.rupiah(total) + ") SUDAH LUNAS tapi gagal diproses otomatis: " + e.message.slice(0, 120) + "\nMohon verifikasi manual.").catch(() => {});
    return { ok: true, pesan: "Perlu cek manual" };
  }
}

/** Catatan setiap aksi admin di sheet Web_Log (file Billing). Gagal mencatat tidak menggagalkan aksi. */
async function catatLog(admin, aksi, detail) {
  try {
    const id = cfg.sheetBilling();
    await S.pastikanSheet(id, B.LOG, ["Waktu", "Admin", "Aksi", "Detail"]);
    await S.tambahBaris(id, B.LOG, [D.dateKeSerial(new Date()), admin, aksi, str(detail).slice(0, 500)], { 1: "datetime" });
  } catch (e) { console.log("Log gagal: " + e.message); }
}

module.exports = {
  adminSimpanLayanan, adminTambahPelanggan, adminVerifikasiManual, adminRapikanKonfirmasi, adminEditPelanggan, adminPengaturan, catatLog, adminKirimPengingat, adminCatatPengingatWa, adminKeuangan, buatPembayaran, notifMidtrans, statusBayar, adminCekMidtrans, adminCariNominal, adminBukaGrup, adminTawarkanAntre, adminStatusLayanan,
  paketPublik, iklanPublik, pastikanLayananBawaan, adminUbahLayanan, adminTolakPendaftar, daftar, infoKonfirmasi, kirimKonfirmasi, mintaKode, cekKode, dataAkun, dataAdmin,
  adminVerifikasi, adminAktifkanPendaftar, adminBatalPendaftar, adminUbahStatus, adminUbahPaidUntil,
  _internal: { nomorWa, teksPengingatWa, templateLayanan, saranUserId, pelangganDari, gambarPublik, layananDalam }
};
