import http from 'http';
import crypto from 'crypto';
import { Address, beginCell, internal, SendMode, toNano } from '@ton/core';
http.createServer((req, res) => {
  res.writeHead(200);
  res.end('StarBridge Bot is running 24/24');
}).listen(process.env.PORT || 10000);
// Standalone Tunisian Darija Telegram Stars P2P Bot (XTR Stars Invoice + Direct TON Wallet Payout)
// Install deps once: npm install @ton/ton @ton/core @ton/crypto
// Run:
//   TELEGRAM_BOT_TOKEN="..." \
//   PAYOUT_TON_MNEMONIC="word1 word2 ... (12 or 24 words)" \
//   node telegram-stars-bot.mjs
import { deriveEd25519Path, keyPairFromSeed, mnemonicToPrivateKey, mnemonicValidate } from '@ton/crypto';
import { JettonMaster, TonClient, WalletContractV5R1 } from '@ton/ton';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error('Missing TELEGRAM_BOT_TOKEN');
  process.exit(1);
}

const PAYOUT_TON_MNEMONIC = process.env.PAYOUT_TON_MNEMONIC || '';
const TON_USDT_MASTER = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';

const PACKAGES = [
  {
    "id": "pkg-50",
    "stars": 50,
    "buyFromSellerUsdt": 0.63,
    "sellToBuyerUsdt": 0.9
  },
  {
    "id": "pkg-100",
    "stars": 100,
    "buyFromSellerUsdt": 1.26,
    "sellToBuyerUsdt": 1.8
  },
  {
    "id": "pkg-200",
    "stars": 200,
    "buyFromSellerUsdt": 2.52,
    "sellToBuyerUsdt": 3.6
  },
  {
    "id": "pkg-500",
    "stars": 500,
    "buyFromSellerUsdt": 6.3,
    "sellToBuyerUsdt": 9
  }
];
const WALLETS = {
  "TON": "YOUR_TON_USDT_ADDRESS",
  "TRC20": "YOUR_TRC20_USDT_ADDRESS",
  "BEP20": "YOUR_BEP20_USDT_ADDRESS"
};
const SUPPORT_HANDLE = "@borhen2027";
const ADMIN_CHAT_ID = process.env.TELEGRAM_ADMIN_CHAT_ID || "";
const REVIEW_CHANNEL_INVITE_LINK = "https://t.me/StarsBridge_PROOFS";
let reviewChannelChatId = process.env.REVIEW_CHANNEL_CHAT_ID || "@StarsBridge_PROOFS";
const COMMUNITY_GROUP_URL = 'https://t.me/StarsBridge_community';
const COMMUNITY_GROUP_CHAT = '@StarsBridge_community';
const PROOFS_CHANNEL_URL = 'https://t.me/StarsBridge_PROOFS';
const PROOFS_CHANNEL_CHAT = '@StarsBridge_PROOFS';

const sessions = new Map();
const verifiedUsers = new Set();
const pendingSellOrders = new Map();
const pendingReviews = new Map();
const pendingReviewForwards = [];
const userSoldStars = new Map();
let orderSeq = 1000;
let offset = 0;

const BASE_SELL_RATE_PER_100 = 1.26;
const HERO_TIERS = [
  { minStars: 500, name: 'سايبورغ', emoji: '🤖', ratePer100: 1.31 },
  { minStars: 1000, name: 'أكوامان', emoji: '🌊👑', ratePer100: 1.36 },
  { minStars: 1500, name: 'وندر وومان', emoji: '👸', ratePer100: 1.41 },
  { minStars: 2000, name: 'باتمان', emoji: '🦇', ratePer100: 1.60 },
  { minStars: 3000, name: 'سوبرمان', emoji: '🦸‍♂️', ratePer100: 1.99 },
];

function getSellLevel(chatId) {
  const total = userSoldStars.get(String(chatId)) || 0;
  const defeated = HERO_TIERS.filter((h) => total >= h.minStars);
  const currentHero = defeated.length ? defeated[defeated.length - 1] : null;
  const nextHero = HERO_TIERS.find((h) => total < h.minStars) || null;
  const ratePer100 = currentHero ? currentHero.ratePer100 : BASE_SELL_RATE_PER_100;
  return {
    total,
    currentHero,
    nextHero,
    ratePer100,
    remaining: nextHero ? Math.max(0, nextHero.minStars - total) : 0,
  };
}

function calcSellUsdt(stars, ratePer100) {
  return Number(((stars / 100) * ratePer100).toFixed(4));
}

function formatUsdt(amount) {
  return amount.toFixed(4).replace(/(\.\d{2}\d*?)0+$/, '$1');
}

const START_BTN_TEXT = '🏠 START - الرجوع للرئيسية 🦇';

function withMiddleStart(rows = []) {
  const cleaned = rows
    .map((r) => r.filter((b) => b.callback_data !== 'home'))
    .filter((r) => r.length > 0);
  const startRow = [{ text: START_BTN_TEXT, callback_data: 'home' }];
  if (cleaned.length === 0) return [startRow];
  if (cleaned.length === 1) {
    const isBack = cleaned[0].every((b) => String(b.callback_data || '').startsWith('flow:'));
    return isBack ? [startRow, cleaned[0]] : [cleaned[0], startRow];
  }
  const mid = Math.floor(cleaned.length / 2);
  return [...cleaned.slice(0, mid), startRow, ...cleaned.slice(mid)];
}

