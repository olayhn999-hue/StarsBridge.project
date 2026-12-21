import { Telegraf, Markup } from "telegraf";

const BOT_TOKEN = (process.env.BOT_TOKEN || "").trim();
const ADMIN_ID = Number((process.env.ADMIN_ID || "0").trim()) || 0;
const SUPPORT_USERNAME = (process.env.SUPPORT_USERNAME || "@Litefor2k27").trim();
const BOT_TON_WALLET = (
  process.env.BOT_TON_WALLET || "UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c"
).trim();

if (!BOT_TOKEN) {
  console.error("ERROR: BOT_TOKEN is missing in Railway Variables.");
  process.exit(1);
}

const MIN_SELL_STARS = 50;
const SELL_RATE_PER_100 = 1.5;
const BUY_RATE_PER_100 = 1.5;
const TON_ADDR_REGEX = /^(UQ|EQ|0Q)[A-Za-z0-9_-]{46}$/;

const LEVELS = [
  { name: "مبتدئ", minStars: 0, sellBonusPct: 0, buyDiscountPct: 0 },
  { name: "برونزي 🥉", minStars: 500, sellBonusPct: 1, buyDiscountPct: 0 },
  { name: "فضي 🥈", minStars: 2000, sellBonusPct: 2, buyDiscountPct: 1 },
  { name: "ذهبي 🥇", minStars: 5000, sellBonusPct: 3.5, buyDiscountPct: 2 },
  { name: "VIP 💎", minStars: 15000, sellBonusPct: 5, buyDiscountPct: 3 },
];

const users = new Map();
const sessions = new Map();
const orders = new Map();

function getUser(userId) {
  if (!users.has(userId)) {
    users.set(userId, {
      level: "مبتدئ",
      balanceUsdt: 0,
      starsSold: 0,
      starsBought: 0,
      wallet: null,
      history: [],
    });
  }
  return users.get(userId);
}

function getSession(userId) {
  if (!sessions.has(userId)) {
    sessions.set(userId, { step: null, data: {} });
  }
  return sessions.get(userId);
}

function clearSession(userId) {
  sessions.set(userId, { step: null, data: {} });
}

function getLevelInfo(user) {
  const totalVolume = (user.starsSold || 0) + (user.starsBought || 0);
  let current = LEVELS[0];
  let next = null;

  for (let i = 0; i < LEVELS.length; i++) {
    if (totalVolume >= LEVELS[i].minStars) {
      current = LEVELS[i];
      next = LEVELS[i + 1] || null;
    }
  }
  return { current, next, totalVolume };
}

function syncUserLevel(user) {
  const { current } = getLevelInfo(user);
  user.level = current.name;
  return current;
}

function calcSellUsdtForUser(stars, user) {
  const { current } = getLevelInfo(user);
  const base = (stars / 100) * SELL_RATE_PER_100;
  const bonus = base * (current.sellBonusPct / 100);
  return Number((base + bonus).toFixed(4));
}

function calcBuyUsdtForUser(stars, user) {
  const { current } = getLevelInfo(user);
  const base = (stars / 100) * BUY_RATE_PER_100;
  const discount = base * (current.buyDiscountPct / 100);
  return Number((base - discount).toFixed(4));
}

function fmtUsdt(val) {
  const s = Number(val).toFixed(4).replace(/\.?0+$/, "");
  return s || "0";
}

function isValidTonAddress(addr) {
  return TON_ADDR_REGEX.test(String(addr || "").trim());
}

function mainReplyKeyboard() {
  return Markup.keyboard([
    ["/start"],
    ["بيع النجوم 💰", "شراء النجوم ⭐", "رصيدي 💳"],
    ["المستويات 🏆", "الدعم 🛠️"],
  ])
    .resize()
    .persistent();
}

function buildGridKeyboard(prefix, user) {
  const presets = [50, 100, 200, 500, 1000];
  const calcFn =
    prefix === "sell"
      ? (stars) => calcSellUsdtForUser(stars, user)
      : (stars) => calcBuyUsdtForUser(stars, user);

  const rows = [];
  for (let i = 0; i < presets.length; i += 2) {
    const pair = presets.slice(i, i + 2).map((stars) =>
      Markup.button.callback(
        `${stars} = ${fmtUsdt(calcFn(stars))} USDT`,
        `${prefix}_qty:${stars}`
      )
    );
    rows.push(pair);
  }

  rows.push([
    Markup.button.callback("Custom", `${prefix}_custom`),
    Markup.button.callback("Main Menu", "main_menu"),
  ]);

  return Markup.inlineKeyboard(rows);
}

