// GET  /api/admin -> semua data panel admin (dashboard, verifikasi, pendaftar, pelanggan, layanan, log, pengaturan)
// POST /api/admin {aksi, ...} -> setiap aksi yang berhasil dicatat di sheet Web_Log
const { handler, UserError } = require("../lib/http");
const sesi = require("../lib/session");
const data = require("../lib/data");

const AKSI = {
  setujui: ["Verifikasi: setujui", (d, a) => data.adminVerifikasi(d, a)],
  tolak: ["Verifikasi: tolak", (d, a) => data.adminVerifikasi(d, a)],
  aktifkan: ["Pendaftar: aktifkan", (d, a) => data.adminAktifkanPendaftar(d, a)],
  batal: ["Pendaftar: batal", (d, a) => data.adminBatalPendaftar(d, a)],
  tolak_pendaftar: ["Pendaftar: tolak", (d) => data.adminTolakPendaftar(d)],
  status: ["Pelanggan: ubah status", (d, a) => data.adminUbahStatus(d, a)],
  paiduntil: ["Pelanggan: ubah Paid Until", (d, a) => data.adminUbahPaidUntil(d, a)],
  verifikasi_manual: ["Verifikasi manual", (d, a) => data.adminVerifikasiManual(d, a)],
  rapikan: ["Verifikasi: rapikan konfirmasi lama", () => data.adminRapikanKonfirmasi()],
  pelanggan_tambah: ["Pelanggan: tambah", (d) => data.adminTambahPelanggan(d)],
  pelanggan_edit: ["Pelanggan: edit data", (d) => data.adminEditPelanggan(d)],
  ubah_layanan: ["Pelanggan: ubah layanan", (d) => data.adminUbahLayanan(d)],
  layanan: ["Layanan & harga", (d) => data.adminSimpanLayanan(d)],
  pengaturan: ["Pengaturan", (d) => data.adminPengaturan(d)],
  pengingat_email: ["Pengingat: email", (d) => data.adminKirimPengingat(d)],
  pengingat_wa: ["Pengingat: WA", (d) => data.adminCatatPengingatWa(d)],
  keuangan: ["Keuangan", (d) => data.adminKeuangan(d)],
  cek_midtrans: ["Cek status Midtrans", (d) => data.adminCekMidtrans(d)],
  cari_nominal: ["Cari nominal", (d) => data.adminCariNominal(d)],
  buka_grup: ["Buka grup baru", (d) => data.adminBukaGrup(d)],
  tawarkan_antre: ["Tawarkan slot ke antrean", (d) => data.adminTawarkanAntre(d)],
  layanan_status: ["Buka/tutup layanan", (d) => data.adminStatusLayanan(d)]
};

module.exports = handler(["GET", "POST"], async (req) => {
  const s = sesi.wajibAdmin(req);
  if (req.method === "GET") {
    // Sekali saja: tambahkan layanan iCloud+ (Pre-Order). Gagal di sini tidak boleh menghentikan halaman Admin.
    try { const r = await data.pastikanLayananBawaan(); if (r) await data.catatLog(s.email, "Layanan bawaan: iCloud+", r.pesan); }
    catch (e) { console.log("Layanan bawaan gagal: " + e.message); }
    return data.dataAdmin();
  }
  const d = req.data || {};
  const a = AKSI[d.aksi];
  if (!a) throw new UserError("Aksi tidak dikenal.");
  const hasil = await a[1](d, s.email);
  await data.catatLog(s.email, a[0], hasil && hasil.pesan);
  return hasil;
});
