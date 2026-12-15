// QRIS dinamis (nominal terisi) dari QRIS statis Elcastment.
// Penerima dana TIDAK berubah: hanya tag 01 (11 -> 12) dan tag 54 (nominal) yang diubah, lalu CRC dihitung ulang.
// Bila QRIS merchant berganti: isi isi teks QR baru di Environment Variable Vercel "QRIS_PAYLOAD".
const DASAR = "00020101021126610014COM.GO-JEK.WWW01189360091434743251690210G4743251690303UMI51440014ID.CO.QRIS.WWW0215ID10243350667660303UMI5204581553033605802ID5918Elcastment Digital6015JAKARTA SELATAN61051276062070703A016304F7EF";

function crc16(s) {
  let c = 0xffff;
  for (let i = 0; i < s.length; i++) {
    c ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, "0");
}

/** Pecah payload EMV menjadi [{tag, nilai}]. Melempar error bila format rusak. */
function urai(p) {
  const out = [];
  let i = 0;
  while (i < p.length) {
    const tag = p.substr(i, 2), n = Number(p.substr(i + 2, 2));
    if (!/^\d{2}$/.test(tag) || !(n >= 0) || i + 4 + n > p.length) throw new Error("Payload QRIS rusak");
    out.push({ tag, nilai: p.substr(i + 4, n) });
    i += 4 + n;
  }
  return out;
}

function valid(p) {
  try {
    const t = urai(p);
    return t[0].tag === "00" && t[t.length - 1].tag === "63" && crc16(p.slice(0, -4)) === p.slice(-4).toUpperCase();
  } catch (e) { return false; }
}

/** Payload dengan nominal (rupiah bulat). */
function dinamis(dasar, nominal) {
  const n = Math.round(Number(nominal));
  if (!(n >= 1 && n <= 100000000)) throw new Error("Nominal QRIS tidak valid");
  if (!valid(dasar)) throw new Error("Payload QRIS dasar tidak valid");
  const tags = urai(dasar).filter((x) => x.tag !== "63" && x.tag !== "54")
    .map((x) => (x.tag === "01" ? { tag: "01", nilai: "12" } : x));
  tags.push({ tag: "54", nilai: String(n) });
  tags.sort((a, b) => Number(a.tag) - Number(b.tag)); // urutan tag EMV naik; 54 jatuh setelah 53 (mata uang)
  const isi = tags.map((x) => x.tag + String(x.nilai.length).padStart(2, "0") + x.nilai).join("") + "6304";
  return isi + crc16(isi);
}

const payloadDasar = () => {
  const s = String(process.env.QRIS_PAYLOAD || "").trim();
  return s && valid(s) ? s : DASAR;
};
/** Default aktif; Settings QrisDinamis = "Tidak" untuk kembali ke gambar QRIS statis. */
const aktif = (settings) => !/^(tidak|no|off|0|false)$/i.test(String((settings && settings.QrisDinamis) || "").trim());

/**
 * Kode unik 1-99 (rupiah) dari angka di ID, supaya transfer mudah dicocokkan di mutasi.
 * EL0024 -> 24, EL018 -> 18, EL0105 -> 6. Rumus yang SAMA dipakai di GAS (kodeUnik_ di code.gs).
 */
function kodeUnik(id) {
  const d = String(id || "").replace(/\D/g, "");
  if (!d) return 0;
  const n = Number(d.length > 15 ? d.slice(-15) : d);
  return n > 0 ? ((n - 1) % 99) + 1 : 99;
}
/** Default aktif; Settings KodeUnik = "Tidak" untuk mematikan. */
const kodeAktif = (settings) => !/^(tidak|no|off|0|false)$/i.test(String((settings && settings.KodeUnik) || "").trim());

module.exports = { DASAR, crc16, urai, valid, dinamis, payloadDasar, aktif, kodeUnik, kodeAktif };
