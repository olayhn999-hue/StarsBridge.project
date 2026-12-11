// StarBridge V4 - كامل ...
import { TonClient, ... Pay + إرسال TON أوتوماتيك
import { TonClient, WalletContractV4, internal, toNano } from "@ton/ton";
import { mnemonicToPrivateKey } from "@ton/crypto";

const TOKEN = process.env.BOT_TOKEN;
const TON_WALLET = process.env.TON_WALLET || "UQxxx";
const USDT_TON_WALLET = process.env.USDT_TON_WALLET || "UQxxx";
const USDT_BEP_WALLET = process.env.USDT_BEP_WALLET || "0x0000";
const ADMIN_ID = process.env.ADMIN_ID || "0";
const API = `https://api.telegram.org/bot${TOKEN}`;
const TON_PRICE = 0.77;

const sellTon = (s) => Math.round((s * 0.0126 / TON_PRICE) * 100) / 100;
const buyUsdt = (s) => Math.round(s * 0.018 * 100) / 100;
const buyTon = (s) => Math.round((buyUsdt(s) / TON_PRICE) * 100) / 100;

const users = {};
const getUser = (id) => users[id] || (users[id] = { total: 0, state: null, order: null });

async function api(method, body) {
  const r = await fetch(`${API}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}
async function send(chat_id, text, reply_markup) {
  return api("sendMessage", { chat_id, text, reply_markup });
}
function kb(rows) { return { keyboard: rows.map(r => r.map(t => ({ text: t }))), resize_keyboard: true }; }
function ik(rows) { return { inline_keyboard: rows }; }
const mainKb = kb([["⭐ شراء نجوم", "💰 بيع النجوم"], ["🎮 شحن الألعاب و Premium", "🏆 قائمة المتصدرين"], ["📊 الأسعار والعمولات", "📦 طلباتي"], ["💬 الدعم الفني المباشر"]]);

// ===== إرسال TON أوتوماتيك =====
async function sendTonAuto(toAddress, amountTon) {
  try {
    const client = new TonClient({ endpoint: "https://toncenter.com/api/v2/jsonRPC" });
    const mnemonic = (process.env.TON_MNEMONIC || "").split(" ").filter(Boolean);
    if (mnemonic.length < 12) { console.log("TON_MNEMONIC ناقص"); return false; }
    const keyPair = await mnemonicToPrivateKey(mnemonic);
    const wallet = WalletContractV4.create({ workchain: 0, publicKey: keyPair.publicKey });
    const contract = client.open(wallet);
    const seqno = await contract.getSeqno();
    await contract.sendTransfer({
      secretKey: keyPair.secretKey,
      seqno,
      messages: [internal({ to: toAddress, value: toNano(amountTon.toString()), bounce: false })]
    });
    return true;
  } catch (e) { console.log("sendTon error:", e.message); return false; }
}

async function checkSub(userId) {
  for (let ch of ["@StarsBridge_PROOFS", "@StarsBridge_community"]) {
    try { const r = await api("getChatMember", { chat_id: ch, user_id: userId }); if (["left", "kicked"].includes(r.result?.status)) return false; } catch { return false; }
  }
  return true;
}

async function handleUpdate(u) {
  if (u.pre_checkout_query) {
    await api("answerPreCheckoutQuery", { pre_checkout_query_id: u.pre_checkout_query.id, ok: true });
    return;
  }
  if (u.message?.successful_payment) {
    const pay = u.message.successful_payment;
    const chat_id = u.message.chat.id;
    const from = u.message.from;
    const user = getUser(from.id);
    const stars = pay.total_amount;
    const ton = sellTon(stars);
    user.total += stars;
    user.order = { type: "sell", stars, ton };
    user.state = "wait_wallet";
    await send(chat_id, `✅ تم الدفع !\n\nتم استلام ${stars} ⭐ منك أوتوماتيك 🎉\n\nباش نبعثولك : ${ton} TON\nابعت عنوان TON متاعك (يبدأ بـ UQ) 👇`);
    await send(ADMIN_ID, `🔔 بيع جديد بالفاتورة\nمن @${from.username || from.id}\n${stars} ⭐ -> ${ton} TON`);
    return;
  }

  const msg = u.message, cb = u.callback_query;
  if (cb) {
    const chat_id = cb.message.chat.id, data = cb.data, from = cb.from;
    await api("answerCallbackQuery", { callback_query_id: cb.id });
    if (data === "check_sub") {
      if (!(await checkSub(from.id))) return send(chat_id, "❌ مازلت مش مشترك، اضغط على الأزرار واشترك.");
      return send(chat_id, `✅ مريقل !\n\n👋 القائمة الرئيسية :\n🆔 معرفك : ${from.id}\n⭐ اختر من القائمة لتحت 👇`, mainKb);
    }
    if (data === "go_start") return send(chat_id, "🏠 القائمة الرئيسية", mainKb);
    if (data.startsWith("sell_") && data !== "sell_custom" && data !== "sell_custom_invoice") {
      const stars = Number(data.replace("sell_", ""));
      const ton = sellTon(stars);
      await api("sendInvoice", {
        chat_id, title: `بيع ${stars} نجمة - StarBridge`,
        description: `باش تبيع ${stars} ⭐ وتاخذ ${ton} TON أوتوماتيك`,
        payload: `sell_${stars}_${from.id}`, provider_token: "", currency: "XTR",
        prices: [{ label: `${stars} Stars`, amount: stars }],
        reply_markup: ik([[{ text: `💳 ادفع ${stars} ⭐ وخوذ ${ton} TON`, pay: true }]])
      });
      return;
    }
    if (data === "sell_custom") { getUser(from.id).state = "wait_custom_sell"; return send(chat_id, "اكتب عدد النجوم (من 1 لـ 10000) :"); }
    if (data === "sell_custom_invoice") {
      const user = getUser(from.id); const stars = user.order?.stars || 50; const ton = sellTon(stars);
      await api("sendInvoice", { chat_id, title: `بيع ${stars} نجمة`, description: `تاخذ ${ton} TON`, payload: `sell_${stars}_${from.id}`, provider_token: "", currency: "XTR", prices: [{ label: `${stars} Stars`, amount: stars }], reply_markup: ik([[{ text: `💳 ادفع ${stars} ⭐`, pay: true }]]) });
      return;
    }
    if (data.startsWith("pay_choose_")) {
      const method = data.replace("pay_choose_", ""); const user = getUser(from.id);
      user.order = { type: "buy", method }; user.state = "wait_buy_amount";
      return send(chat_id, `🦇 قداش تحب تشري ؟`, ik([[{ text: "⭐ 50 = 0.90 USDT", callback_data: "buy_50" }, { text: "⭐ 100 = 1.80 USDT", callback_data: "buy_100" }], [{ text: "⭐ 200 = 3.60 USDT", callback_data: "buy_200" }, { text: "⭐ 500 = 9.00 USDT", callback_data: "buy_500" }]]));
    }
    if (data.startsWith("buy_")) {
      const stars = Number(data.replace("buy_", "")); const user = getUser(from.id);
      const usdt = buyUsdt(stars), ton = buyTon(stars);
      user.order.stars = stars;
      let addr = USDT_TON_WALLET, label = "USDT TON";
      if (user.order.method === "bep") { addr = USDT_BEP_WALLET; label = "USDT BEP20"; }
      if (user.order.method === "toncoin") { addr = TON_WALLET; label = "TON"; }
      const amt = user.order.method === "toncoin" ? `${ton} TON` : `${usdt} USDT`;
      user.state = "wait_payment";
      return send(chat_id, `✅ اخترت تشري ${stars} ⭐\nالمبلغ : ${amt}\nالدفع بـ : ${label}\nالعنوان :\n${addr}\n\nابعث المبلغ، وبعد ابعث الـ Hash هنا 🚀`);
    }
    return;
  }
  if (!msg || !msg.text) return;
  const chat_id = msg.chat.id, text = msg.text, from = msg.from;
  const user = getUser(from.id);
  if (text === "/start") {
    await api("setMyCommands", { commands: [{ command: "start", description: "القائمة الرئيسية
poll();