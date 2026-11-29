// Keuangan: pendapatan, laba bersih, saldo & jadwal auto-debet langganan.
// Pengeluaran disimpan di sheet "Keuangan_Langganan" (file Billing):
//   A Layanan | B Biaya Bulanan | C Tanggal Auto-Debet (1-31) | D Aktif (Ya/Tidak) | E Catatan
// Settings (file Billing): SaldoAwal, SaldoAwalTanggal, OwnerUserId (default EL001).
//
// Rumus:
//   Pendapatan bulan ini = total Payment_History bulan ini, tanpa pembayaran akun pemilik (OwnerUserId).
//   Laba bersih bulan ini = pendapatan bulan ini - total biaya langganan bulanan yang aktif.
//   Saldo saat ini = SaldoAwal + pembayaran sejak SaldoAwalTanggal - auto-debet yang sudah lewat tanggalnya.
//   Saldo tidak memengaruhi laba bersih.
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

function hitungKeuangan(opsi) {
  const now = opsi.now || new Date();
  const set = opsi.settings || {};
  // Belum diatur -> EL001. "-" (disimpan saat admin mengosongkan) -> tanpa akun pemilik.
  const ownerMentah = set.OwnerUserId === undefined || set.OwnerUserId === null ? "EL001" : str(set.OwnerUserId);
  const owner = ownerMentah === "-" ? "" : ownerMentah.toUpperCase();
  const hariIni = D.kunci(now);
  const wNow = D.wib(now);
  const pengeluaran = opsi.pengeluaran || [];
  const aktif = pengeluaran.filter((p) => p.aktif && p.biaya > 0);
  const biayaBulanan = aktif.reduce((a, p) => a + p.biaya, 0);

  // Pembayaran (tanpa akun pemilik)
  const bayar = [];
  (opsi.hist || []).slice(1).forEach((r) => {
    const t = D.parseTanggal(r[0]);
    if (!t) return;
    if (owner && str(r[2]).toUpperCase() === owner) return;
    bayar.push({ kunci: D.kunci(t), total: angka(r[6]) });
  });

  // 6 bulan terakhir
  const bulan = [];
  for (let k = 5; k >= 0; k--) {
    const w = D.wib(D.tanggalWib(wNow.y, wNow.m - k, 1));
    bulan.push({ kunci: w.y + "-" + String(w.m + 1).padStart(2, "0"), label: NAMA_BULAN[w.m] + " " + String(w.y).slice(2), total: 0, transaksi: 0 });
  }
  bayar.forEach((b) => { const x = bulan.find((m) => m.kunci === b.kunci.slice(0, 7)); if (x) { x.total += b.total; x.transaksi++; } });
  bulan.forEach((b) => { b.biaya = biayaBulanan; b.laba = b.total - biayaBulanan; });
  const ini = bulan[5];

  // Saldo
  const awalTgl = D.parseTanggal(set.SaldoAwalTanggal) || D.tanggalWib(wNow.y, wNow.m, 1);
  const awalKunci = D.kunci(awalTgl);
  const saldoAwal = angka(set.SaldoAwal);
  const masuk = bayar.filter((b) => b.kunci >= awalKunci && b.kunci <= hariIni).reduce((a, b) => a + b.total, 0);
  const wa = D.wib(awalTgl);
  const debet = [];
  for (let i = wa.y * 12 + wa.m; i <= wNow.y * 12 + wNow.m; i++) {
    const y = Math.floor(i / 12), m = i % 12;
    aktif.forEach((p) => {
      const t = tanggalDebet(y, m, p.tanggal), k = D.kunci(t);
      if (k >= awalKunci && k <= hariIni) debet.push({ layanan: p.layanan, biaya: p.biaya, tanggal: D.tampil(t), kunci: k });
    });
  }
  const totalDebet = debet.reduce((a, d) => a + d.biaya, 0);
  const saldo = saldoAwal + masuk - totalDebet;

  // Jadwal auto-debet bulan ini & berikutnya
  const jadwal = aktif.map((p) => {
    let t = tanggalDebet(wNow.y, wNow.m, p.tanggal);
    const sudah = D.kunci(t) <= hariIni;
    if (sudah) t = tanggalDebet(wNow.y, wNow.m + 1, p.tanggal); // Date.UTC menangani Desember -> Januari
    return { layanan: p.layanan, biaya: p.biaya, tanggalKe: p.tanggal, berikut: D.tampil(t), kunci: D.kunci(t), sudahBulanIni: sudah };
  }).sort((a, b) => (a.kunci < b.kunci ? -1 : a.kunci > b.kunci ? 1 : 0));
  // Saldo cukup? dicek berurutan terhadap debet yang akan datang (tanpa pemasukan baru).
  let sisa = saldo;
  jadwal.forEach((j) => { sisa -= j.biaya; j.saldoSetelah = sisa; j.cukup = sisa >= 0; });

  return {
    owner, bulan,
    pendapatanBulanIni: ini.total, transaksiBulanIni: ini.transaksi, biayaBulanan, labaBersih: ini.total - biayaBulanan,
    saldo, saldoAwal, saldoSejak: D.tampil(awalTgl), saldoSejakKunci: awalKunci, saldoAwalDiatur: !!D.parseTanggal(set.SaldoAwalTanggal),
    totalMasuk: masuk, totalDebet, debet: debet.slice(-24).reverse(), jadwal,
    pengeluaran: pengeluaran.map((p) => ({ layanan: p.layanan, biaya: p.biaya, tanggal: p.tanggal, aktif: p.aktif, catatan: p.catatan }))
  };
}

module.exports = { SHEET, HEADER, bacaPengeluaran, hitungKeuangan, angka };