function sellPayKeyboard(stars, payout) {
  return Markup.inlineKeyboard([
    [Markup.button.pay(`Pay ${stars} XTR -> ${payout} USDT`)],
    [Markup.button.callback("Main Menu", "main_menu")],
  ]);
}

function useSavedWalletInlineKeyboard(orderId) {
  return Markup.inlineKeyboard([
    [Markup.button.callback("Use Saved Wallet", `order_saved_wallet:${orderId}`)],
  ]);
}

function buyConfirmKeyboard(stars, cost) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        `Paid ${cost} USDT -> ${stars} XTR`,
        `buy_paid:${stars}`
      ),
    ],
    [Markup.button.callback("Main Menu", "main_menu")],
  ]);
}

function supportKeyboard() {
  const cleanUser = SUPPORT_USERNAME.replace(/^@/, "");
  return Markup.inlineKeyboard([
    [Markup.button.url("Support", `https://t.me/${cleanUser}`)],
    [Markup.button.callback("Main Menu", "main_menu")],
  ]);
}

function adminOrderKeyboard(orderId) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback("Approve", `admin_approve:${orderId}`),
      Markup.button.callback("Reject", `admin_reject:${orderId}`),
    ],
  ]);
}

function startText(user) {
  syncUserLevel(user);
  return [
    "✅ مريقـل ! رجعت مرحبا بيك",
    `مستواك: ${user.level}`,
    `الدعم: ${SUPPORT_USERNAME}`,
  ].join("\n");
}

function sellMenuText(user) {
  const levelInfo = syncUserLevel(user);
  return [
    "⭐ بيع نجومك",
    `مستواك: ${user.level}`,
    `ميزتك: $${fmtUsdt(user.balanceUsdt)}`,
    `100 ⭐ = ${fmtUsdt(SELL_RATE_PER_100)} USDT (TON) (+${levelInfo.sellBonusPct}% مكافأة)`,
    `أقل كمية للبيع: ${MIN_SELL_STARS} نجمة`,
  ].join("\n");
}

function buyMenuText(user) {
  const levelInfo = syncUserLevel(user);
  return [
    "⭐ شراء النجوم",
    `مستواك: ${user.level}`,
    `ميزتك: $${fmtUsdt(user.balanceUsdt)}`,
    `100 ⭐ = ${fmtUsdt(BUY_RATE_PER_100)} USDT (TON) (-${levelInfo.buyDiscountPct}% خصم)`,
    "1 نجمة = 0.015$",
  ].join("\n");
}

async function sendSellInvoiceCard(ctx, stars) {
  if (!Number.isInteger(stars) || stars < MIN_SELL_STARS) {
    await ctx.reply("❌ أقل كمية للبيع هي 50 نجمة، اكتب 50 أو أكثر");
    return;
  }

  const user = getUser(ctx.from.id);
  syncUserLevel(user);
  const payout = fmtUsdt(calcSellUsdtForUser(stars, user));

  await ctx.reply(`بيع ${stars} نجمة\nتاخذ ${payout} USDT (TON)`);

  await ctx.replyWithInvoice({
    title: `بيع ${stars} نجمة في StarBridge`,
    description: `بيع ${stars} نجمة مقابل ${payout} USDT (TON)`,
    payload: JSON.stringify({ type: "sell_stars", stars, payout, ts: Date.now() }),
    provider_token: "",
    currency: "XTR",
    prices: [{ label: `بيع ${stars} نجمة`, amount: stars }],
    reply_markup: sellPayKeyboard(stars, payout).reply_markup,
  });
}

const bot = new Telegraf(BOT_TOKEN);

bot.catch((err) => {
  console.error("Bot error:", err);
});

async function startBuyFlow(ctx, stars) {
  if (!Number.isInteger(stars) || stars <= 0) {
    await ctx.reply("❌ اكتب عدداً صحيحاً أكبر من 0.");
    return;
  }

  const user = getUser(ctx.from.id);
  syncUserLevel(user);
  const cost = fmtUsdt(calcBuyUsdtForUser(stars, user));

  await ctx.reply(
    [
      `شراء ${stars} نجمة / المبلغ: ${cost} USDT (TON)`,
      "",
      "حوّل المبلغ إلى محفظة البوت الرسمية على شبكة TON:",
      `\`${BOT_TON_WALLET}\``,
      "",
      "ثم اضغط على زر التأكيد:",
    ].join("\n"),
    {
      parse_mode: "Markdown",
      ...buyConfirmKeyboard(stars, cost),
    }
  );
}

