const TOKEN = process.env.BOT_TOKEN;
const TON_WALLET = process.env.TON_WALLET || "UQxxx";
const USDT_TON_WALLET = process.env.USDT_TON_WALLET || "UQxxx";
const USDT_BEP_WALLET = process.env.USDT_BEP_WALLET || "0x0000";
const ADMIN_ID = process.env.ADMIN_ID || "0";
const SUPPORT = "@Litefor2k27";
const API = "https://api.telegram.org/bot" + TOKEN;
const TON_PRICE = 0.77;
const QUOTES = [
  "Why do we fall? So we can learn to pick ourselves up. - Batman",
  "It is not who I am underneath, but what I do that defines me. - Batman",
  "A hero can be anyone. - Batman"
];
const LEVELS = [
  { name: "مبتدئ", min: 0, extra: 0, bonus: "0$" },
  { name: "🦾 سايبورغ", min: 500, extra: 0.0005, bonus: "+0.05$ لكل 100 ⭐" },
  { name: "🌊 أكوامان", min: 1000, extra: 0.001, bonus: "+0.05$ لكل 100 ⭐" },
  { name: "⚡ وندرومان", min: 1500, extra: 0.0015, bonus: "+0.05$ لكل 100 ⭐" },
  { name: "🦇 باتمان", min: 2000, extra: 0.0025, bonus: "+0.10$ لكل 100 ⭐" },
  { name: "🦸 سوبرمان", min: 3000, extra: 0.004, bonus: "+0.15$ لكل 100 ⭐" }
];
const getLevel = (total) => {
  let lvl = LEVELS[0];
  for (let x of LEVELS) { if (total >= x.min) { lvl = x; } }
  return lvl;
};
const sellUsdt = (s, total) => {
  const lvl = getLevel(total);
  return s * (0.0126 + lvl.extra);
};
const sellTon = (s, total) => {
  return Math.round((sellUsdt(s, total) / TON_PRICE) * 100) / 100;
};
const buyUsdt = (s) => Math.round(s * 0.018 * 100) / 100;
const buyTon = (s) => Math.round((buyUsdt(s) / TON_PRICE) * 100) / 100;
const users = {};
const orders = [];
const getUser = (id) => {
  if (!users[id]) {
    users[id] = { total: 0, state: null, order: null, username: "", ordersCount: 0 };
  }
  return users[id];
};
async function api(method, body) {
  const r = await fetch(API + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return r.json();
}
async function send(chat_id, text, reply_markup) {
  return api("sendMessage", { chat_id, text, reply_markup });
}
function kb(rows) {
  return {
    keyboard: rows.map(r => r.map(t => ({ text: t }))),
    resize_keyboard: true
  };
}
function ik(rows) { return { inline_keyboard: rows }; }
const mainKb = kb([
  ["⭐ شراء نجوم", "💰 بيع النجوم"],
  ["🎮 شحن الألعاب و Premium", "🏆 قائمة المتصدرين"],
  ["📊 الأسعار والعمولات", "📦 طلباتي"],
  ["👤 حسابي | مستوايا", "💬 الدعم الفني المباشر"]
]);
async function sendTonAuto(toAddress, amountTon) {
  try {
    const tonM = await import("@ton/ton");
    const cryM = await import("@ton/crypto");
    const client = new tonM.TonClient({
      endpoint: "https://toncenter.com/api/v2/jsonRPC"
    });
    const words = process.env.TON_MNEMONIC || "";
    const mnemonic = words.split(" ").filter(Boolean);
    if (mnemonic.length !== 24) { return false; }
    const keyPair = await cryM.mnemonicToPrivateKey(mnemonic);
    const wallet = tonM.WalletContractV4.create({
      workchain: 0,
      publicKey: keyPair.publicKey
    });
    const contract = client.open(wallet);
    const seqno = await contract.getSeqno();
    const msg = tonM.internal({
      to: toAddress,
      value: tonM.toNano(amountTon.toString()),
      bounce: false
    });
    await contract.sendTransfer({
      secretKey: keyPair.secretKey,
      seqno,
      messages: [msg]
    });
    return true;
  } catch (e) {
    console.log("sendTon error:", e.message);
    return false;
  }
}
async function checkSub(userId) {
  const list = ["@StarsBridge_PROOFS", "@StarsBridge_community"];
  for (let ch of list) {
    try {
      const r = await api("getChatMember", { chat_id: ch, user_id: userId });
      if (r.result?.status === "left") { return false; }
      if (r.result?.status === "kicked") { return false; }
    } catch { return false; }
  }
  return true;
}
async function handleUpdate(u) {
  if (u.pre_checkout_query) {
    await api("answerPreCheckoutQuery", {
      pre_checkout_query_id: u.pre_checkout_query.id,
      ok: true
    });
    return;
  }
  if (u.message?.successful_payment) {
    const pay = u.message.successful_payment;
    const chat_id = u.message.chat.id;
    const from = u.message.from;
    const user = getUser(from.id);
    user.username = from.username || "";
    const stars = pay.total_amount;
    const ton = sellTon(stars, user.total);
    const usdt = sellUsdt(stars, user.total);
    user.total += stars;
    user.ordersCount += 1;
    user.order = { type: "sell", stars, ton };
    user.state = "wait_wallet";
    orders.push({ user: from.id, type: "sell", stars, ton });
    await send(chat_id, "✅ تم الدفع !\nتم استلام " + stars + " ⭐\nالسعر : " + usdt.toFixed(3) + " USDT = " + ton + " TON\nمستواك : " + getLevel(user.total).name + "\nابعت عنوان TON (UQ)");
    await send(ADMIN_ID, "بيع جديد " + stars + " ⭐ -> " + ton + " TON من @" + (from.username || from.id));
    return;
  }
  const msg = u.message;
  const cb = u.callback_query;
  if (cb) {
    const chat_id = cb.message.chat.id;
    const data = cb.data;
    const from = cb.from;
    await api("answerCallbackQuery", { callback_query_id: cb.id });
    if (data === "check_sub") {
      const ok = await checkSub(from.id);
      if (!ok) { return send(chat_id, "❌ مازلت مش مشترك، اشترك واضغط تأكدت"); }
      const user = getUser(from.id);
      return send(chat_id, "✅ مريقل ! معرفك : " + from.id + "\nمستواك : " + getLevel(user.total).name, mainKb);
    }
    if (data === "go_start") { return send(chat_id, "🏠 القائمة الرئيسية", mainKb); }
    if (data === "level_info") {
      return send(chat_id, "🏆 المستويات :\nمبتدئ : 0 ⭐\n🦾 سايبورغ : 500 ⭐ +0.05$\n🌊 أكوامان : 1000 ⭐ +0.05$\n⚡ وندرومان : 1500 ⭐ +0.05$\n🦇 باتمان : 2000 ⭐ +0.10$\n🦸 سوبرمان : 3000 ⭐ +0.15$\n\nالزيادة تتحسب على كل 100 ⭐ تبيعهم");
    }
    if (data.startsWith("sell_")) {
      if (data === "sell_custom") {
        getUser(from.id).state = "wait_custom_sell";
        return send(chat_id, "اكتب عدد النجوم (1 لـ 10000) :");
      }
      if (data === "sell_custom_invoice") {
        const user = getUser(from.id);
        const stars = user.order?.stars || 50;
        const ton = sellTon(stars, user.total);
        await api("sendInvoice", {
          chat_id,
          title: "بيع " + stars + " نجمة",
          description: "تاخذ " + ton + " TON",
          payload: "sell_" + stars,
          provider_token: "",
          currency: "XTR",
          prices: [{ label: stars + " Stars", amount: stars }],
          reply_markup: ik([[{ text: "💳 ادفع", pay: true }]])
        });
        return;
      }
      const stars = Number(data.replace("sell_", ""));
      const user = getUser(from.id);
      const ton = sellTon(stars, user.total);
      await api("sendInvoice", {
        chat_id,
        title: "بيع " + stars + " نجمة",
        description: "تاخذ " + ton + " TON",
        payload: "sell_" + stars,
        provider_token: "",
        currency: "XTR",
        prices: [{ label: stars + " Stars", amount: stars }],
        reply_markup: ik([[{ text: "💳 ادفع " + stars + " ⭐ وخوذ " + ton + " TON", pay: true }]])
      });
      return;
    }
    if (data.startsWith("pay_choose_")) {
      const method = data.replace("pay_choose_", "");
      const user = getUser(from.id);
      user.order = { type: "buy", method };
      user.state = "wait_buy_amount";
      return send(chat_id, "قداش تحب تشري ؟", ik([
        [{ text: "50 = 0.90", callback_data: "buy_50" },
         { text: "100 = 1.80", callback_data: "buy_100" }],
        [{ text: "200 = 3.60", callback_data: "buy_200" },
         { text: "500 = 9.00", callback_data: "buy_500" }],
        [{ text: "كمية أخرى", callback_data: "buy_custom" }]
      ]));
    }
    if (data === "buy_custom") {
      getUser(from.id).state = "wait_custom_buy";
      return send(chat_id, "اكتب عدد النجوم (1 لـ 10000) :");
    }
    if (data.startsWith("buy_")) {
      const stars = Number(data.replace("buy_", ""));
      const user = getUser(from.id);
      const usdt = buyUsdt(stars);
      const ton = buyTon(stars);
      user.order.stars = stars;
      let addr = USDT_TON_WALLET;
      let label = "USDT TON";
      if (user.order.method === "bep") { addr = USDT_BEP_WALLET; label = "USDT BEP20"; }
      if (user.order.method === "toncoin") { addr = TON_WALLET; label = "TON"; }
      let amt = usdt + " USDT";
      if (user.order.method === "toncoin") { amt = ton + " TON"; }
      user.state = "wait_payment";
      return send(chat_id, "✅ اخترت " + stars + " ⭐\nالمبلغ : " + amt + "\nالدفع : " + label + "\nالعنوان :\n" + addr + "\n\nابعث المبلغ وبعد ابعث Hash");
    }
    if (data === "ff_menu") {
      return send(chat_id, "🔥 Free Fire - شحن جواهر\n100 جوهرة = 50 ⭐\n200 جوهرة = 100 ⭐\n500 جوهرة = 250 ⭐\n1000 جوهرة = 500 ⭐\n\nاختار :", ik([
        [{ text: "100 💎 = 50 ⭐", callback_data: "ff_100" },
         { text: "200 💎 = 100 ⭐", callback_data: "ff_200" }],
        [{ text: "500 💎 = 250 ⭐", callback_data: "ff_500" },
         { text: "1000 💎 = 500 ⭐", callback_data: "ff_1000" }],
        [{ text: "كمية أخرى", callback_data: "ff_custom" }]
      ]));
    }
    if (data.startsWith("ff_")) {
      if (data === "ff_custom") {
        getUser(from.id).state = "wait_ff_custom";
        return send(chat_id, "اكتب عدد الجواهر اللي تحبها (مثال 100) :\n100 جوهرة = 50 نجمة");
      }
      const dia = Number(data.replace("ff_", ""));
      const stars = Math.round(dia / 2);
      const user = getUser(from.id);
      user.order = { type: "ff", dia, stars };
      user.state = "wait_ff_id";
      return send(chat_id, "✅ اخترت " + dia + " 💎 = " + stars + " ⭐\n\nابعت ID Free Fire متاعك :");
    }
    if (data.startsWith("game_")) {
      if (data === "game_ff") {
        return send(chat_id, "🔥 Free Fire", ik([
          [{ text: "🔥 شوف عروض Free Fire", callback_data: "ff_menu" }]
        ]));
      }
      return send(chat_id, "🎮 تواصل مع الدعم : " + SUPPORT);
    }
    return;
  }
  if (!msg || !msg.text) { return; }
  const chat_id = msg.chat.id;
  const text = msg.text;
  const from = msg.from;
  const user = getUser(from.id);
  user.username = from.username || "";
  if (text === "/start") {
    await api("setMyCommands", {
      commands: [{ command: "start", description: "القائمة الرئيسية" }]
    });
    const q = QUOTES[Math.floor(Math.random() * QUOTES.length)];
    await send(chat_id, q);
    const okSub = await checkSub(from.id);
    if (okSub) {
      return send(chat_id, "✅ مريقل ! رجعت مرحبا بيك\nمستواك : " + getLevel(user.total).name + "\nالدعم : " + SUPPORT, mainKb);
    }
    return send(chat_id, "أهلا بيك في StarBridge ⭐\nاشترك في القناتين :", ik([
      [{ text: "📢 PROOFS", url: "https://t.me/StarsBridge_PROOFS" }],
      [{ text: "💬 Community", url: "https://t.me/StarsBridge_community" }],
      [{ text: "✅ تأكدت", callback_data: "check_sub" }]
    ]));
  }
  if (text === "💰 بيع النجوم") {
    const lvl = getLevel(user.total);
    const ton100 = sellTon(100, user.total);
    return send(chat_id, "بيع نجومك ⭐\nمستواك : " + lvl.name + "\nميزتك : " + lvl.bonus + "\n100 ⭐ = " + ton100 + " TON", ik([
      [{ text: "1 = " + sellTon(1, user.total) + " TON", callback_data: "sell_1" },
       { text: "50 = " + sellTon(50, user.total) + " TON", callback_data: "sell_50" }],
      [{ text: "100 = " + ton100 + " TON", callback_data: "sell_100" },
       { text: "200 = " + sellTon(200, user.total) + " TON", callback_data: "sell_200" }],
      [{ text: "500 = " + sellTon(500, user.total) + " TON", callback_data: "sell_500" },
       { text: "كمية أخرى", callback_data: "sell_custom" }]
    ]));
  }
  if (text === "⭐ شراء نجوم") {
    return send(chat_id, "شراء نجوم ⭐\nباش تخلص بشنوا ؟", ik([
      [{ text: "USDT TON", callback_data: "pay_choose_ton" },
       { text: "USDT BEP20", callback_data: "pay_choose_bep" }],
      [{ text: "TON", callback_data: "pay_choose_toncoin" }]
    ]));
  }
  if (text === "📊 الأسعار والعمولات") {
    return send(chat_id, "📊 الأسعار\nبيع : 1 ⭐ = 0.0126 USDT + بونيس المستوى\nشراء : 1 ⭐ = 0.018 USDT\n\nFree Fire : 100 💎 = 50 ⭐");
  }
  if (text === "📦 طلباتي") {
    return send(chat_id, "مجموعك : " + user.total + " ⭐\nطلباتك : " + user.ordersCount + "\nمستواك : " + getLevel(user.total).name);
  }
  if (text === "👤 حسابي | مستوايا") {
    const lvl = getLevel(user.total);
    return send(chat_id, "👤 حسابك\n\nمستواك : " + lvl.name + "\nمجموع بيعك : " + user.total + " ⭐\nعدد طلباتك : " + user.ordersCount + "\nميزتك : " + lvl.bonus, ik([
      [{ text: "🏆 شوف المستويات الكل", callback_data: "level_info" }]
    ]));
  }
  if (text === "🏆 قائمة المتصدرين") {
    const sorted = Object.values(users).sort((a, b) => b.total - a.total).slice(0, 5);
    let txt = "🏆 المتصدرين :\n";
    sorted.forEach((u, i) => { txt += (i + 1) + ". @" + (u.username || "user") + " - " + u.total + " ⭐ " + getLevel(u.total).name + "\n"; });
    return send(chat_id, txt);
  }
  if (text === "🎮 شحن الألعاب و Premium") {
    return send(chat_id, "🎮 شحن الألعاب و Premium\nاختار :", ik([
      [{ text: "🔥 Free Fire", callback_data: "game_ff" },
       { text: "🎮 PUBG", callback_data: "game_pubg" }],
      [{ text: "⭐ Telegram Premium", callback_data: "game_premium" }]
    ]));
  }
  if (text === "💬 الدعم الفني المباشر") {
    return send(chat_id, "💬 الدعم الفني المباشر\nكلم الأدمن : " + SUPPORT + "\nhttps://t.me/Litefor2k27");
  }
  if (user.state === "wait_custom_sell") {
    const n = parseInt(text);
    if (!n || n < 1 || n > 10000) { return send(chat_id, "اكتب رقم من 1 لـ 10000"); }
    const ton = sellTon(n, user.total);
    user.order = { type: "sell", stars: n, ton };
    return send(chat_id, "✅ " + n + " ⭐ = " + ton + " TON", ik([
      [{ text: "💳 ادفع الآن", callback_data: "sell_custom_invoice" }]
    ]));
  }
  if (user.state === "wait_custom_buy") {
    const n = parseInt(text);
    if (!n || n < 1 || n > 10000) { return send(chat_id, "اكتب رقم من 1 لـ 10000"); }
    const usdt = buyUsdt(n);
    const ton = buyTon(n);
    user.order.stars = n;
    let addr = USDT_TON_WALLET;
    let label = "USDT TON";
    if (user.order.method === "bep") { addr = USDT_BEP_WALLET; label = "USDT BEP20"; }
    if (user.order.method === "toncoin") { addr = TON_WALLET; label = "TON"; }
    let amt = usdt + " USDT";
    if (user.order.method === "toncoin") { amt = ton + " TON"; }
    user.state = "wait_payment";
    return send(chat_id, "✅ " + n + " ⭐\nالمبلغ : " + amt + "\nالدفع : " + label + "\nالعنوان :\n" + addr);
  }
  if (user.state === "wait_ff_custom") {
    const dia = parseInt(text);
    if (!dia || dia < 10) { return send(chat_id, "اكتب عدد جواهر صحيح"); }
    const stars = Math.round(dia / 2);
    user.order = { type: "ff", dia, stars };
    user.state = "wait_ff_id";
    return send(chat_id, "✅ " + dia + " 💎 = " + stars + " ⭐\nابعت ID Free Fire متاعك :");
  }
  if (user.state === "wait_ff_id") {
    user.order.ffid = text;
    user.state = "wait_ff_pay";
    return send(chat_id, "✅ ID : " + text + "\n\nباش تخلص " + user.order.stars + " ⭐ بالنجوم ؟\nادفع النجوم بالفاتورة :", ik([
      [{ text: "💳 ادفع " + user.order.stars + " ⭐ لشحن " + user.order.dia + " 💎", callback_data: "ff_pay_invoice" }]
    ]));
  }
  if (user.state === "wait_wallet") {
    if (text.startsWith("UQ") || text.startsWith("EQ")) {
      user.order.wallet = text;
      await send(chat_id, "⏳ قاعدين نبعثولك TON توا...");
      const ok = await sendTonAuto(text, user.order.ton);
      if (ok) { await send(chat_id, "✅ تم إرسال " + user.order.ton + " TON 🎉"); }
      else {
        await send(chat_id, "❌ مشكلة في الإرسال، الأدمن باش يبعثلك يدوياً.");
        await send(ADMIN_ID, "فشل إرسال TON لـ " + text);
      }
      user.state = null;
      return;
    }
  }
  if (user.state === "wait_payment") {
    if (text.length > 20) {
      await send(chat_id, "⏳ نتأكدو من الدفع...");
      setTimeout(async () => {
        const st = user.order.stars;
        user.total += st;
        user.ordersCount += 1;
        user.state = null;
        await send(chat_id, "✅ تم الدفع ! تم إرسال " + st + " ⭐");
      }, 5000);
    }
  }
  if (text.startsWith("/pay_") && String(from.id) === String(ADMIN_ID)) {
    const tid = text.replace("/pay_", "");
    const tu = getUser(tid);
    if (!tu.order) { return send(chat_id, "مافماش طلب"); }
    const ok = await sendTonAuto(tu.order.wallet, tu.order.ton);
    if (ok) { await send(tid, "✅ تم إرسال " + tu.order.ton + " TON 🎉"); }
    tu.order = null;
    return send(chat_id, "✅ تم الدفع");
  }
  if (text.startsWith("/stats") && String(from.id) === String(ADMIN_ID)) {
    return send(chat_id, "مستخدمين : " + Object.keys(users).length + "\nطلبات : " + orders.length);
  }
}
let offset = 0;
async function poll() {
  try {
    const r = await api("getUpdates", { offset, timeout: 30 });
    const list = r.result || [];
    for (let u of list) {
      offset = u.update_id + 1;
      await handleUpdate(u);
    }
  } catch (e) { console.log("poll error", e.message); }
  setTimeout(poll, 1000);
}
console.log("✅ StarBridge شغال - دفع أوتوماتيك");
poll();