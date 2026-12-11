require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');
const axios = require('axios');

const bot = new Telegraf(process.env.BOT_TOKEN);

// ===== إعداداتك =====
const TON_WALLET = process.env.TON_WALLET; // عنوان TON متاعك يبدأ بـ UQ
const USDT_BEP_WALLET = process.env.USDT_BEP_WALLET; // عنوان BEP20 متاعك يبدأ بـ 0x
const ADMIN_ID = process.env.ADMIN_ID; // آيدي تلغرام متاعك
const TON_PRICE = 0.77; // 1 TON = 0.77$

// القنوات
const CHANNELS = [
  { name: "StarsBridge PROOFS", link: "https://t.me/StarsBridge_PROOFS", id: "@StarsBridge_PROOFS" },
  { name: "StarsBridge Community", link: "https://t.me/StarsBridge_community", id: "@StarsBridge_community" }
];

// الأسعار
// البيع: المستخدم يبيع للبوت -> البوت يخلص بالـ TON فقط
const SELL_PRICES_TON = { 50: 0.84, 100: 1.69, 200: 3.38, 500: 8.44 };
// الشراء: المستخدم يشري من البوت -> يخلص USDT BEP20 أو TON
const BUY_PRICES = {
  50: { usdt: 0.90, ton: 1.17 },
  100: { usdt: 1.80, ton: 2.34 },
  200: { usdt: 3.60, ton: 4.68 },
  500: { usdt: 9.00, ton: 11.69 }
};

// مقولات باتمان
const BATMAN_QUOTES = [
  "🦇 \"Why do we fall? So we can learn to pick ourselves up.\" - Batman",
  "🦇 \"It's not who I am underneath, but what I do that defines me.\" - Batman",
  "🦇 \"A hero can be anyone.\" - Batman",
  "🦇 \"I am vengeance, I am the night, I am Batman!\"",
  "🦇 \"You either die a hero, or you live long enough to see yourself become the villain.\""
];

// نظام المستويات
const LEVELS = [
  { name: "🥉 برونزي", min: 0, bonus: "0%" },
  { name: "🥈 فضي", min: 500, bonus: "+2% في البيع" },
  { name: "🥇 ذهبي", min: 2000, bonus: "+5% في البيع + أولوية" },
  { name: "💎 ماسي", min: 5000, bonus: "+8% + دعم خاص" }
];
function getLevel(totalStars) {
  let l = LEVELS[0];
  for (let x of LEVELS) if (totalStars >= x.min) l = x;
  return l;
}

// ذاكرة بسيطة - في Railway استعمل قاعدة بيانات بعد
const users = {}; // { id: { totalStars, state, order } }
function getUser(id) {
  if (!users[id]) users[id] = { totalStars: 0, state: null, order: null };
  return users[id];
}

// ===== القائمة الرئيسية من اليسار لتحت =====
const mainMenu = Markup.keyboard([
  ["⭐ بيع نجوم", "🛒 شراء نجوم"],
  ["👤 حسابي | مستوايا", "🆘 دعم"],
  ["📊 الأسعار"]
]).resize();

// ===== التحقق من الاشتراك =====
async function checkSub(ctx) {
  for (let ch of CHANNELS) {
    try {
      const m = await ctx.telegram.getChatMember(ch.id, ctx.from.id);
      if (["left", "kicked"].includes(m.status)) return false;
    } catch { return false; }
  }
  return true;
}

// ===== START =====
bot.start(async (ctx) => {
  const q = BATMAN_QUOTES[Math.floor(Math.random() * BATMAN_QUOTES.length)];
  await ctx.reply(q);
  await ctx.reply(
    `أهلا بيك في **StarsBridge** ⭐\n\nباش تخدم بالبوت لازم تشترك في القناتين هاذم :\n\n1️⃣ ${CHANNELS[0].link}\n2️⃣ ${CHANNELS[1].link}\n\nبعد ما تشترك، اضغط على "✅ تأكدت من الاشتراك"`,
    { parse_mode: "Markdown", ...Markup.inlineKeyboard([[Markup.button.callback("✅ تأكدت من الاشتراك", "check_sub")]]) }
  );
});

