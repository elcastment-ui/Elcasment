// Emulator Google Sheets API v4 + OAuth token + Telegram, untuk menguji tanpa akun Google sungguhan.
function parseRange(r) {
  r = decodeURIComponent(r);
  const m = /^'((?:[^']|'')+)'(?:!([A-Z]+)(\d+)(?::([A-Z]+)(\d+)?)?)?$/.exec(r) || /^([^!]+)(?:!([A-Z]+)(\d+)(?::([A-Z]+)(\d+)?)?)?$/.exec(r);
  if (!m) throw new Error("range tidak valid: " + r);
  const col = (s) => s ? s.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) : 1;
  return { title: m[1].replace(/''/g, "'"), row: m[3] ? Number(m[3]) : 1, col: col(m[2]) };
}

function buatEmulator(awal) {
  const E = { sheets: {}, telegram: [], panggilan: [], gagal: null, nextSheetId: 100 };
  Object.keys(awal).forEach((id) => {
    E.sheets[id] = {};
    Object.keys(awal[id]).forEach((t, i) => { E.sheets[id][t] = { sheetId: i, rows: awal[id][t].map((r) => r.slice()), fmt: {} }; });
  });
  E.sheet = (id, t) => E.sheets[id][t];
  E.sel = (id, t, r, c) => { const s = E.sheets[id][t]; return s && s.rows[r - 1] ? (s.rows[r - 1][c - 1] === undefined ? "" : s.rows[r - 1][c - 1]) : ""; };
  E.fmt = (id, t, r, c) => E.sheets[id][t].fmt[r + "," + c];

  const trim = (rows) => {
    const out = rows.map((r) => { const o = r.slice(); while (o.length && (o[o.length - 1] === "" || o[o.length - 1] === undefined || o[o.length - 1] === null)) o.pop(); return o.map((v) => (v === undefined || v === null ? "" : v)); });
    while (out.length && !out[out.length - 1].length) out.pop();
    return out;
  };
  const set = (s, r, c, v) => { while (s.rows.length < r) s.rows.push([]); const row = s.rows[r - 1]; while (row.length < c) row.push(""); row[c - 1] = v; };
  const res = (status, obj) => ({ ok: status >= 200 && status < 300, status, statusText: "x", json: async () => obj });

  E.fetch = async (url, opts) => {
    opts = opts || {};
    const method = opts.method || "GET";
    const body = opts.body ? (typeof opts.body === "string" && opts.body.startsWith("{") ? JSON.parse(opts.body) : opts.body) : null;
    E.panggilan.push(method + " " + url);
    if (url.startsWith("https://oauth2.googleapis.com/token")) return res(200, { access_token: "tok-uji", expires_in: 3600 });
    if (url.startsWith("https://api.telegram.org/")) { E.telegram.push(body); return res(200, { ok: true }); }
    const mStat = /^https:\/\/api\.(sandbox\.)?midtrans\.com\/v2\/([^/]+)\/status$/.exec(url);
    if (mStat) {
      E.midtransCek = (E.midtransCek || []).concat([{ url, auth: (opts.headers || {}).authorization }]);
      const j = (E.statusMidtrans || {})[decodeURIComponent(mStat[2])] || { status_code: "404", status_message: "Transaction doesn't exist." };
      return Object.assign(res(200, j), { text: async () => JSON.stringify(j) });
    }
    if (/^https:\/\/app\.(sandbox\.)?midtrans\.com\/snap\/v1\/transactions$/.test(url)) {
      E.midtrans = E.midtrans || [];
      E.midtrans.push({ url, auth: (opts.headers || {}).authorization, body });
      if (E.midtransGagal) return Object.assign(res(401, { error_messages: ["Access denied"] }), { text: async () => JSON.stringify({ error_messages: ["Access denied"] }) });
      const j = { token: "snap-" + E.midtrans.length, redirect_url: "https://app.sandbox.midtrans.com/snap/v4/redirection/snap-" + E.midtrans.length };
      return Object.assign(res(201, j), { text: async () => JSON.stringify(j) });
    }
    if (!url.startsWith("https://sheets.googleapis.com/v4/spreadsheets/")) throw new Error("URL tidak dikenal: " + url);
    if ((opts.headers || {}).authorization !== "Bearer tok-uji") return res(401, { error: { message: "unauth" } });
    if (E.gagal && E.gagal.test(method + " " + url)) return res(E.gagalStatus || 403, { error: { message: "The caller does not have permission" } });

    const u = new URL(url);
    const parts = u.pathname.replace("/v4/spreadsheets/", "").split("/");
    const idPart = decodeURIComponent(parts[0]);
    const [id, op] = idPart.split(":");
    const book = E.sheets[id];
    if (!book) return res(404, { error: { message: "not found" } });

    if (parts.length === 1 && !op && method === "GET") {
      return res(200, { sheets: Object.keys(book).map((t) => ({ properties: { sheetId: book[t].sheetId, title: t } })) });
    }
    if (op === "batchUpdate" && method === "POST") {
      for (const rq of body.requests) {
        if (rq.addSheet) { book[rq.addSheet.properties.title] = { sheetId: E.nextSheetId++, rows: [], fmt: {} }; continue; }
        if (rq.updateCells) {
          const st = rq.updateCells.start;
          const t = Object.keys(book).find((k) => book[k].sheetId === st.sheetId);
          if (t === undefined) return res(400, { error: { message: "bad sheetId" } });
          const cell = rq.updateCells.rows[0].values[0];
          const v = cell.userEnteredValue || {};
          set(book[t], st.rowIndex + 1, st.columnIndex + 1, v.numberValue !== undefined ? v.numberValue : v.boolValue !== undefined ? v.boolValue : v.stringValue !== undefined ? v.stringValue : "");
          if (cell.userEnteredFormat) book[t].fmt[(st.rowIndex + 1) + "," + (st.columnIndex + 1)] = cell.userEnteredFormat.numberFormat.pattern;
          continue;
        }
        return res(400, { error: { message: "request tidak didukung" } });
      }
      return res(200, {});
    }
    if (parts[1] === "values:batchGet" || (parts[1] === "values:batchGet")) {
      const ranges = u.searchParams.getAll("ranges");
      return res(200, { valueRanges: ranges.map((r) => { const p = parseRange(r); if (!book[p.title]) throw new Error("no sheet " + p.title); return { range: r, values: trim(book[p.title].rows) }; }) });
    }
    if (parts[1] === "values") {
      const rest = decodeURIComponent(parts.slice(2).join("/"));
      if (method === "POST" && rest.endsWith(":append")) {
        const p = parseRange(rest.replace(/:append$/, ""));
        const s = book[p.title];
        const last = trim(s.rows).length;
        const row = last + 1;
        body.values[0].forEach((v, j) => set(s, row, j + 1, v));
        return res(200, { updates: { updatedRange: "'" + p.title + "'!A" + row + ":Z" + row } });
      }
      if (method === "PUT") {
        const p = parseRange(rest);
        body.values.forEach((r, i) => r.forEach((v, j) => set(book[p.title], p.row + i, p.col + j, v)));
        return res(200, {});
      }
    }
    return res(400, { error: { message: "endpoint tidak didukung di emulator: " + method + " " + url } });
  };
  return E;
}

module.exports = { buatEmulator };
