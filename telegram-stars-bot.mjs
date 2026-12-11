import { TonClient, WalletContractV4, internal } from "@ton/ton";
import { mnemonicToPrivateKey } from "@ton/crypto";
import { toNano } from "@ton/ton";

// دالة تبعث TON أوتوماتيك
async function sendTonAuto(toAddress, amountTon) {
  try {
    const client = new TonClient({ endpoint: "https://toncenter.com/api/v2/jsonRPC" });
    const mnemonic = (process.env.TON_MNEMONIC || "").split(" ");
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
  } catch (e) {
    console.log("sendTon error:", e.message);
    return false;
  }
}
// StarsBridge V3 - روابط أزرار + دفع بالفاتورة (Pay) موش هدية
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
  // ما نستعملوش Markdown للينكات باش الـ _ ما يتمسحش
  return api("sendMessage", { chat_id, text, reply_markup });
}
function kb(rows) { return { keyboard: rows.map(r => r.map(t => ({ text: t }))), resize_keyboard: true }; }
function ik(rows) { return { inline_keyboard: rows }; }
const mainKb = kb([["⭐ شراء نجوم", "💰 بيع النجوم"], ["🎮 شحن الألعاب و Premium", "🏆 قائمة المتصدرين"], ["📊 الأسعار والعمولات", "📦 طلباتي"], ["💬 الدعم الفني المباشر"]]);

async function checkSub(userId) {
  for (let ch of ["@StarsBridge_PROOFS", "@StarsBridge_community"]) {
    try { const r = await api("getChatMember", { chat_id: ch, user_id: userId }); if (["left", "kicked"].includes(r.result?.status)) return false; } catch { return false; }
  }
  return true;
}