async function tg(method, body) {
  const payload = { ...body };
  const skipMiddleStart = Boolean(payload.skipMiddleStart);
  delete payload.skipMiddleStart;
  if (method === 'sendMessage' && payload && payload.reply_markup !== false && !skipMiddleStart) {
    const rows = payload.reply_markup?.inline_keyboard || [];
    payload.reply_markup = { inline_keyboard: withMiddleStart(rows) };
  }
  if (payload.reply_markup === false) {
    delete payload.reply_markup;
  }
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

function buildReviewPromptPayload(chatId, reviewOrder, editMessageId) {
  const score = reviewOrder.score;
  const wealth = reviewOrder.wealthStatus;
  const isRich = wealth === 'غني' || wealth === 'ثري';
  const row1 = [1, 2, 3, 4, 5].map((n) => ({
    text: score === n ? `${n} ✅` : String(n),
    callback_data: `revrate:${reviewOrder.id}:${n}`,
  }));
  const row2 = [6, 7, 8, 9, 10].map((n) => ({
    text: score === n ? `${n} ✅` : String(n),
    callback_data: `revrate:${reviewOrder.id}:${n}`,
  }));
  const row3 = [
    { text: wealth === 'فقير' ? '🥲 فقير ✅' : '🥲 فقير', callback_data: `revwealth:${reviewOrder.id}:poor` },
    { text: isRich ? '💰 غني ✅' : '💰 غني', callback_data: `revwealth:${reviewOrder.id}:rich` },
  ];
  const selectedLines = [];
  if (score) selectedLines.push(`⭐ تقييم باتمان: <b>${score}/10</b>`);
  if (wealth) selectedLines.push(`🦇 رأيك: <b>باتمان ${isRich ? 'غني' : 'فقير'}</b>`);
  const hint =
    score && !wealth
      ? '\n\n👇 باقي تختار: <b>هل أنا فقير أم غني؟</b>'
      : !score && wealth
        ? '\n\n👇 باقي تختار <b>تقييمك من 1 إلى 10 يا بطل</b>'
        : '';
  const payload = {
    chat_id: chatId,
    parse_mode: 'HTML',
    skipMiddleStart: true,
    text:
      '🦇 <b>أنا باتمان، شكرا على ثقتك فيا!</b>\n' +
      'قيّمني من 10 يا بطل\n\n' +
      '🦇 و أنا باتمان نسأل فيكم...\n' +
      '<b>هل أنا فقير أم غني؟</b>' +
      (selectedLines.length ? `\n\n${selectedLines.join('\n')}` : '') +
      hint,
    reply_markup: { inline_keyboard: [row1, row2, row3] },
  };
  if (editMessageId) payload.message_id = editMessageId;
  return payload;
}

function maskReviewUsername(rawHandle) {
  const clean = String(rawHandle || '').trim().replace(/^@+/, '');
  if (!clean) return '@****';
  if (clean.length <= 2) return `@${clean[0] || '*'}*`;
  if (clean.length <= 4) return `@${clean.slice(0, 2)}${'*'.repeat(Math.max(1, clean.length - 2))}`;
  return `@${clean.slice(0, 2)}${'*'.repeat(clean.length - 4)}${clean.slice(-2)}`;
}

function formatChannelReviewText(reviewOrder) {
  const raw = (reviewOrder.username || `user_${reviewOrder.chatId}`).trim();
  const maskedHandle = maskReviewUsername(raw);
  const tradeAction = reviewOrder.tradeType === 'sell_stars' ? 'بيع' : 'شراء';
  const batmanWealthLabel = reviewOrder.wealthStatus === 'فقير' ? 'باتمان فقير' : 'باتمان غني';
  return (
    `🦇 باتمان سأل و الزبون جاوب!\n` +
    `👤 الزبون: ${maskedHandle}\n` +
    `⭐ تقييم باتمان: ${reviewOrder.score}/10\n` +
    `🦇 الزبون قال على باتمان: ${batmanWealthLabel}\n` +
    `📦 العملية: #${reviewOrder.orderNumber} - ${tradeAction} ${reviewOrder.stars} نجوم`
  );
}

async function checkTelegramJoinStatus(userId) {
  if (!userId) return { missingTargets: [], allExplicitlyJoined: false };
  const targets = [
    { chatId: COMMUNITY_GROUP_CHAT, label: 'مجموعة المجتمع (@StarsBridge_community)' },
    { chatId: PROOFS_CHANNEL_CHAT, label: 'قناة الإثباتات (@StarsBridge_PROOFS)' },
  ];
  const missingTargets = [];
  let joinedCount = 0;
  for (const t of targets) {
    const res = await tg('getChatMember', { chat_id: t.chatId, user_id: userId });
    if (res.ok && res.result?.status) {
      const st = res.result.status;
      if (st === 'left' || st === 'kicked') missingTargets.push(t.label);
      else joinedCount += 1;
    }
  }
  return { missingTargets, allExplicitlyJoined: joinedCount === targets.length };
}

function buildCommunityJoinPromptPayload(chatId, buyerName, missingTargets, editMsgId) {
  const missingNote =
    missingTargets && missingTargets.length
      ? `\n\n⚠️ <b>مازلت ما انضمّيتش إلى:</b> ${missingTargets.join(' و ')}\nانضمّ الأول ثم اضغط <b>✅ تحقّق وتم الانضمام 🦇</b>.`
      : '';
  const payload = {
    chat_id: chatId,
    parse_mode: 'HTML',
    skipMiddleStart: true,
    text:
      `🦇 أهلاً بيك يا <b>${buyerName || 'صاحبي'}</b> في <b>StarBridge · Batman</b> 🌃⭐\n\n` +
      'قبل ما تبدأ استعمال البوت، انضمّ للمجموعة والقناة الرسمية متاعنا على تلغرام:\n' +
      '1️⃣ مجموعة المجتمع: <code>@StarsBridge_community</code>\n' +
      '2️⃣ قناة الإثباتات والتقييمات: <code>@StarsBridge_PROOFS</code>\n\n' +
      '👇 اضغط على الروابط للانضمام وبعدين اضغط <b>✅ تحقّق وتم الانضمام</b>:' +
      missingNote,
    reply_markup: {
      inline_keyboard: [
        [{ text: '💬 مجموعة المجتمع · StarsBridge Community', url: COMMUNITY_GROUP_URL }],
        [{ text: '📢 قناة الإثباتات · StarsBridge PROOFS', url: PROOFS_CHANNEL_URL }],
        [{ text: '✅ تحقّق وتم الانضمام 🦇', callback_data: 'verify:join' }],
      ],
    },
  };
  if (editMsgId) payload.message_id = editMsgId;
  return payload;
}

async function flushPendingReviewForwards() {
  if (!reviewChannelChatId || pendingReviewForwards.length === 0) return;
  const remaining = [];
  for (const item of pendingReviewForwards) {
    const res = await tg('sendMessage', { chat_id: reviewChannelChatId, text: item, reply_markup: false });
    if (!res.ok) remaining.push(item);
  }
  pendingReviewForwards.length = 0;
  pendingReviewForwards.push(...remaining);
}

async function postReviewToChannel(reviewOrder) {
  const reviewText = formatChannelReviewText(reviewOrder);
  if (!reviewChannelChatId) {
    pendingReviewForwards.push(reviewText);
    if (ADMIN_CHAT_ID) {
      await tg('sendMessage', {
        chat_id: ADMIN_CHAT_ID,
        text: `${reviewText}\n\n⚠️ لإرسال التقييمات تلقائياً إلى القناة (${REVIEW_CHANNEL_INVITE_LINK}): أضف البوت كأدمن في القناة وانشر أي رسالة فيها أو أعد توجيه رسالة منها هنا للبوت.`,
        reply_markup: false,
      });
    }
    return false;
  }
  const res = await tg('sendMessage', { chat_id: reviewChannelChatId, text: reviewText, reply_markup: false });
  return Boolean(res.ok);
}

async function sendReviewPrompt(chatId, reviewOrder) {
  if (!reviewOrder || reviewOrder.promptSent) return;
  reviewOrder.promptSent = true;
  pendingReviews.set(reviewOrder.id, reviewOrder);
  await tg('sendMessage', buildReviewPromptPayload(chatId, reviewOrder));
}

function detectSellAddress(raw) {
  const tokens = raw.trim().split(/[\s,;:]+/).filter(Boolean);
  for (const token of tokens) {
    if (/^(UQ|EQ|kQ|0Q)[A-Za-z0-9_-]{44,48}$/.test(token) || /^(0|-1):[a-fA-F0-9]{64}$/.test(token)) {
      try {
        Address.parse(token);
        return { status: 'ok', network: 'TON', address: token };
      } catch {}
    }
    if (/^0x[a-fA-F0-9]{40}$/.test(token)) {
      return { status: 'unsupported_network', network: 'BEP20' };
    }
    if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(token)) {
      return { status: 'unsupported_network', network: 'TRC20' };
    }
  }
  return { status: 'invalid' };
}

