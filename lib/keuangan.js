// Keuangan per PERIODE TAGIHAN: tanggal 25 bulan ini s/d 24 bulan depan (batas bayar tanggal 5).
// Pengeluaran disimpan di sheet "Keuangan_Langganan" (file Billing):
//   A Layanan | B Biaya Bulanan | C Tanggal Auto-Debet (1-31) | D Aktif (Ya/Tidak) | E Catatan
// Settings (file Billing): OwnerUserId (default EL001; "-" = tanpa akun pemilik).
//
// Rumus (semuanya untuk periode yang sedang berjalan):
//   Pendapatan = pembayaran terverifikasi sejak tanggal 25, tanpa akun pemilik.
//   Saldo saat ini = pendapatan - auto-debet periode ini yang tanggalnya SUDAH lewat.
//   Laba bersih = pendapatan - total biaya langganan bulanan (saldo tidak memengaruhi laba).
// Auto-debet tanggal 25-31 jatuh di bulan awal periode, tanggal 1-24 di bulan berikutnya.
const D = require("./dates");

const SHEET = "Keuangan_Langganan";
const HEADER = ["Layanan", "Biaya Bulanan", "Tanggal Auto-Debet", "Aktif", "Catatan"];
const NAMA_BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const str = (v) => String(v === undefined || v === null ? "" : v).trim();
const angka = (v) => { const n = typeof v === "number" ? v : Number(str(v).replace(/[^\d-]/g, "")); return isFinite(n) ? n : 0; };

function bacaPengeluaran(rows) {
  return (rows || []).slice(1).map((r, i) => ({
    baris: i + 2, layanan: str(r[0]), biaya: angka(r[1]), tanggal: Math.min(31, Math.max(1, parseInt(r[2], 10) || 1)),
    aktif: !/^(tidak|no|n|0|false)$/i.test(str(r[3])), catatan: str(r[4])
  })).filter((p) => p.layanan);
}

const akhirBulan = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const tanggalDebet = (y, m, hari) => D.tanggalWib(y, m, Math.min(hari, akhirBulan(y, m)));

const BULAN_PANJANG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
/** Indeks periode (tahun*12 + bulan awal periode) untuk sebuah tanggal. */
const indeksPeriode = (t) => { const w = D.wib(t); return w.y * 12 + w.m - (w.d >= 25 ? 0 : 1); };
const tglPendek = (t) => { const w = D.wib(t); return w.d + " " + NAMA_BULAN[w.m] + " " + w.y; };

function hitungKeuangan(opsi) {
  const now = opsi.now || new Date();
  const set = opsi.settings || {};
  const ownerMentah = set.OwnerUserId === undefined || set.OwnerUserId === null ? "EL001" : str(set.OwnerUserId);
  const owner = ownerMentah === "-" ? "" : ownerMentah.toUpperCase();
  const hariIni = D.kunci(now);
  const P = indeksPeriode(now);
  const py = Math.floor(P / 12), pm = P % 12;
  const mulai = D.tanggalWib(py, pm, 25), akhir = D.tanggalWib(py, pm + 1, 24), batasBayar = D.tanggalWib(py, pm + 1, 5);
  const pengeluaran = opsi.pengeluaran || [];
  const aktif = pengeluaran.filter((p) => p.aktif && p.biaya > 0);
  const biayaBulanan = aktif.reduce((a, p) => a + p.biaya, 0);

  // Pembayaran terverifikasi (tanpa akun pemilik), dikelompokkan per periode
  const bulan = [];
  for (let k = 5; k >= 0; k--) {
    const i = P - k, y = Math.floor(i / 12), m = i % 12;
    bulan.push({ indeks: i, label: NAMA_BULAN[m] + " " + String(y).slice(2), total: 0, transaksi: 0 });
  }
  (opsi.hist || []).slice(1).forEach((r) => {
    const t = D.parseTanggal(r[0]);
    if (!t || D.kunci(t) > hariIni) return;
    if (owner && str(r[2]).toUpperCase() === owner) return;
    const b = bulan.find((x) => x.indeks === indeksPeriode(t));
    if (b) { b.total += angka(r[6]); b.transaksi++; }
  });
  bulan.forEach((b) => { b.biaya = biayaBulanan; b.laba = b.total - biayaBulanan; });
  const ini = bulan[5];

  // Jadwal auto-debet periode ini
  const jadwal = aktif.map((p) => {
    const t = p.tanggal >= 25 ? tanggalDebet(py, pm, p.tanggal) : tanggalDebet(py, pm + 1, p.tanggal);
    return { layanan: p.layanan, biaya: p.biaya, tanggalKe: p.tanggal, tanggal: D.tampil(t), kunci: D.kunci(t), sudah: D.kunci(t) <= hariIni };
  }).sort((a, b) => (a.kunci < b.kunci ? -1 : a.kunci > b.kunci ? 1 : 0));
  const terpotong = jadwal.filter((j) => j.sudah).reduce((a, j) => a + j.biaya, 0);
  const saldo = ini.total - terpotong;
  let sisa = saldo;
  jadwal.forEach((j) => { if (!j.sudah) { sisa -= j.biaya; j.saldoSetelah = sisa; j.cukup = sisa >= 0; } });
  const akanTerpotong = jadwal.filter((j) => !j.sudah).reduce((a, j) => a + j.biaya, 0);

  return {
    owner, bulan,
    periode: tglPendek(mulai) + " – " + tglPendek(akhir), periodeMulai: D.tampil(mulai), batasBayar: D.wib(batasBayar).d + " " + BULAN_PANJANG[D.wib(batasBayar).m] + " " + D.wib(batasBayar).y,
    pendapatanBulanIni: ini.total, transaksiBulanIni: ini.transaksi, biayaBulanan, labaBersih: ini.total - biayaBulanan,
    saldo, terpotong, akanTerpotong, perkiraanAkhir: saldo - akanTerpotong, jadwal,
    berikut: jadwal.find((j) => !j.sudah) || null,
    pengeluaran: pengeluaran.map((p) => ({ layanan: p.layanan, biaya: p.biaya, tanggal: p.tanggal, aktif: p.aktif, catatan: p.catatan }))
  };
}

module.exports = { SHEET, HEADER, bacaPengeluaran, hitungKeuangan, angka };