bot.start(async (ctx) => {
  clearSession(ctx.from.id);
  const user = getUser(ctx.from.id);
  await ctx.reply(startText(user), mainReplyKeyboard());
});

bot.hears("بيع النجوم 💰", async (ctx) => {
  clearSession(ctx.from.id);
  const user = getUser(ctx.from.id);
  await ctx.reply(sellMenuText(user), buildGridKeyboard("sell", user));
});

bot.hears("شراء النجوم ⭐", async (ctx) => {
  clearSession(ctx.from.id);
  const user = getUser(ctx.from.id);
  await ctx.reply(buyMenuText(user), buildGridKeyboard("buy", user));
});

bot.hears("رصيدي 💳", async (ctx) => {
  clearSession(ctx.from.id);
  const user = getUser(ctx.from.id);
  syncUserLevel(user);
  const walletDisplay = user.wallet || "غير مسجلة";
  const recent = user.history.slice(-5);
  const historyText = recent.length ? recent.map((x) => `• ${x}`).join("\n") : "لا توجد عمليات بعد.";

  await ctx.reply(
    [
      "💳 رصيدك وحسابك",
      `مستواك: ${user.level}`,
      `ميزتك: $${fmtUsdt(user.balanceUsdt)} USDT`,
      `محفظة TON: \`${walletDisplay}\``,
      `نجوم مباعة: ${user.starsSold} | نجوم مشتراة: ${user.starsBought}`,
      "",
      "آخر العمليات:",
      historyText,
    ].join("\n"),
    { parse_mode: "Markdown", ...mainReplyKeyboard() }
  );
});

bot.hears("المستويات 🏆", async (ctx) => {
  clearSession(ctx.from.id);
  const user = getUser(ctx.from.id);
  const { current, next, totalVolume } = getLevelInfo(user);
  syncUserLevel(user);

  const lines = LEVELS.map((lvl) => {
    const mark = lvl.name === current.name ? "👉 " : "• ";
    return `${mark}${lvl.name}: من ${lvl.minStars} ⭐ | مكافأة بيع +${lvl.sellBonusPct}% | خصم شراء -${lvl.buyDiscountPct}%`;
  });

  const nextLine = next
    ? `باقي ليك ${Math.max(0, next.minStars - totalVolume)} ⭐ باش توصل لـ ${next.name}`
    : "وصلت لأعلى مستوى في البوت 👑";

  await ctx.reply(
    [
      "🏆 نظام المستويات",
      `مستواك الحالي: ${current.name}`,
      `مجموع نشاطك: ${totalVolume} ⭐`,
      nextLine,
      "",
      ...lines,
    ].join("\n"),
    mainReplyKeyboard()
  );
});

bot.hears("الدعم 🛠️", async (ctx) => {
  clearSession(ctx.from.id);
  await ctx.reply(
    [
      "🛠️ الدعم الفني",
      `حساب الدعم: ${SUPPORT_USERNAME}`,
      "إذا عندك مشكلة في التحويل أو طلب معلق، ابعث رقم الطلب (Order ID) مع سكرينشوت.",
    ].join("\n"),
    supportKeyboard()
  );
});

bot.action("main_menu", async (ctx) => {
  clearSession(ctx.from.id);
  const user = getUser(ctx.from.id);
  await ctx.editMessageText(startText(user));
  await ctx.answerCbQuery();
});

bot.action("sell_custom", async (ctx) => {
  const session = getSession(ctx.from.id);
  session.step = "waiting_sell_custom_stars";
  await ctx.answerCbQuery();
  await ctx.reply(`✏️ اكتب عدد النجوم التي تريد بيعها (${MIN_SELL_STARS} أو أكثر):`);
});

bot.action("buy_custom", async (ctx) => {
  const session = getSession(ctx.from.id);
  session.step = "waiting_buy_custom_stars";
  await ctx.answerCbQuery();
  await ctx.reply("✏️ اكتب عدد النجوم التي تريد شراءها (مثال: 100 أو 250):");
});

bot.action(/^sell_qty:(\d+)$/, async (ctx) => {
  const stars = Number(ctx.match[1]);
  await ctx.answerCbQuery();
  await sendSellInvoiceCard(ctx, stars);
});

bot.action(/^buy_qty:(\d+)$/, async (ctx) => {
  const stars = Number(ctx.match[1]);
  await ctx.answerCbQuery();
  await startBuyFlow(ctx, stars);
});

bot.on("pre_checkout_query", async (ctx) => {
  await ctx.answerPreCheckoutQuery(true);
});