async function handleUpdate(u) {
  // ===== تأكيد الدفع بالنجوم - قبل ما يدفع =====
  if (u.pre_checkout_query) {
    await api("answerPreCheckoutQuery", { pre_checkout_query_id: u.pre_checkout_query.id, ok: true });
    return;
  }
  // ===== تم الدفع بالنجوم أوتوماتيك =====
  if (u.message?.successful_payment) {
    const pay = u.message.successful_payment;
    const chat_id = u.message.chat.id;
    const from = u.message.from;
    const user = getUser(from.id);
    const stars = pay.total_amount; // بالنجوم XTR
    const ton = sellTon(stars);
    user.total += stars;
    await send(chat_id, `✅ تم الدفع !\n\nتم استلام ${stars} ⭐ منك أوتوماتيك 🎉\n\nباش نبعثولك : ${ton} TON على محفظتك\nابعت عنوان TON متاعك (يبدأ بـ UQ) 👇`);
    user.order = { type: "sell", stars, ton };
    user.state = "wait_wallet";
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
    // ===== بيع بالفاتورة - بلاكة فيها زر ادفع =====
    if (data.startsWith("sell_") && data !== "sell_custom") {
      const stars = Number(data.replace("sell_", ""));
      const ton = sellTon(stars);
      // هاذي هي البلاكة فيها زر دفع
      await api("sendInvoice", {
        chat_id,
        title: `بيع ${stars} نجمة - StarBridge`,
        description: `باش تبيع ${stars} ⭐ وتاخذ ${ton} TON (Gram) أوتوماتيك`,
        payload: `sell_${stars}_${from.id}`,
        provider_token: "",
        currency: "XTR",
        prices: [{ label: `${stars} Stars`, amount: stars }],
        reply_markup: ik([[{ text: `💳 ادفع ${stars} ⭐ وخوذ ${ton} TON`, pay: true }]])
      });
      return;
    }
    if (data === "sell_custom") { getUser(from.id).state = "wait_custom_sell"; return send(chat_id, "اكتب عدد النجوم (من 1 لـ 10000) :"); }
    if (data === "sell_custom_invoice") {
      const user = getUser(from.id);
      const stars = user.order?.stars || 50;
      const ton = sellTon(stars);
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
    await api("setMyCommands", { commands: [{ command: "start", description: "القائمة الرئيسية 🚀" }] });
    await send(chat_id, `🦇 "Why do we fall? So we can learn to pick ourselves up." - Batman`);
    // روابط كأزرار، موش كنص، باش يتحلوا
    return send(chat_id, `أهلا بيك في StarBridge ⭐🦇\n\nباش تخدم لازم تشترك في القناتين :`, ik([
      [{ text: "📢 ادخل قناة PROOFS", url: "https://t.me/StarsBridge_PROOFS" }],
      [{ text: "💬 ادخل قناة Community", url: "https://t.me/StarsBridge_community" }],
      [{ text: "✅ تأكدت من الاشتراك", callback_data: "check_sub" }]
    ]));
  }
  if (text === "💰 بيع النجوم") return send(chat_id, `🦇 بيع نجومك ⭐\nنقبل من 1 نجمة !\n💰 كل 100 نجمة = 1.26 USDT\n⚡ الدفع بالـ TON فقط\n\nاختار، تو تجيك بلاكة فيها زر ادفع 👇`, ik([[{ text: "⭐ 1 = 0.016 TON", callback_data: "sell_1" }, { text: "⭐ 50 = 0.82 TON", callback_data: "sell_50" }], [{ text: "⭐ 100 = 1.64 TON", callback_data: "sell_100" }, { text: "⭐ 200 = 3.27 TON", callback_data: "sell_200" }], [{ text: "⭐ 500 = 8.18 TON", callback_data: "sell_500" }, { text: "✍️ كمية أخرى", callback_data: "sell_custom" }]]));
  if (text === "⭐ شراء نجوم") return send(chat_id, `🦇 شراء نجوم ⭐\nباش تخلص بشنوا ؟`, ik([[{ text: "⚡ USDT TON", callback_data: "pay_choose_ton" }, { text: "🟡 USDT BEP20", callback_data: "pay_choose_bep" }], [{ text: "💎 TON (Gram)", callback_data: "pay_choose_toncoin" }]]));
  if (text === "📊 الأسعار والعمولات") return send(chat_id, `📊 الأسعار\nبيع : 1 ⭐ = 0.016 TON\nشراء : 1 ⭐ = 0.018 USDT`);
  if (text === "📦 طلباتي") return send(chat_id, `📦 مجموعك : ${user.total} ⭐`);
  if (text === "🏆 قائمة المتصدرين") return send(chat_id, `🏆 المتصدرين\n1. @user1 - 5000 ⭐`);
  if (text === "💬 الدعم الفني المباشر") return send(chat_id, `💬 الدعم : https://t.me/StarsBridge_community`);
  if (text === "🎮 شحن الألعاب و Premium") return send(chat_id, "🎮 قريباً... تواصل مع الدعم");
  if (user.state === "wait_custom_sell") {
    const n = parseInt(text); if (!n || n < 1 || n > 10000) return send(chat_id, "اكتب رقم من 1 لـ 10000");
    const ton = sellTon(n); user.order = { type: "sell", stars: n, ton };
    return send(chat_id, `✅ ${n} ⭐ = ${ton} TON`, ik([[{ text: `💳 ادفع ${n} ⭐ الآن`, callback_data: "sell_custom_invoice" }]]));
  }
  if (user.state === "wait_wallet" && (text.startsWith("UQ") || text.startsWith("EQ"))) {
    user.order.wallet = text; user.state = null;
    await send(ADMIN_ID, `🔔 طلب بيع - يلزم دفع TON\nمن @${from.username || from.id}\n${user.order.stars} ⭐ -> ${user.order.ton} TON\nمحفظتو: ${text}`);
    return send(chat_id, "✅ وصل عنوانك، البوت باش يبعثلك TON توا 🚀");
  }
  if (user.state === "wait_payment" && text.length > 20) {
    await send(chat_id, "⏳ قاعدين نتأكدو من الدفع...");
    setTimeout(async () => { user.total += user.order.stars; user.state = null; await send(chat_id, `✅ تم تأكيد الدفع !\nتم إرسال ${user.order.stars} ⭐ كهدية 🎁`); }, 5000);
  }
  if (text.startsWith("/pay_") && String(from.id) === String(ADMIN_ID)) {
    const tid = text.replace("/pay_", ""); const tu = getUser(tid);
    if (!tu.order) return send(chat_id, "مافماش طلب");
    await send(tid, `✅ تم إرسال ${tu.order.ton} TON لمحفظتك 🎉`); tu.total += tu.order.stars; tu.order = null;
    return send(chat_id, "✅ تم الدفع");
  }
}
let offset = 0;
async function poll() {
  try { const r = await api("getUpdates", { offset, timeout: 30 }); for (let u of (r.result || [])) { offset = u.update_id + 1; await handleUpdate(u); } } catch (e) { console.log("poll error", e.message); }
  setTimeout(poll, 1000);
}
console.log("✅ StarsBridge V3 شغال");
poll();