// Merender template email HTML yang sama dengan Apps Script (scriptlet <? ?>, <?= ?>, <?!= ?>).
const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "..", "emails");
const cache = {};

function esc(v) {
  return String(v === undefined || v === null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function kompilasi(src) {
  let code = 'var __o = "";\nwith (__v) {\n';
  const re = /<\?(!=|=)?([\s\S]*?)\?>/g;
  let last = 0, m;
  while ((m = re.exec(src))) {
    code += "__o += " + JSON.stringify(src.slice(last, m.index)) + ";\n";
    if (m[1] === "=") code += "__o += __esc(" + m[2] + ");\n";
    else if (m[1] === "!=") code += "__o += (" + m[2] + ");\n";
    else code += m[2] + "\n";
    last = re.lastIndex;
  }
  code += "__o += " + JSON.stringify(src.slice(last)) + ";\n}\nreturn __o;";
  return new Function("__v", "__esc", code); // eslint-disable-line no-new-func
}

function render(nama, vars) {
  if (!/^[A-Za-z0-9_]+$/.test(nama)) throw new Error("Nama template tidak valid.");
  if (!cache[nama]) cache[nama] = kompilasi(fs.readFileSync(path.join(DIR, nama + ".html"), "utf8"));
  // siteUrl selalu tersedia untuk link FAQ/Ketentuan di footer email.
  const v = Object.assign({ siteUrl: require("./config").siteUrl() || "https://elcastment.vercel.app" }, vars || {});
  return cache[nama](v, esc);
}

module.exports = { render, esc };