bot.on("message", async (ctx, next) => {
  const payment = ctx.message?.successful_payment;
  if (!payment) return next();

  let meta = {};
  try {
    meta = JSON.parse(payment.invoice_payload || "{}");
  } catch {
    meta = {};
  }

  const userId = ctx.from.id;
  const user = getUser(userId);
  const levelInfo = syncUserLevel(user);
  const stars = Number(meta.stars || payment.total_amount || 0);
  const payout = meta.payout || fmtUsdt(calcSellUsdtForUser(stars, user));
  const unitPrice = stars > 0 ? fmtUsdt(Number(payout) / stars) : "0.015";
  const orderId = `SELL_XTR_${userId}_${Date.now()}`;

  orders.set(orderId, {
    id: orderId,
    type: "sell",
    userId,
    username: ctx.from.username || "",
    stars,
    usdt: Number(payout),
    wallet: null,
    telegramChargeId: payment.telegram_payment_charge_id,
    status: "awaiting_wallet",
  });

  const session = getSession(userId);
  session.step = "waiting_order_wallet";
  session.data = { activeOrderId: orderId };

  user.history.push(`بيع ${stars} ⭐ (${payout} USDT) - بانتظار المحفظة`);

  const lines = [
    "✅ تم الدفع !",
    `تم استلام ${stars} ⭐`,
    `السعر : ${unitPrice} USDT (${payout} USDT)`,
    `مستواك : ${levelInfo.name}`,
    "ابعث عنوان (UQ) TON",
  ];

  if (user.wallet && isValidTonAddress(user.wallet)) {
    await ctx.reply(lines.join("\n"), useSavedWalletInlineKeyboard(orderId));
  } else {
    await ctx.reply(lines.join("\n"), mainReplyKeyboard());
  }
});

bot.action(/^order_saved_wallet:(.+)$/, async (ctx) => {
  const orderId = ctx.match[1];
  const userId = ctx.from.id;
  const user = getUser(userId);
  const order = orders.get(orderId);

  if (!order || order.userId !== userId) {
    await ctx.answerCbQuery("الطلب غير موجود.");
    return;
  }

  if (!user.wallet || !isValidTonAddress(user.wallet)) {
    await ctx.answerCbQuery("لا يوجد عنوان محفوظ صالح.");
    return;
  }

  order.wallet = user.wallet;
  order.status = "pending";
  clearSession(userId);

  await ctx.answerCbQuery();
  await ctx.reply(
    `✅ تم اعتماد العنوان المحفوظ \`${user.wallet}\` للطلب (${orderId}). جاري التحويل...`,
    { parse_mode: "Markdown", ...mainReplyKeyboard() }
  );

  if (ADMIN_ID) {
    await bot.telegram.sendMessage(
      ADMIN_ID,
      [
        `🔔 دفع نجوم XTR جديد (${orderId})`,
        `المستخدم: ${userId} (@${ctx.from.username || "none"})`,
        `النجوم: ${order.stars} ⭐`,
        `المستحق: ${order.usdt} USDT (TON)`,
        `المحفظة: \`${order.wallet}\``,
      ].join("\n"),
      { parse_mode: "Markdown", ...adminOrderKeyboard(orderId) }
    );
  }
});

bot.action(/^buy_paid:(\d+)$/, async (ctx) => {
  const stars = Number(ctx.match[1]);
  const userId = ctx.from.id;
  const user = getUser(userId);
  const cost = fmtUsdt(calcBuyUsdtForUser(stars, user));

  const orderId = `BUY_${userId}_${Date.now()}`;
  orders.set(orderId, {
    id: orderId,
    type: "buy",
    userId,
    username: ctx.from.username || "",
    stars,
    usdt: Number(cost),
    status: "pending",
  });

  user.history.push(`شراء ${stars} ⭐ (${cost} USDT) - قيد المراجعة`);
  clearSession(userId);

  await ctx.editMessageText(
    `⏳ تم تسجيل طلب الشراء (${orderId}) لـ ${stars} نجمة مقابل ${cost} USDT (TON).\nسيتم إرسال النجوم فور تأكيد التحويل.`
  );

  if (ADMIN_ID) {
    await bot.telegram.sendMessage(
      ADMIN_ID,
      [
        `🔔 طلب شراء جديد (${orderId})`,
        `المستخدم: ${userId} (@${ctx.from.username || "none"})`,
        `النجوم: ${stars} ⭐`,
        `المبلغ: ${cost} USDT (TON)`,
      ].join("\n"),
      adminOrderKeyboard(orderId)
    );
  }

  await ctx.answerCbQuery();
});

