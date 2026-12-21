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
    Markup.button.callback("كمية أخرى ✏️", `${prefix}_custom`),
    Markup.button.callback("القائمة الرئيسية", "main_menu"),
  ]);

  return Markup.inlineKeyboard(rows);
}

function savedWalletKeyboard(stars) {
  return Markup.inlineKeyboard([
    [Markup.button.callback("✅ استخدام العنوان المحفوظ", `use_saved_wallet:${stars}`)],
    [
      Markup.button.callback("تغيير المحفظة ✏️", "sell_change_wallet"),
      Markup.button.callback("القائمة الرئيسية", "main_menu"),
    ],
  ]);
}

function sellConfirmKeyboard(stars, payout) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        `💳 ادفع ${stars} ⭐ وخوذ ${payout} USDT (TON)`,
        `sell_sent:${stars}`
      ),
    ],
    [
      Markup.button.callback("تغيير المحفظة", "sell_change_wallet"),
      Markup.button.callback("الق