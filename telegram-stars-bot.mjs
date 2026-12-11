const TOKEN = process.env.BOT_TOKEN;
const TON_WALLET = process.env.TON_WALLET || "UQxxx";
const USDT_TON_WALLET = process.env.USDT_TON_WALLET || "UQxxx";
const USDT_BEP_WALLET = process.env.USDT_BEP_WALLET || "0x0000";
const ADMIN_ID = process.env.ADMIN_ID || "0";
const API = "https://api.telegram.org/bot" + TOKEN;
const TON_PRICE = 0.77;

const sellTon = (s) => {
  return Math.round((s * 0.0126 / TON_PRICE) * 100) / 100;
};
const buyUsdt = (s) => {
  return Math.round(s * 0.018 * 100) / 100;
};
const buyTon = (s) => {
  return Math.round((buyUsdt(s) / TON_PRICE) * 100) / 100;
};

const QUOTES = [
  "Why do we fall? So we can learn to pick ourselves up. - Batman",
  "It is not who I am underneath, but what I do that defines me. - Batman",
  "A hero can be anyone. - Batman",
  "I am vengeance, I am the night, I am Batman!",
  "You either die a hero, or you live long enough to see yourself become the villain. - Batman"
];

const LEVELS = [
  { name: "برونزي", min: 0, bonus: "0%" },
  { name: "فضي", min: 500, bonus: "+2% في البيع" },
  { name: "ذهبي", min: 2000, bonus: "+5% في البيع + أولوية" },
  { name: "ماسي", min: 5000, bonus: "+8% + دعم خاص" }
];

const getLevel = (total) => {
  let lvl = LEVELS[0];
  for (let x of LEVELS) {
    if (total >= x.min) { lvl = x; }
  }
  return lvl;
};

const users = {};
const orders = [];

const getUser = (id) => {
  if (!users[id]) {
    users[id] = {
      total: 0,
      state: null,
      order: null,
      username: "",
      ordersCount: 0
    };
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

function ik(rows) {
  return { inline_keyboard: rows };
}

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
    if (mnemonic.length < 12) { return false; }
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
    console.log("sendTon fallback:", e.message);
    return false;
  }
}

async function checkSub(userId) {
  const list = ["@StarsBridge_PROOFS", "@StarsBridge_community"];
  for (let ch of list) {
    try {
      const r = await api("getChatMember", {
        chat_id: ch,
        user_id: userId
      });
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
    user.username =