// Semua pengaturan diambil dari Environment Variables Vercel (tidak ada rahasia di kode).
function env(k, d) {
  const v = process.env[k];
  return v === undefined || v === "" ? d : v;
}

function wajib(k) {
  const v = env(k);
  if (!v) throw new Error("Pengaturan " + k + " belum diisi di Environment Variables Vercel.");
  return v;
}

const DOMAIN_UTAMA = "https://www.elcastment.site";

module.exports = {
  // Dirapikan: tanpa tanda kutip/spasi, otomatis "https://" bila lupa ditulis, tanpa garis miring/path di belakang.
  // Alamat situs untuk semua link (email, WA, QRIS, Midtrans). Domain utama: www.elcastment.site.
  // SITE_URL dirapikan (tanpa kutip/spasi, "https://" otomatis, path dibuang). Kosong atau masih alamat lama
  // *.vercel.app -> pakai domain utama, supaya link tidak pernah kembali ke alamat lama.
  siteUrl: () => {
    let u = String(env("SITE_URL", "")).trim().replace(/^["']|["']$/g, "").trim();
    if (u && !/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, "");
    const m = /^(https?:\/\/[^/?#\s]+)/i.exec(u);
    const hasil = m ? m[1].toLowerCase() : "";
    return !hasil || /\.vercel\.app$/.test(hasil) ? DOMAIN_UTAMA : hasil;
  },

  sheetBilling: () => wajib("SHEET_BILLING_ID"),
  sheetOnboarding: () => wajib("SHEET_ONBOARDING_ID"),
  adminEmails: () => String(env("ADMIN_EMAILS", "")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean),
  sessionSecret: () => {
    const s = wajib("SESSION_SECRET");
    if (s.length < 32) throw new Error("SESSION_SECRET minimal 32 karakter.");
    return s;
  },
  gmailUser: () => wajib("GMAIL_USER"),
  gmailPass: () => wajib("GMAIL_APP_PASSWORD").replace(/\s+/g, ""),
  serviceAccount: () => {
    const raw = wajib("GOOGLE_SERVICE_ACCOUNT_JSON");
    let sa;
    try { sa = JSON.parse(raw); } catch (e) { throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON bukan JSON yang valid."); }
    if (!sa.client_email || !sa.private_key) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON tidak berisi client_email / private_key.");
    sa.private_key = String(sa.private_key).replace(/\\n/g, "\n");
    return sa;
  },
  telegramToken: () => env("TELEGRAM_BOT_TOKEN", ""),
  telegramChatId: () => env("TELEGRAM_CHAT_ID", "")
};
