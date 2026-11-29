// Notifikasi ke Telegram admin. Token & chat ID dari env, atau dari sheet Settings billing.
const config = require("./config");

async function kirimTelegram(settings, teks, keyboard) {
  const token = config.telegramToken() || (settings && settings.TelegramBotToken);
  const chatId = config.telegramChatId() || (settings && settings.TelegramChatID);
  if (!token || !chatId) return false;
  try {
    const body = { chat_id: String(chatId), text: teks };
    if (keyboard) body.reply_markup = keyboard;
    const r = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
    });
    return r.ok;
  } catch (e) {
    console.log("Telegram gagal: " + e.message);
    return false;
  }
}

module.exports = { kirimTelegram };