const TONCENTER_MIN_DELAY_MS = 1500;
const TONCENTER_MAX_RETRIES = 3;
const TONCENTER_RETRY_DELAY_MS = 5000;
const TONCENTER_TIMEOUT_MS = 15000;
const TONCENTER_API_KEY = process.env.TONCENTER_API_KEY || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tonCenterQueue = Promise.resolve();
let lastTonCenterCallAt = 0;

function scheduleTonCenterTask(task) {
  const run = tonCenterQueue.then(async () => {
    const elapsed = Date.now() - lastTonCenterCallAt;
    if (lastTonCenterCallAt > 0 && elapsed < TONCENTER_MIN_DELAY_MS) {
      await sleep(TONCENTER_MIN_DELAY_MS - elapsed);
    }
    try {
      return await task();
    } finally {
      lastTonCenterCallAt = Date.now();
    }
  });
  tonCenterQueue = run.catch(() => undefined);
  return run;
}

function isTonCenterRetryable(status, bodyText) {
  return status === 429 || status === 502 || status === 503 || status === 504 || /429|too many requests|rate.?limit/i.test(bodyText);
}

async function tonCenterFetchWithRetry(url, init = {}, timeoutMs = TONCENTER_TIMEOUT_MS) {
  return scheduleTonCenterTask(async () => {
    const headers = { ...(init.headers || {}) };
    if (TONCENTER_API_KEY && !headers['X-API-Key'] && !headers['x-api-key']) {
      headers['X-API-Key'] = TONCENTER_API_KEY;
    }
    let lastError = null;
    for (let attempt = 0; attempt <= TONCENTER_MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, { ...init, headers, signal: controller.signal });
        const bodyText = await res.text();
        lastTonCenterCallAt = Date.now();
        if (isTonCenterRetryable(res.status, bodyText) && attempt < TONCENTER_MAX_RETRIES) {
          console.warn(`[TonCenter] HTTP ${res.status} / 429 — retrying (${attempt + 1}/${TONCENTER_MAX_RETRIES}) in 5s...`);
          await sleep(TONCENTER_RETRY_DELAY_MS);
          continue;
        }
        return {
          status: res.status,
          statusText: res.statusText,
          headers: Object.fromEntries(res.headers.entries()),
          bodyText,
        };
      } catch (err) {
        lastError = err;
        lastTonCenterCallAt = Date.now();
        if (attempt < TONCENTER_MAX_RETRIES) {
          console.warn(`[TonCenter] Error — retrying (${attempt + 1}/${TONCENTER_MAX_RETRIES}) in 5s:`, err.message || err);
          await sleep(TONCENTER_RETRY_DELAY_MS);
          continue;
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError || new Error('TonCenter request failed after 3 retries');
  });
}

const tonCenterHttpAdapter = async (config) => {
  const url = config.url || 'https://toncenter.com/api/v2/jsonRPC';
  const rawHeaders = config.headers;
  const plainHeaders = {};
  const src = rawHeaders && typeof rawHeaders.toJSON === 'function' ? rawHeaders.toJSON() : rawHeaders || {};
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'string' && v.trim()) plainHeaders[k] = v;
  }
  const body =
    typeof config.data === 'string'
      ? config.data
      : config.data !== undefined && config.data !== null
        ? JSON.stringify(config.data)
        : undefined;
  const result = await tonCenterFetchWithRetry(
    url,
    { method: (config.method || 'POST').toUpperCase(), headers: plainHeaders, body },
    typeof config.timeout === 'number' && config.timeout > 0 ? config.timeout : TONCENTER_TIMEOUT_MS
  );
  let parsed = result.bodyText;
  try {
    parsed = JSON.parse(result.bodyText);
  } catch {}
  return {
    data: parsed,
    status: result.status,
    statusText: result.statusText,
    headers: result.headers,
    config,
  };
};

