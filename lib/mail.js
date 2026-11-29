// Kirim email lewat Gmail Elcastment (SMTP + App Password).
const config = require("./config");

let transporter = null;
function transport() {
  if (global.__ELC_MAILER) return global.__ELC_MAILER; // dipakai pengujian
  if (!transporter) {
    const nodemailer = require("nodemailer");
    transporter = nodemailer.createTransport({ service: "gmail", auth: { user: config.gmailUser(), pass: config.gmailPass() } });
  }
  return transporter;
}

const emailValid = (e) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(String(e || "").trim());

async function kirimEmail(opsi) {
  const to = String(opsi.to || "").trim();
  if (!emailValid(to)) throw new Error("Alamat email tujuan tidak valid.");
  await transport().sendMail({
    from: { name: opsi.nama || "Elcastment", address: config.gmailUser() },
    to, subject: opsi.subject, html: opsi.html, replyTo: config.gmailUser()
  });
}

module.exports = { kirimEmail, emailValid };