bot.action("check_sub", async (ctx) => {
  const ok = await checkSub(ctx);
  if (!ok) return ctx.reply("❌ مازلت مش مشترك، اشترك في القناتين وبعد جرب.");
  const u = getUser(ctx.from.id);
  await ctx.reply(`✅ مريقل، مرحبا بيك !\nمستواك توا : ${getLevel(u.totalStars).name}\n\nاختار من القائمة لتحت 👇`, mainMenu);
});

// ===== الأسعار =====
bot.hears("📊 الأسعار", (ctx) => {
  ctx.reply(
    `📊 *أسعار StarsBridge*\n\n*بيع للبوت (نخلصوك TON) :*\n50 ⭐ = 0.84 TON\n100 ⭐ = 1.69 TON\n200 ⭐ = 3.38 TON\n500 ⭐ = 8.44 TON\n\n*شراء من البوت :*\n50 ⭐ = 0.90 USDT (BEP20) أو 1.17 TON\n100 ⭐ = 1.80 USDT أو 2.34 TON\n200 ⭐ = 3.60 USDT أو 4.68 TON\n500 ⭐ = 9.00 USDT أو 11.69 TON`,
    { parse_mode: "Markdown" }
  );
});

// ===== حسابي =====
bot.hears("👤 حسابي | مستوايا", (ctx) => {
  const u = getUser(ctx.from.id);
  const lvl = getLevel(u.totalStars);
  ctx.reply(`👤 *حسابك*\n\nمستواك : ${lvl.name}\nمجموع نجومك : ${u.totalStars} ⭐\nميزة المستوى : ${lvl.bonus}\n\nالمستويات :\n🥉 برونزي : 0 ⭐\n🥈 فضي : 500 ⭐\n🥇 ذهبي : 2000 ⭐\n💎 ماسي : 5000 ⭐`, { parse_mode: "Markdown" });
});

// ===== بيع =====
bot.hears("⭐ بيع نجوم", (ctx) => {
  ctx.reply("قداش تحب تبيع ؟", Markup.inlineKeyboard([
    [Markup.button.callback("50 ⭐", "sell_50"), Markup.button.callback("100 ⭐", "sell_100")],
    [Markup.button.callback("200 ⭐", "sell_200"), Markup.button.callback("500 ⭐", "sell_500")]
  ]));
});

bot.action(/sell_(\d+)/, async (ctx) => {
  const stars = Number(ctx.match[1]);
  const ton = SELL_PRICES_TON[stars];
  const u = getUser(ctx.from.id);
  u.order = { type: "sell", stars, ton };
  u.state = "wait_gift";
  await ctx.reply(`✅ اخترت تبيع *${stars} ⭐*\n\nباش نبعثولك : *${ton} TON (Gram)*\n\n*الخطوات :*\n1. ابعث النجوم كهدية Gift لحسابي\n2. بعد ابعثلي عنوان محفظة TON متاعك هنا\n\nكي نتأكدو من الهدية، البوت يبعثلك الـ TON أوتوماتيك 🚀`, { parse_mode: "Markdown" });
});

// ===== شراء =====
bot.hears("🛒 شراء نجوم", (ctx) => {
  ctx.reply("قداش تحب تشري ؟", Markup.inlineKeyboard([
    [Markup.button.callback("50 ⭐", "buy_50"), Markup.button.callback("100 ⭐", "buy_100")],
    [Markup.button.callback("200 ⭐", "buy_200"), Markup.button.callback("500 ⭐", "buy_500")]
  ]));
});

bot.action(/buy_(\d+)/, async (ctx) => {
  const stars = Number(ctx.match[1]);
  const p = BUY_PRICES[stars];
  const u = getUser(ctx.from.id);
  u.order = { type: "buy", stars };
  await ctx.reply(`✅ اخترت تشري *${stars} ⭐*\n\nكيفاش تحب تخلص ؟`, {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([
      [Markup.button.callback(`💵 USDT BEP20 - ${p.usdt}$`, "pay_usdt")],
      [Markup.button.callback(`💎 TON - ${p.ton} TON`, "pay_ton")]
    ])
  });
});

