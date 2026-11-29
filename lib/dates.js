// Tanggal dalam WIB (GMT+7) + logika siklus tanggal 25 yang sama dengan code.gs V3.
const OFFSET = 7 * 3600000;
const HARI = 86400000;

// Serial Google Sheets (hari sejak 30/12/1899, jam dinding spreadsheet = WIB) <-> Date
const serialKeDate = (s) => new Date((s - 25569) * HARI - OFFSET);
const dateKeSerial = (d) => (d.getTime() + OFFSET) / HARI + 25569;

function wib(d) {
  const x = new Date(d.getTime() + OFFSET);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate(), H: x.getUTCHours(), M: x.getUTCMinutes(), S: x.getUTCSeconds() };
}
const p2 = (n) => String(n).padStart(2, "0");
const kunci = (d) => { const w = wib(d); return w.y + "-" + p2(w.m + 1) + "-" + p2(w.d); };        // yyyy-MM-dd
const tampil = (d) => { const w = wib(d); return p2(w.d) + "/" + p2(w.m + 1) + "/" + w.y; };         // dd/MM/yyyy
const tampilJam = (d) => { const w = wib(d); return tampil(d) + " " + p2(w.H) + ":" + p2(w.M); };
const waktuMarker = (d) => { const w = wib(d); return kunci(d) + " " + p2(w.H) + ":" + p2(w.M) + ":" + p2(w.S); };
const BULAN_PANJANG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const tampilTanggalPanjang = (d) => { const w = wib(d); return w.d + " " + BULAN_PANJANG[w.m] + " " + w.y; };            // 25 Desember 2026
const tampilPanjang = (d) => { const w = wib(d); return tampilTanggalPanjang(d) + " di " + p2(w.H) + "." + p2(w.M); };    // 26 November 2026 di 15.28
const stempel = (d) => { const w = wib(d); return "" + w.y + p2(w.m + 1) + p2(w.d) + p2(w.H) + p2(w.M) + p2(w.S); };
const tanggalWib = (y, m, d) => new Date(Date.UTC(y, m, d, 5, 0, 0)); // 12:00 WIB

/** Nilai sel -> Date: serial number, Date, "dd/MM/yyyy" atau "yyyy-MM-dd". */
function parseTanggal(v) {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) return isNaN(v) ? null : v;
  if (typeof v === "number" && isFinite(v) && v > 20000 && v < 80000) return serialKeDate(v);
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return tanggalWib(+m[3], +m[2] - 1, +m[1]);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return tanggalWib(+m[1], +m[2] - 1, +m[3]);
  return null;
}

/** Sama persis dengan hitungPembayaranSelanjutnya di code.gs V3. */
function hitungPembayaranSelanjutnya(durasi, paidUntilLama, now) {
  durasi = parseInt(durasi, 10);
  if (!durasi || durasi < 1) throw new Error("Durasi pembayaran tidak valid.");
  const n = wib(now || new Date());
  let base = n.y * 12 + (n.d >= 25 ? n.m : n.m - 1);
  const lama = parseTanggal(paidUntilLama);
  if (lama) {
    const l = wib(lama);
    const li = l.y * 12 + (l.d >= 25 ? l.m : l.m - 1);
    if (li > base) base = li;
  }
  const t = base + durasi;
  return tanggalWib(Math.floor(t / 12), t % 12, 25);
}

/** Batas suspend: tanggal 5 bulan setelah Paid Until (aturan V3). */
function batasSuspend(paidUntil, hari) {
  const w = wib(paidUntil);
  return tanggalWib(w.y, w.m + 1, hari || 5);
}

const rupiah = (n) => "Rp " + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

module.exports = { serialKeDate, dateKeSerial, wib, kunci, tampil, tampilJam, tampilPanjang, tampilTanggalPanjang, waktuMarker, stempel, tanggalWib, parseTanggal,
                   hitungPembayaranSelanjutnya, batasSuspend, rupiah, HARI };