async function sendDirectWalletPayout(_network, toAddress, amountUsdt, orderTag) {
  // TON Jetton USDT only (supports 12 or 24 word TON-native & BIP-39 mnemonics, W5 + TonCenter paced retry)
  if (!PAYOUT_TON_MNEMONIC) throw new Error('PAYOUT_TON_MNEMONIC missing');
  const words = PAYOUT_TON_MNEMONIC.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length !== 12 && words.length !== 24) throw new Error('Mnemonic must be 12 or 24 words');
  let keyPair;
  if (await mnemonicValidate(words).catch(() => false)) {
    keyPair = await mnemonicToPrivateKey(words);
  } else {
    const seed = crypto.pbkdf2Sync(words.join(' ').normalize('NFKD'), 'mnemonic', 2048, 64, 'sha512');
    const derived = await deriveEd25519Path(seed, [44, 607, 0]);
    keyPair = keyPairFromSeed(derived);
  }
  const wallet = WalletContractV5R1.create({ workchain: 0, publicKey: keyPair.publicKey });
  const client = new TonClient({
    endpoint: 'https://toncenter.com/api/v2/jsonRPC',
    apiKey: TONCENTER_API_KEY || undefined,
    timeout: TONCENTER_TIMEOUT_MS,
    httpAdapter: tonCenterHttpAdapter,
  });
  const opened = client.open(wallet);
  const master = client.open(JettonMaster.create(Address.parse(TON_USDT_MASTER)));
  const jettonWallet = await master.getWalletAddress(wallet.address);
  const seqno = await opened.getSeqno();
  const body = beginCell()
    .storeUint(0xf8a7ea5, 32)
    .storeUint(0n, 64)
    .storeCoins(BigInt(Math.round(amountUsdt * 1e6)))
    .storeAddress(Address.parse(toAddress))
    .storeAddress(wallet.address)
    .storeBit(false)
    .storeCoins(toNano('0.000000001'))
    .storeBit(true)
    .storeRef(beginCell().storeUint(0, 32).storeStringTail(`StarBridge ${orderTag}`).endCell())
    .endCell();
  await opened.sendTransfer({
    seqno,
    secretKey: keyPair.secretKey,
    sendMode: SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS,
    messages: [internal({ to: jettonWallet, value: toNano('0.05'), bounce: true, body })],
  });
  return { txHash: '', explorerUrl: `https://tonviewer.com/${wallet.address.toString({ bounceable: false })}` };
}

