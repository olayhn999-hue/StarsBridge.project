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
const SELL_RATE_PER_100 = 1.5; // USDT (TON) per 100 stars
const BUY_RATE_PER_100 = 1.5;  // USDT (TON) per 100 stars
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
        `${stars} = ${fmtUsdt(calcFn(stars))} USDT`, `${prefix}_qty:${stars}` ) ); rows.push(pair); }  rows.push([ Markup.button.callback("كمية أخرى ✏️", `${prefix}_custom`),
    Markup.button.callback("القائمة الرئيسية", "main_menu"),
  ]);

  return Markup.inlineKeyboard(rows);
}

function savedWalletKeyboard(stars) {
  return Markup.inlineKeyboard([
    [Markup.button.callback("✅ استخدام العنوان المحفوظ", `use_saved_wallet:${stars}`)], [ Markup.button.callback("تغيير المحفظة ✏️", "sell_change_wallet"), Markup.button.callback("القائمة الرئيسية", "main_menu"), ], ]); }  function sellConfirmKeyboard(stars, payout) { return Markup.inlineKeyboard([ [ Markup.button.callback( `💳 ادفع ${stars} ⭐ وخوذ ${payout} USDT (TON)`, `sell_sent:${stars}`
      ),
    ],
    [
      Markup.button.callback("تغيير المحفظة", "sell_change_wallet"),
      Markup.button.callback("القائمة الرئيسية", "main_menu"),
    ],
  ]);
}

function buyConfirmKeyboard(stars, cost) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        `💳 ادفع ${cost} USDT (TON) وخوذ ${stars} ⭐`,
        `buy_paid:${stars}` ), ], [Markup.button.callback("القائمة الرئيسية", "main_menu")], ]); }  function supportKeyboard() { const cleanUser = SUPPORT_USERNAME.replace(/^@/, ""); return Markup.inlineKeyboard([ [Markup.button.url("💬 مراسلة الدعم", `https://t.me/${cleanUser}`)],
    [Markup.button.callback("القائمة الرئيسية", "main_menu")],
  ]);
}

function adminOrderKeyboard(orderId) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback("✅ قبول", `admin_approve:${orderId}`), Markup.button.callback("❌ رفض", `admin_reject:${orderId}`),
    ],
  ]);
}

function startText(user) {
  syncUserLevel(user);
  return [
    "✅ مريقـل ! رجعت مرحبا بيك",
    `مستواك: ${user.level}`, `الدعم: ${SUPPORT_USERNAME}`,
  ].join("\n");
}

function sellMenuText(user) {
  const levelInfo = syncUserLevel(user);
  return [
    "⭐ بيع نجومك",
    `مستواك: ${user.level}`, `ميزتك: $${fmtUsdt(user.balanceUsdt)}`, `100 ⭐ = ${fmtUsdt(SELL_RATE_PER_100)} USDT (TON) (+${levelInfo.sellBonusPct}\% مكافأة)`, `أقل كمية للبيع: ${MIN_SELL_STARS} نجمة`,
  ].join("\n");
}

function buyMenuText(user) {
  const levelInfo = syncUserLevel(user);
  return [
    "⭐ شراء النجوم",
    `مستواك: ${user.level}`, `ميزتك: $${fmtUsdt(user.balanceUsdt)}`,
    `100 ⭐ = ${fmtUsdt(BUY_RATE_PER_100)} USDT (TON) (-${levelInfo.buyDiscountPct}% خصم)`,
    "1 نجمة = 0.015$",
  ].join("\n");
}