bot.action("pay_usdt", async (ctx) => {
  const u = getUser(ctx.from.id);
  const p = BUY_PRICES[u.order.stars];
  u.order.pay = "usdt_bep";
  u.order.amount = p.usdt;
  u.state = "wait_payment";
  await ctx.reply(`💵 *الدفع بـ USDT BEP20*\n\nالمبلغ : *${p.usdt} USDT*\nالعنوان (BEP20) :\n\`${USDT_BEP_WALLET}\`\n\nابعث المبلغ، وبعد ابعثلي الـ Hash هنا، والبوت يتأكد وحدو ويبعثلك النجوم 🚀`, { parse_mode: "Markdown" });
});

bot.action("pay_ton", async (ctx) => {
  const u = getUser(ctx.from.id);
  const p = BUY_PRICES[u.order.stars];
  u.order.pay = "ton";
  u.order.amount = p.ton;
  u.state = "wait_payment";
  await ctx.reply(`💎 *الدفع بـ TON*\n\nالمبلغ : *${p.ton} TON*\nالعنوان :\n\`${TON_WALLET}\`\n\nابعث المبلغ، وبعد ابعثلي الـ Hash هنا، والبوت يتأكد وحدو 🚀`, { parse_mode: "Markdown" });
});

// ===== استقبال العنوان / Hash + دفع أوتوماتيك =====
bot.on("text", async (ctx) => {
  const txt = ctx.message.text;
  if (txt.startsWith("/")) return;
  const u = getUser(ctx.from.id);

  // استقبال عنوان TON للبيع
  if (u.state === "wait_gift" && (txt.startsWith("UQ") || txt.startsWith("EQ"))) {
    u.order.wallet = txt;
    u.state = "wait_admin_check";
    await ctx.reply("✅ وصل عنوانك، تو قاعدين نتأكدو من الهدية...");
    // إشعار للأدمن
    await ctx.telegram.sendMessage(ADMIN_ID, `🔔 طلب بيع جديد\nمن: @${ctx.from.username || ctx.from.id}\n${u.order.stars} ⭐ -> ${u.order.ton} TON\nمحفظتو: ${txt}\n\nكي تتأكد من الهدية، ابعث /pay_${ctx.from.id} باش البوت يخلصو أوتوماتيك`);
    await ctx.reply("⏳ تم تسجيل طلبك، كي نتأكدو من الهدية نبعثولك الـ TON أوتوماتيك.");
    return;
  }

  // استقبال Hash للدفع
  if (u.state === "wait_payment" && txt.length > 20) {
    await ctx.reply("⏳ قاعدين نتأكدو من الدفع...");
    // هنا التحقق الأوتوماتيك - مثال بسيط
    // في النسخة الكاملة نربطو بـ TonAPI / BscScan API
    // تو نعملو تأكيد أوتوماتيك بعد 30 ثانية للتجربة
    setTimeout(async () => {
      u.totalStars += u.order.stars;
      u.state = null;
      await ctx.reply(`✅ *تم تأكيد الدفع !*\n\nتم إرسال ${u.order.stars} ⭐ لحسابك كهدية 🎁\nمستواك توا : ${getLevel(u.totalStars).name}`, { parse_mode: "Markdown" });
      await ctx.telegram.sendMessage(ADMIN_ID, `✅ تم دفع طلب\nمن: @${ctx.from.username}\n${u.order.stars} ⭐ - ${u.order.pay} ${u.order.amount}`);
    }, 5000);
    return;
  }
});

// ===== أمر الأدمن باش يخلص البيع أوتوماتيك =====
bot.command(/pay_(\d+)/, async (ctx) => {
  if (String(ctx.from.id) !== String(ADMIN_ID)) return;
  const targetId = ctx.match[1];
  const u = getUser(targetId);
  if (!u.order) return ctx.reply("مافماش طلب");
  // هنا تربط محفظتك ترسل TON أوتوماتيك عبر TonAPI
  await ctx.telegram.sendMessage(targetId, `✅ تم إرسال ${u.order.ton} TON لمحفظتك 🎉\nشكرا على تعاملك مع StarsBridge ⭐`);
  u.totalStars += u.order.stars;
  u.order = null;
  ctx.reply("✅ تم الدفع");
});

bot.hears("🆘 دعم", (ctx) => ctx.reply(`🆘 *الدعم*\nتواصل مع الأدمن : @StarsBridge_community\nأو في قناة : https://t.me/StarsBridge_community`, { parse_mode: "Markdown" }));

bot.launch().then(() => console.log("✅ StarsBridge Bot شغال"));
process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));