async function handleUpdate(update) {
  const discoveredChannelChat =
    (update.my_chat_member?.chat?.type === 'channel' && update.my_chat_member.chat) ||
    (update.channel_post?.chat?.type === 'channel' && update.channel_post.chat) ||
    (update.message?.forward_from_chat?.type === 'channel' && update.message.forward_from_chat) ||
    (update.message?.forward_origin?.chat?.type === 'channel' && update.message.forward_origin.chat) ||
    null;

  if (discoveredChannelChat?.id) {
    const capturedId = String(discoveredChannelChat.id);
    if (reviewChannelChatId !== capturedId) {
      reviewChannelChatId = capturedId;
      console.log('Captured review channel chat ID:', capturedId, discoveredChannelChat.title || '');
    }
    await flushPendingReviewForwards();
    if (update.message?.chat?.id) {
      await tg('sendMessage', {
        chat_id: update.message.chat.id,
        text: `✅ تم ربط قناة التقييمات بنجاح: ${capturedId}\nسيتم إرسال كل تقييمات الزبائن تلقائياً من الآن فصاعداً.`,
        reply_markup: false,
      });
      return;
    }
  }

  if (update.channel_post) return;

  if (update.pre_checkout_query) {
    const pq = update.pre_checkout_query;
    const order = pendingSellOrders.get(pq.invoice_payload);
    const ok = Boolean(order && pq.currency === 'XTR' && pq.total_amount === order.stars);
    return tg('answerPreCheckoutQuery', { pre_checkout_query_id: pq.id, ok });
  }

  if (update.message?.successful_payment) {
    const sp = update.message.successful_payment;
    const chatId = update.message.chat.id;
    const order = pendingSellOrders.get(sp.invoice_payload);
    if (!order) return;
    pendingSellOrders.delete(sp.invoice_payload);

    let payoutRes = null;
    try {
      payoutRes = await sendDirectWalletPayout(order.network, order.address, order.usdt, sp.telegram_payment_charge_id);
    } catch (err) {
      console.error('Wallet payout failed:', err);
      if (ADMIN_CHAT_ID) {
        await tg('sendMessage', {
          chat_id: ADMIN_CHAT_ID,
          text: `⚠️ تعذر الدفع التلقائي من المحفظة (${order.network})\nالمبلغ: ${formatUsdt(order.usdt)} USDT\nالعنوان: ${order.address}\nالخطأ: ${err.message}`,
          reply_markup: false,
        });
      }
      await tg('sendMessage', {
        chat_id: chatId,
        text: `🦇 استلمنا ⭐ ${order.stars} نجمة — جاري تجهيز تحويل ${formatUsdt(order.usdt)} USDT على ${order.network} لعنوانك.`,
      });
      return;
    }

    const beforeTotal = userSoldStars.get(String(chatId)) || 0;
    const afterTotal = beforeTotal + order.stars;
    userSoldStars.set(String(chatId), afterTotal);
    const defeatedNow = HERO_TIERS.filter((h) => h.minStars > beforeTotal && h.minStars <= afterTotal);
    const newLevel = getSellLevel(chatId);

    const txLine = payoutRes.txHash ? `\n• TxID: ${payoutRes.txHash}` : '';
    await tg('sendMessage', {
      chat_id: chatId,
      text:
        `💚 تم الدفع بنجاح على ${order.network} 🦇\n\n` +
        `[██████████] 100% ⭐\n` +
        `وصلك ${formatUsdt(order.usdt)} USDT من محفظتنا إلى ${order.address}${txLine}\n🔍 ${payoutRes.explorerUrl}`,
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🦇 بيع نجوم', callback_data: 'flow:sell' },
            { text: '🏆 مستوايا ⭐', callback_data: 'menu:level' },
          ],
        ],
      },
    });

    if (defeatedNow.length > 0) {
      const topHero = defeatedNow[defeatedNow.length - 1];
      await tg('sendMessage', { chat_id: chatId, text: topHero.emoji, reply_markup: false });
      await tg('sendMessage', {
        chat_id: chatId,
        text:
          `${topHero.emoji} 🎉🎊 مبروك! غلبت ${defeatedNow.map((h) => `${h.name} ${h.emoji}`).join(' و ')}!\n\n` +
          `💰 سومك الجديد في بيع النجوم: كل 100 نجمة = ${newLevel.ratePer100.toFixed(2)} USDT 🦇⭐\n` +
          (newLevel.nextHero
            ? `⚔️ البطل الجاي: ${newLevel.nextHero.name} ${newLevel.nextHero.emoji} (باقيلك ${newLevel.remaining} ⭐)`
            : '👑 وصلت لأقوى سوم — غلبت سوبرمان 🦸‍♂️!'),
        reply_markup: {
          inline_keyboard: [[{ text: '🏆 مستوايا ⭐', callback_data: 'menu:level' }]],
        },
      });
    }

    const from = update.message.from || {};
    const username = from.username ? `@${from.username}` : (order.username || from.first_name || `user_${chatId}`);
    await sendReviewPrompt(chatId, {
      id: `ord_${order.orderNumber}`,
      orderNumber: order.orderNumber,
      tradeType: 'sell_stars',
      stars: order.stars,
      chatId,
      username,
    });
    return;
  }

  const cb = update.callback_query;
  const msg = update.message;
  const chatId = cb ? cb.message.chat.id : msg?.chat?.id;
  if (!chatId) return;
  if (cb) await tg('answerCallbackQuery', { callback_query_id: cb.id });

  const text = msg?.text?.trim() || '';
  const data = cb?.data || '';
  const session = sessions.get(chatId) || { step: 'idle' };

  if (data.startsWith('revrate:') || data.startsWith('revwealth:')) {
    const isRate = data.startsWith('revrate:');
    const parts = data.split(':');
    const revId = parts[1] || '';
    const val = parts[2] || '';
    const reviewOrder = pendingReviews.get(revId);
    const editMsgId = cb?.message?.message_id;
    if (!reviewOrder) {
      return tg('sendMessage', { chat_id: chatId, text: '🦇 انتهت صلاحية رسالة التقييم. يعطيك الصحة ⭐' });
    }
    if (reviewOrder.sentToChannel) {
      const doneWealthLabel = reviewOrder.wealthStatus === 'فقير' ? 'باتمان فقير' : 'باتمان غني';
      const donePayload = {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: `🦇 <b>شكراً على تقييمك يا بطل!</b> ⭐\n⭐ تقييم باتمان: <b>${reviewOrder.score}/10</b>\n🦇 رأيك: <b>${doneWealthLabel}</b>\n✅ تم إرسال تقييمك إلى القناة بنجاح!`,
        reply_markup: { inline_keyboard: [] },
      };
      if (editMsgId) return tg('editMessageText', { ...donePayload, message_id: editMsgId });
      return tg('sendMessage', { ...donePayload, skipMiddleStart: true });
    }
    if (isRate) {
      const score = Number.parseInt(val, 10);
      if (Number.isFinite(score) && score >= 1 && score <= 10) reviewOrder.score = score;
    } else {
      reviewOrder.wealthStatus = val === 'rich' ? 'غني' : 'فقير';
    }
    if (reviewOrder.score && reviewOrder.wealthStatus) {
      reviewOrder.sentToChannel = true;
      await postReviewToChannel(reviewOrder);
      const wealthLabel = reviewOrder.wealthStatus === 'فقير' ? 'باتمان فقير' : 'باتمان غني';
      const donePayload = {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `🦇 <b>شكراً على تقييمك يا بطل!</b> ⭐\n\n` +
          `⭐ تقييم باتمان: <b>${reviewOrder.score}/10</b>\n` +
          `🦇 رأيك: <b>${wealthLabel}</b>\n` +
          `📦 العملية: <b>#${reviewOrder.orderNumber}</b>\n\n` +
          `✅ تم إرسال تقييمك إلى القناة بنجاح!`,
        reply_markup: { inline_keyboard: [] },
      };
      if (editMsgId) return tg('editMessageText', { ...donePayload, message_id: editMsgId });
      return tg('sendMessage', { ...donePayload, skipMiddleStart: true });
    }
    const nextPayload = buildReviewPromptPayload(chatId, reviewOrder, editMsgId);
    delete nextPayload.skipMiddleStart;
    if (editMsgId) return tg('editMessageText', nextPayload);
    return tg('sendMessage', { ...nextPayload, skipMiddleStart: true });
  }

  const userId = cb?.from?.id || msg?.from?.id;
  const buyerName = cb?.from?.first_name || msg?.from?.first_name || cb?.from?.username || msg?.from?.username || 'صاحبي';

  if (data === 'verify:join') {
    const editMsgId = cb?.message?.message_id;
    const check = await checkTelegramJoinStatus(userId);
    if (check.missingTargets.length > 0) {
      const promptPayload = buildCommunityJoinPromptPayload(chatId, buyerName, check.missingTargets, editMsgId);
      delete promptPayload.skipMiddleStart;
      if (editMsgId) return tg('editMessageText', promptPayload);
      return tg('sendMessage', { ...promptPayload, skipMiddleStart: true });
    }
    verifiedUsers.add(String(chatId));
    sessions.set(chatId, { step: 'idle' });
    return tg('sendMessage', {
      chat_id: chatId,
      text: '🌃 Gotham تنادي، و StarBridge حاضر ⭐\n🦇 أنا Batman — سرعة، هيبة، و USDT يوصلك طول.\n⚡ بيع النجوم: الدفع تلقائي على شبكة USDT (TON) فقط من محفظتنا\nتحب تبيع ولا تشري نجوم؟ 🦇🌃⭐',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🦇 بيع نجوم', callback_data: 'flow:sell' },
            { text: '🦇 شراء نجوم', callback_data: 'flow:buy' },
          ],
          [
            { text: '🏆 مستوايا ⭐', callback_data: 'menu:level' },
            { text: '🌃 الدعم 🦇', callback_data: 'support' },
          ],
        ],
      },
    });
  }

  if (!verifiedUsers.has(String(chatId)) && !data.startsWith('revrate:') && !data.startsWith('revwealth:')) {
    const check = await checkTelegramJoinStatus(userId);
    if (check.allExplicitlyJoined) {
      verifiedUsers.add(String(chatId));
    } else {
      sessions.set(chatId, { step: 'idle' });
      return tg('sendMessage', buildCommunityJoinPromptPayload(chatId, buyerName, check.missingTargets));
    }
  }

  if (text === '/start' || text.toUpperCase() === 'START' || text === START_BTN_TEXT || data === 'home') {
    sessions.set(chatId, { step: 'idle' });
    return tg('sendMessage', {
      chat_id: chatId,
      text: '🌃 Gotham تنادي، و StarBridge حاضر ⭐\n🦇 أنا Batman — سرعة، هيبة، و USDT يوصلك طول.\n⚡ بيع النجوم: الدفع تلقائي على شبكة USDT (TON) فقط من محفظتنا\nتحب تبيع ولا تشري نجوم؟ 🦇🌃⭐',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🦇 بيع نجوم', callback_data: 'flow:sell' },
            { text: '🦇 شراء نجوم', callback_data: 'flow:buy' },
          ],
          [
            { text: '🏆 مستوايا ⭐', callback_data: 'menu:level' },
            { text: '🌃 الدعم 🦇', callback_data: 'support' },
          ],
        ],
      },
    });
  }

  if (data === 'menu:level' || text === '/level' || text === 'مستوايا') {
    const lvl = getSellLevel(chatId);
    const defeatedStr = lvl.currentHero ? `${lvl.currentHero.name} ${lvl.currentHero.emoji}` : 'مازال ولا بطل';
    const nextStr = lvl.nextHero
      ? `${lvl.nextHero.name} ${lvl.nextHero.emoji} (عند ${lvl.nextHero.minStars} ⭐ · باقيلك ${lvl.remaining} ⭐)`
      : 'كملت كل الأبطال! غلبت سوبرمان 🦸‍♂️ 🏆';
    return tg('sendMessage', {
      chat_id: chatId,
      text:
        `🏆 مستوايا في بيع النجوم ⭐\n\n` +
        `⭐ مجموع نجومك المباعة: ${lvl.total} نجمة\n` +
        `💰 سومك الحالي: كل 100 نجمة = ${lvl.ratePer100.toFixed(2)} USDT\n` +
        `✅ البطل اللي غلبتو: ${defeatedStr}\n` +
        `⚔️ البطل الجاي: ${nextStr}`,
      reply_markup: {
        inline_keyboard: [[{ text: '🦇 بيع نجوم بالسوم متاعك ⭐', callback_data: 'flow:sell' }]],
      },
    });
  }

  if (data === 'support') {
    return tg('sendMessage', { chat_id: chatId, text: `🦇 إشارة الخفاش ديما شغالة: ${SUPPORT_HANDLE} 🌃⭐` });
  }

  if (data === 'flow:sell') {
    const lvl = getSellLevel(chatId);
    const rows = [
      [{ text: `⭐ 1 = ${formatUsdt(calcSellUsdt(1, lvl.ratePer100))} USDT 🦇`, callback_data: 'sell:one' }],
      ...PACKAGES.map((p) => [
        { text: `⭐ ${p.stars} = ${formatUsdt(calcSellUsdt(p.stars, lvl.ratePer100))} USDT 🦇`, callback_data: `sell:${p.id}` },
      ]),
      [
        { text: '⭐ كمية أخرى (من 1 نجمة) 🌃', callback_data: 'sell:custom' },
        { text: '🏆 مستوايا ⭐', callback_data: 'menu:level' },
      ],
    ];
    sessions.set(chatId, { step: 'sell_select' });
    return tg('sendMessage', {
      chat_id: chatId,
      text: `🦇 خزنة Batman مفتوحة — بيع نجومك ⭐\n✨ نقبل البيع ابتداءً من 1 نجمة!\n💰 سومك الحالي: كل 100 نجمة = ${lvl.ratePer100.toFixed(2)} USDT\n⚡ الدفع تلقائي على شبكة USDT (TON) فقط من محفظتنا\nقداش عندك نجوم؟ (اختار أو اكتب من 1 لـ 10000) 🌃\n[███░░░░░░░] 33%`,
      reply_markup: { inline_keyboard: rows },
    });
  }

  if (data === 'sell:custom') {
    const lvl = getSellLevel(chatId);
    sessions.set(chatId, { step: 'sell_custom' });
    return tg('sendMessage', {
      chat_id: chatId,
      text: `🦇 اكتب قداش عندك نجوم ⭐ (من 1 لـ 10000) 🌃\n💰 سومك الحالي: كل 100 نجمة = ${lvl.ratePer100.toFixed(2)} USDT`,
    });
  }

  if ((session.step === 'sell_custom' || (session.step === 'sell_select' && /^\d+$/.test(text))) && text) {
    const stars = Number.parseInt(text.replace(/,/g, ''), 10);
    if (!Number.isFinite(stars) || stars < 1 || stars > 10000) {
      return tg('sendMessage', { chat_id: chatId, text: '🦇 حط عدد صحيح بين 1 و 10000 ⭐' });
    }
    const lvl = getSellLevel(chatId);
    const usdt = calcSellUsdt(stars, lvl.ratePer100);
    sessions.set(chatId, { step: 'sell_wallet', pkg: { stars, buyFromSellerUsdt: usdt } });
    return tg('sendMessage', {
      chat_id: chatId,
      text: `🦇 مريقل! ⭐ ${stars} = ${formatUsdt(usdt)} USDT 🌃\n💰 سومك: 100⭐ = ${lvl.ratePer100.toFixed(2)} USDT\n[██████░░░░] 65%\n\nابعت عنوان محفظة USDT (TON) متاعك فقط (يبدأ بـ UQ أو EQ) 👇🦇`,
    });
  }

  if (data.startsWith('sell:')) {
    const id = data.slice(5);
    const stars = id === 'one' ? 1 : PACKAGES.find((p) => p.id === id)?.stars;
    if (!stars) return;
    const lvl = getSellLevel(chatId);
    const usdt = calcSellUsdt(stars, lvl.ratePer100);
    sessions.set(chatId, { step: 'sell_wallet', pkg: { stars, buyFromSellerUsdt: usdt } });
    return tg('sendMessage', {
      chat_id: chatId,
      text: `🦇 اختيار قوي! ⭐ ${stars} = ${formatUsdt(usdt)} USDT 🌃\n💰 سومك: 100⭐ = ${lvl.ratePer100.toFixed(2)} USDT\n[██████░░░░] 65%\n\nابعت عنوان محفظة USDT (TON) متاعك فقط (يبدأ بـ UQ أو EQ) 👇🦇`,
    });
  }

  if (session.step === 'sell_wallet' && text && session.pkg) {
    const parsed = detectSellAddress(text);
    if (parsed.status === 'unsupported_network') {
      return tg('sendMessage', {
        chat_id: chatId,
        text: `❌ في بيع النجوم، الدفع متاح على شبكة USDT (TON) فقط — ما نخلصوش على ${parsed.network}. ابعت عنوان TON يبدأ بـ UQ أو EQ 👇`,
      });
    }
    if (parsed.status !== 'ok') {
      return tg('sendMessage', {
        chat_id: chatId,
        text: '🦇 ابعت عنوان محفظة USDT (TON) صحيح يبدأ بـ UQ أو EQ 👇',
      });
    }
    const payload = `sell_${chatId}_${Date.now()}`;
    const from = msg?.from || {};
    pendingSellOrders.set(payload, {
      orderNumber: ++orderSeq,
      stars: session.pkg.stars,
      usdt: session.pkg.buyFromSellerUsdt,
      network: parsed.network,
      address: parsed.address,
      username: from.username ? `@${from.username}` : (from.first_name || `user_${chatId}`),
    });
    sessions.set(chatId, { step: 'idle' });
    return tg('sendInvoice', {
      chat_id: chatId,
      title: `🦇 بيع ${session.pkg.stars} نجمة ⭐`,
      description: `🌃 توصلك ${formatUsdt(session.pkg.buyFromSellerUsdt)} USDT (${parsed.network}) من محفظة StarBridge`,
      payload,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: `⭐ ${session.pkg.stars} نجمة`, amount: session.pkg.stars }],
      reply_markup: {
        inline_keyboard: [[{ text: `🦇 دفع ${session.pkg.stars} نجمة ⭐`, pay: true }]],
      },
    });
  }

  if (data === 'flow:buy') {
    sessions.set(chatId, { step: 'buy_method' });
    return tg('sendMessage', {
      chat_id: chatId,
      text: '🦇 قوّة StarBridge — شراء نجوم ⭐\n[██░░░░░░░░] 25% 🌃\n\nباش تخلص بشنوا؟ 👇⭐\n1. USDT TON ⚡\n2. USDT BEP20 🟡',
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'USDT TON', callback_data: 'buymethod:TON' },
            { text: 'USDT BEP20', callback_data: 'buymethod:BEP20' },
          ],
        ],
      },
    });
  }

  if (data.startsWith('buymethod:')) {
    const method = data.slice(10);
    if (method !== 'TON' && method !== 'BEP20') return;
    sessions.set(chatId, { step: 'buy_pkg', method });
    const rows = PACKAGES.map((p) => [
      { text: `⭐ ${p.stars} = ${p.sellToBuyerUsdt.toFixed(2)} USDT 🦇`, callback_data: `buy:${p.id}` },
    ]);
    return tg('sendMessage', {
      chat_id: chatId,
      text: '🦇 قوّة StarBridge — قداش تحب تشري نجوم ⭐؟ 🌃\n[███░░░░░░░] 40%',
      reply_markup: { inline_keyboard: rows },
    });
  }

  if (session.step === 'buy_method' && text) {
    return tg('sendMessage', {
      chat_id: chatId,
      text: '🦇 لا نقبل طريقة دفع أخرى! باش تخلص بشنوا؟ اختار من الأزرار 👇',
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'USDT TON', callback_data: 'buymethod:TON' },
            { text: 'USDT BEP20', callback_data: 'buymethod:BEP20' },
          ],
        ],
      },
    });
  }

  if (data.startsWith('buy:')) {
    const pkg = PACKAGES.find((p) => p.id === data.slice(4));
    if (!pkg || !session.method) return;
    sessions.set(chatId, { ...session, step: 'buy_recipient', pkg });
    return tg('sendMessage', {
      chat_id: chatId,
      text: `🦇 قوّة! ⭐ ${pkg.stars} بـ ${pkg.sellToBuyerUsdt.toFixed(2)} USDT 🌃\nلمين نبعثو الهدية؟ اعطيني @username 👇⭐`,
    });
  }

  if (session.step === 'buy_recipient' && text && session.pkg && session.method) {
    const recipient = text.startsWith('@') ? text : `@${text}`;
    const addr = WALLETS[session.method] || 'YOUR_WALLET_ADDRESS';
    sessions.set(chatId, { ...session, step: 'buy_proof', recipient });
    return tg('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text: `🌃 فاتورة Gotham (USDT ${session.method}) 🦇\nابعت <code>${session.pkg.sellToBuyerUsdt.toFixed(2)} USDT</code> لـ:\n<code>${addr}</code>\n\n📸 ابعت الفلوس وابعث <b>صورة الدفع</b> هنا ⭐`,
    });
  }

  if (session.step === 'buy_proof' && (msg?.photo || text) && session.pkg) {
    const buyPkg = session.pkg;
    const recipient = session.recipient;
    const from = msg?.from || {};
    const username = from.username ? `@${from.username}` : (from.first_name || `user_${chatId}`);
    const buyOrderNum = ++orderSeq;
    sessions.set(chatId, { step: 'idle' });
    await tg('sendMessage', {
      chat_id: chatId,
      text: `🦇 تم استلام إثبات الدفع بنجاح، Batman يجهزلك الهدية 🌃⭐\n[██████████] 100% ⭐\nجاري بعثان ⭐ ${buyPkg.stars} نجمة هدية لـ ${recipient} من Gotham 🦇`,
    });
    await sendReviewPrompt(chatId, {
      id: `ord_${buyOrderNum}`,
      orderNumber: buyOrderNum,
      tradeType: 'buy_stars',
      stars: buyPkg.stars,
      chatId,
      username,
    });
    return;
  }
}