async function sendStarsSellInvoice(ctx, stars, payout, wallet) {
  const payload = JSON.stringify({
    type: "sell_stars",
    userId: ctx.from.id,
    stars,
    payout,
    wallet,
    ts: Date.now(),
  });

  await ctx.replyWithInvoice({
    title: `بيع ${stars} نجمة في StarBridge`, description: `تحويل ${stars} نجمة مقابل ${payout} USDT (TON) إلى المحفظة: ${wallet}`,
    payload,
    provider_token: "",
    currency: "XTR",
    prices: [{ label: `بيع ${stars} نجمة`, amount: stars }], }); }  const bot = new Telegraf(BOT_TOKEN);  bot.catch((err) => { console.error("Bot error:", err); });  async function startSellFlow(ctx, stars) { if (!Number.isInteger(stars) \vert{}\vert{} stars < MIN_SELL_STARS) { await ctx.reply("❌ أقل كمية للبيع هي 50 نجمة، اكتب 50 أو أكثر"); return; }  const userId = ctx.from.id; const user = getUser(userId); const levelInfo = syncUserLevel(user); const session = getSession(userId); const payout = fmtUsdt(calcSellUsdtForUser(stars, user));  session.data = { sellStars: stars, sellUsdt: payout };  if (user.wallet && isValidTonAddress(user.wallet)) { session.step = "waiting_saved_wallet_choice"; await ctx.reply( [ `بيع ${stars} نجمة`,
        `تاخذ ${payout} USDT (TON)`, `مستواك: ${levelInfo.name} (+${levelInfo.sellBonusPct}\% مكافأة بيع)`, "", "عنوان محفظتك المحفوظ USDT (TON):", `\`${user.wallet}\``, ].join("\n"), { parse_mode: "Markdown", ...savedWalletKeyboard(stars) } ); return; }  session.step = "waiting_sell_wallet"; await ctx.reply( [ `بيع ${stars} نجمة`,
      `تاخذ ${payout} USDT (TON)`, "", "أرسل الآن عنوان محفظتك USDT (TON) — يجب أن يبدأ بـ UQ أو EQ أو 0Q:", ].join("\n") ); }  async function startBuyFlow(ctx, stars) { if (!Number.isInteger(stars) \vert{}\vert{} stars <= 0) { await ctx.reply("❌ اكتب عدداً صحيحاً أكبر من 0."); return; }  const userId = ctx.from.id; const user = getUser(userId); syncUserLevel(user); const session = getSession(userId); const cost = fmtUsdt(calcBuyUsdtForUser(stars, user));  session.step = "waiting_buy_confirm"; session.data = { buyStars: stars, buyUsdt: cost };  await ctx.reply( [ `شراء ${stars} نجمة / المبلغ: ${cost} USDT (TON)`, "", "حوّل المبلغ إلى محفظة البوت الرسمية على شبكة TON:", `\`${BOT_TON_WALLET}\``, "", "ثم اضغط على زر التأكيد:", ].join("\n"), { parse_mode: "Markdown", ...buyConfirmKeyboard(stars, cost), } ); }  bot.start(async (ctx) => { clearSession(ctx.from.id); const user = getUser(ctx.from.id); await ctx.reply(startText(user), mainReplyKeyboard()); });  bot.hears("بيع النجوم 💰", async (ctx) => { clearSession(ctx.from.id); const user = getUser(ctx.from.id); await ctx.reply(sellMenuText(user), buildGridKeyboard("sell", user)); });  bot.hears("شراء النجوم ⭐", async (ctx) => { clearSession(ctx.from.id); const user = getUser(ctx.from.id); await ctx.reply(buyMenuText(user), buildGridKeyboard("buy", user)); });  bot.hears("رصيدي 💳", async (ctx) => { clearSession(ctx.from.id); const user = getUser(ctx.from.id); syncUserLevel(user); const walletDisplay = user.wallet \vert{}\vert{} "غير مسجلة"; const recent = user.history.slice(-5); const historyText = recent.length ? recent.map((x) => `• ${x}`).join("\n") : "لا توجد عمليات بعد.";

  await ctx.reply(
    [
      "💳 رصيدك وحسابك",
      `مستواك: ${user.level}`, `ميزتك: $${fmtUsdt(user.balanceUsdt)} USDT`,
      `محفظة TON: \`${walletDisplay}\``,
      `نجوم مباعة: ${user.starsSold} \vert{} نجوم مشتراة: ${user.starsBought}`,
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
    return `${mark}${lvl.name}: من ${lvl.minStars} ⭐ \vert{} مكافأة بيع +${lvl.sell