bot.action(/^admin_(approve|reject):(.+)$/, async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) {
    await ctx.answerCbQuery("غير مسموح.", { show_alert: true });
    return;
  }

  const decision = ctx.match[1];
  const orderId = ctx.match[2];
  const order = orders.get(orderId);

  if (!order || order.status !== "pending") {
    await ctx.answerCbQuery("الطلب غير موجود أو تمت معالجته.");
    return;
  }

  const targetUser = getUser(order.userId);

  if (decision === "approve") {
    order.status = "approved";
    if (order.type === "sell") {
      targetUser.starsSold += order.stars;
      targetUser.balanceUsdt = Number((targetUser.balanceUsdt + order.usdt).toFixed(4));
      targetUser.history.push(`بيع ${order.stars} ⭐ (${order.usdt} USDT) - مكتمل ✅`);
      syncUserLevel(targetUser);
      await bot.telegram.sendMessage(
        order.userId,
        `✅ تم قبول طلب البيع (${orderId}) وتحويل ${order.usdt} USDT (TON) إلى محفظتك.`
      );
    } else {
      targetUser.starsBought += order.stars;
      targetUser.history.push(`شراء ${order.stars} ⭐ (${order.usdt} USDT) - مكتمل ✅`);
      syncUserLevel(targetUser);
      await bot.telegram.sendMessage(
        order.userId,
        `✅ تم قبول طلب الشراء (${orderId}) وإرسال ${order.stars} نجمة إلى حسابك.`
      );
    }
    await ctx.editMessageText(`${ctx.callbackQuery.message.text}\n\n✅ تم القبول.`);
  } else {
    order.status = "rejected";
    targetUser.history.push(`طلب ${orderId} - مرفوض ❌`);
    await bot.telegram.sendMessage(
      order.userId,
      `❌ تم رفض الطلب (${orderId}). تواصل مع الدعم ${SUPPORT_USERNAME}.`
    );
    await ctx.editMessageText(`${ctx.callbackQuery.message.text}\n\n❌ تم الرفض.`);
  }

  await ctx.answerCbQuery();
});

bot.on("text", async (ctx) => {
  const userId = ctx.from.id;
  const text = (ctx.message.text || "").trim();
  const session = getSession(userId);

  if (session.step === "waiting_sell_custom_stars") {
    if (!/^\d+$/.test(text)) {
      await ctx.reply("❌ أقل كمية للبيع هي 50 نجمة، اكتب 50 أو أكثر");
      return;
    }
    clearSession(userId);
    await sendSellInvoiceCard(ctx, Number(text));
    return;
  }

  if (session.step === "waiting_buy_custom_stars") {
    if (!/^\d+$/.test(text) || Number(text) <= 0) {
      await ctx.reply("❌ اكتب عدداً صحيحاً أكبر من 0.");
      return;
    }
    clearSession(userId);
    await startBuyFlow(ctx, Number(text));
    return;
  }

  if (session.step === "waiting_order_wallet") {
    if (!isValidTonAddress(text)) {
      await ctx.reply(
        "❌ عنوان المحفظة غير صحيح. يجب أن يبدأ بـ UQ أو EQ أو 0Q ويكون بطول صحيح. أعد الإدخال:"
      );
      return;
    }

    const user = getUser(userId);
    user.wallet = text;

    const orderId = session.data.activeOrderId;
    const order = orderId ? orders.get(orderId) : null;
    if (order) {
      order.wallet = text;
      order.status = "pending";
    }

    clearSession(userId);

    await ctx.reply(
      `✅ تم حفظ العنوان \`${text}\` وتسجيل الطلب (${orderId || "N/A"}). سيتم التحويل بعد المراجعة.`,
      { parse_mode: "Markdown", ...mainReplyKeyboard() }
    );

    if (ADMIN_ID && order) {
      await bot.telegram.sendMessage(
        ADMIN_ID,
        [
          `🔔 دفع نجوم XTR جديد (${orderId})`,
          `المستخدم: ${userId} (@${ctx.from.username || "none"})`,
          `النجوم: ${order.stars} ⭐`,
          `المستحق: ${order.usdt} USDT (TON)`,
          `المحفظة: \`${text}\``,
        ].join("\n"),
        { parse_mode: "Markdown", ...adminOrderKeyboard(orderId) }
      );
    }
  }
});

bot.launch().then(() => {
  console.log("StarsBridge bot is running...");
});

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));