async function poll() {
  try {
    const res = await tg('getUpdates', {
      offset,
      timeout: 25,
      allowed_updates: ['message', 'callback_query', 'pre_checkout_query', 'my_chat_member', 'channel_post'],
    });
    if (res.ok && Array.isArray(res.result)) {
      for (const upd of res.result) {
        offset = upd.update_id + 1;
        await handleUpdate(upd);
      }
    }
  } catch (err) {
    console.error('Polling error:', err);
  }
  setTimeout(poll, 1000);
}

console.log('Automated Telegram Stars (XTR) + Direct TON Wallet Bot running...');
// ===== 🦇 FIXED - باتمان + تقييم - نسخ و لصق برك =====
const _batmanMap2 = {};
const _oldFetch3 = fetch;
globalThis.fetch = async (...args) => {
  try {
    const url = String(args[0] || "");
    const opts = args[1] || {};
    // 1) كان البوت باش يبعث "قيمني"، نبدلوها بسؤال باتمان
    if (url.includes("sendMessage") && opts.body) {
      const body = JSON.parse(opts.body);
      if (typeof body.text === "string" && body.text.includes("قيمني")) {
        // يجي مع التقييم في نفس الرسالة
body.text = body.text + "\n\n🦇 و شكون أحسن باتمان في نظرك؟";
const oldKb = body.reply_markup?.inline_keyboard || [];
body.reply_markup = { inline_keyboard: [
  [{ text: "🦇 Christian Bale", callback_data: "batman_Bale" }],
  [{ text: "🦇 Robert Pattinson", callback_data: "batman_Pattinson" }],
  [{ text: "🦇 Ben Affleck", callback_data: "batman_Affleck" }],
  [{ text: "🦇 Michael Keaton", callback_data: "batman_Keaton" }],
  ...oldKb
]};
          [{ text: "🦇 Christian Bale", callback_data: "batman_Bale" }],
          [{ text: "🦇 Robert Pattinson", callback_data: "batman_Pattinson" }],
          [{ text: "🦇 Ben Affleck", callback_data: "batman_Affleck" }],
          [{ text: "🦇 Michael Keaton", callback_data: "batman_Keaton" }],
        ]};
        args[1] = { ...opts, body: JSON.stringify(body) };
      }
    }
  } catch(e) {}
  const res = await _oldFetch3(...args);
  try {
    const url = String(args[0] || "");
    if (url.includes("getUpdates")) {
      const data = await res.clone().json().catch(() => null);
      if (data?.result) {
        for (const u of data.result) {
          const q = u.callback_query;
          if (!q) continue;
          const token = process.env.BOT_TOKEN || BOT_TOKEN;
          const api = `https://api.telegram.org/bot${token}`;
          const sendDirect = (chatId, text, markup) => _oldFetch3(`${api}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text, reply_markup: markup }) });
          if (String(q.data || "").startsWith("batman_")) {
            const chatId = q.message.chat.id;
            const name = q.data.replace("batman_", "");
            _batmanMap2[chatId] = name;
            await sendDirect(chatId, `🦇 اخترت: ${name} 🔥\n\nتوا قيمني من 10 يا بطل ⭐`, { inline_keyboard: [[{ text: "⭐ 10", callback_data: "rate_10" }, { text: "⭐ 9", callback_data: "rate_9" }], [{ text: "⭐ 8", callback_data: "rate_8" }, { text: "⭐ 7", callback_data: "rate_7" }]] });
          }
          if (String(q.data || "").startsWith("rate_")) {
            const chatId = q.message.chat.id;
            const rating = q.data.replace("rate_", "");
            const batman = _batmanMap2[chatId] || "ما اختارش";
            const username = q.from?.username || "زبون";
            const chan = process.env.CHANNEL_ID || (typeof CHANNEL_ID !== "undefined" ? CHANNEL_ID : null);
            if (chan) await sendDirect(chan, `⭐ تقييم جديد: ${rating}/10\n🦇 أحسن باتمان: ${batman}\n👤 من: @${username}`);
            await sendDirect(chatId, `شكرا يا بطل ❤️\nتقييمك: ${rating}/10\nباتمانك: ${batman} 🦇`);
          }
        }
      }
    }
  } catch(e) {}
  return res;
};
poll();