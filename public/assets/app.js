// Fungsi bersama untuk semua halaman Elcastment.
(function () {
  const ELC = {};

  ELC.esc = (s) => String(s === undefined || s === null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  ELC.rupiah = (n) => "Rp" + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  ELC.qs = (nama) => new URLSearchParams(location.search).get(nama) || "";

  ELC.api = async (path, body) => {
    const opsi = { method: "GET", headers: {}, credentials: "same-origin" };
    if (body) {
      opsi.method = "POST";
      opsi.headers["content-type"] = "application/json";
      opsi.headers["x-elcastment"] = "1";
      opsi.body = JSON.stringify(body);
    }
    let r;
    try { r = await fetch(path, opsi); } catch (e) { throw new Error("Tidak dapat terhubung. Periksa koneksi internet Kakak."); }
    let j = {};
    try { j = await r.json(); } catch (e) { /* abaikan */ }
    if (!r.ok) { const err = new Error(j.error || ("Terjadi kesalahan (" + r.status + ").")); err.status = r.status; throw err; }
    return j;
  };

  ELC.sibuk = (btn, sibuk, teks) => {
    if (!btn) return;
    if (sibuk) { btn.dataset.teks = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i>' + (teks || "Memproses..."); }
    else { btn.disabled = false; if (btn.dataset.teks) btn.innerHTML = btn.dataset.teks; }
  };

  ELC.pesan = (el, teks, jenis) => {
    if (!el) return;
    const warna = jenis === "ok" ? "bg-green-50 border-green-200 text-green-800" : jenis === "info" ? "bg-sky-50 border-sky-200 text-sky-900" : "bg-red-50 border-red-200 text-red-700";
    el.className = "border rounded-xl px-4 py-3 text-sm " + warna;
    el.textContent = teks;
    el.hidden = !teks;
    if (teks) el.setAttribute("role", jenis === "ok" || jenis === "info" ? "status" : "alert");
  };

  ELC.badge = (status) => {
    const map = { Active: "bg-green-100 text-green-800", Suspend: "bg-amber-100 text-amber-900", Inactive: "bg-slate-200 text-slate-700",
                  Pending: "bg-slate-100 text-slate-700", "Payment Confirmed": "bg-sky-100 text-sky-900", Verified: "bg-green-100 text-green-800",
                  Rejected: "bg-red-100 text-red-700", Approved: "bg-green-100 text-green-800", Batal: "bg-slate-200 text-slate-700" };
    const label = { Active: "Aktif", Suspend: "Ditangguhkan", Inactive: "Berhenti", Pending: "Menunggu", "Payment Confirmed": "Sudah konfirmasi",
                    Verified: "Diverifikasi", Rejected: "Ditolak", Approved: "Aktif", Batal: "Batal" };
    return '<span class="inline-block text-xs font-bold px-2.5 py-1 rounded-full ' + (map[status] || "bg-slate-100 text-slate-700") + '">' + ELC.esc(label[status] || status || "-") + "</span>";
  };

  ELC.keluar = async () => {
    try { await ELC.api("/api/auth", { aksi: "keluar" }); } catch (e) { /* tetap arahkan */ }
    location.href = "/";
  };

  // Header sederhana untuk halaman selain beranda.
  ELC.header = async (aktif) => {
    const el = document.getElementById("elc-header");
    if (!el) return;
    let sesi = { masuk: false };
    try { sesi = await ELC.api("/api/auth"); } catch (e) { /* tetap tampil */ }
    const link = (href, teks, kunci) => '<a href="' + href + '" class="px-3 py-2 rounded-lg ' + (aktif === kunci ? "text-orange" : "text-slate-600 hover:text-orange") + '">' + teks + "</a>";
    el.innerHTML =
      '<header class="bg-white shadow-sm sticky top-0 z-40"><div class="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">' +
      '<a href="/" class="flex items-center gap-2 shrink-0"><img src="/assets/img/logo-elcastment-kecil.webp" alt="" class="h-9 w-9 object-contain">' +
      '<span class="leading-tight"><span class="block text-lg font-extrabold text-navy">Elcastment</span><span class="block text-[10px] font-semibold text-orange -mt-0.5">Elmirats Broadcast &amp; Entertainment</span></span></a>' +
      '<nav class="flex items-center text-sm font-semibold overflow-x-auto">' +
      link("/", "Beranda", "beranda") +
      (sesi.masuk ? link("/akun", "Akun Saya", "akun") + (sesi.admin ? link("/admin", "Admin", "admin") : "") +
                    '<button type="button" data-elc-keluar class="ml-1 px-3 py-2 rounded-lg text-red-700 hover:bg-red-50 flex items-center gap-1.5 whitespace-nowrap" aria-label="Keluar dari akun ' + ELC.esc(sesi.email) + '"><i class="fa-solid fa-right-from-bracket"></i><span>Keluar</span></button>'
                  : link("/konfirmasi", "Konfirmasi Bayar", "konfirmasi") + link("/masuk", "Masuk", "masuk")) +
      "</nav></div></header>";
    const keluar = el.querySelector("[data-elc-keluar]");
    if (keluar) keluar.onclick = ELC.keluar;
    return sesi;
  };

  // QRIS: bila dinamis, gambar dibuat ulang dengan nominal terisi; bila gagal dimuat, kembali ke QRIS statis.
  // kode = kode unik (rupiah) yang ditambahkan ke tagihan agar transfer mudah dicocokkan.
  ELC.qris = (img, ket, dinamis, tagihan, cadangan, kode) => {
    kode = Number(kode) || 0;
    const nominal = tagihan + kode, pakai = dinamis && nominal >= 1000;
    const statis = () => { if (ket) { ket.hidden = !kode; ket.textContent = kode ? "Mohon bayar tepat " + ELC.rupiah(nominal) + " (termasuk kode unik Rp" + kode + ")." : ""; } };
    img.onerror = function () { this.onerror = null; this.src = "/assets/img/qris.png"; statis(); };
    img.src = pakai ? "/api/qris?n=" + Math.round(nominal) : (cadangan || "/assets/img/qris.png");
    if (pakai && ket) { ket.hidden = false; ket.textContent = "Nominal " + ELC.rupiah(nominal) + " sudah terisi otomatis saat discan" + (kode ? " (termasuk kode unik Rp" + kode + ")." : "."); }
    else statis();
  };
  window.ELC = ELC;
})();
