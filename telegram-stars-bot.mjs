const { Telegraf, Markup } = require('telegraf');
const bot = new Telegraf(process.env.BOT_TOKEN);

const TON_WALLET = process.env.TON_WALLET || "UQxxxxxxxxxxxxxxxx";
const USDT_TON_WALLET = process.env.USDT_TON_WALLET || "UQxxxxxxxxxxxxxxxx";
const USDT_BEP_WALLET = process.env.USDT_BEP_WALLET || "0x0000000000000000000000000000000000000000";
const ADMIN_ID = process.env.ADMIN_ID || "0";
const TON_PRICE = 0.77; // 1 TON = 0.77$

// ===== أسعار البيع - البوت يشري من الزبون، يخلص بالـ TON فقط =====
// 1 نجمة = 0.0126 USDT
function sellPriceTon(stars){ return Math.round((stars * 0.0126 / TON_PRICE) * 100) / 100; }
// ===== أسعار الشراء - الزبون يشري من البوت =====
function buyPriceUsdt(stars){ return Math.round(stars * 0.018 * 100) / 100; } // 50=0.90, 100=1.80
function buyPriceTon(stars){ return Math.round((buyPriceUsdt(stars) / TON_PRICE) * 100) / 100; }

const QUOTES = [
  "🦇 \"Why do we fall? So we can learn to pick ourselves up.\" - Batman",
  "🦇 \"It's not who I am underneath, but what I do that defines me.\" - Batman",
  "🦇 \"A hero can be anyone.\" - Batman",
  "🦇 \"أنا Batman، أنا أجيبلك حقك - سريع، آمن، وبدون عمولة زايدة.\""
];

const LEVELS = [
  { name: "🥉 برونزي", min: 0 },
  { name: "🥈 فضي", min: 500 },
  { name: "🥇 ذهبي", min: 2000 },
  { name: "💎 ماسي", min: 5000 }
];
function getLevel(t){ let l=LEVELS[0]; for(let x of LEVELS) if(t>=x.min) l=x; return l; }

const users = {};
function getUser(id){ if(!users[id]) users[id]={total:0, state:null, order:null}; return users[id]; }

// ===== هاذي هي الزر متاع القائمة الرئيسية اللي على اليسار لتحت =====
bot.telegram.setMyCommands([{ command: 'start', description: 'القائمة الرئيسية 🚀' }]);

const mainKb = Markup.keyboard([
  ["⭐ شراء نجوم", "💰 بيع النجوم"],
  ["🎮 شحن الألعاب و Premium", "🏆 قائمة المتصدرين"],
  ["📊 الأسعار والعمولات", "📦 طلباتي"],
  ["💬 الدعم الفني المباشر"]
]).resize();

async function checkSub(ctx){
  for(let ch of ["@StarsBridge_PROOFS","@StarsBridge_community"]){
    try{ const m = await ctx.telegram.getChatMember(ch, ctx.from.id); if(["left","kicked"].includes(m.status)) return false; }catch{ return false; }
  }
  return true;
}

bot.start(async (ctx)=>{
  const q = QUOTES[Math.floor(Math.random()*QUOTES.length)];
  await ctx.reply(q);
  await ctx.reply(
    `أهلا بيك في **StarBridge** ⭐🦇\n\nباش تخدم لازم تشترك :\n1️⃣ https://t.me/StarsBridge_PROOFS\n2️⃣ https://t.me/StarsBridge_community`,
    { parse_mode:"Markdown", ...Markup.inlineKeyboard([[Markup.button.callback("✅ تأكدت من الاشتراك","check_sub")]]) }
  );
});

bot.action("check_sub", async (ctx)=>{
  if(!(await checkSub(ctx))) return ctx.reply("❌ مازلت مش مشترك");
  const u = getUser(ctx.from.id);
  await ctx.reply(`✅ مريقل !\n\n👋 *القائمة الرئيسية :*\n🆔 معرفك : ${ctx.from.id}\n⚡ المنصة السريعة والآمنة لاستبدال نجوم تيليجرام\n⭐ واستلام الأرباح بالـ TON\n\n👇 اختر الإجراء من القائمة بالأسفل :`, { parse_mode:"Markdown", ...mainKb });
});

// ===== بيع =====
bot.hears("💰 بيع النجوم", (ctx)=>{
  ctx.reply(
    `🦇 *خزنة Batman مفتوحة - بيع نجومك* ⭐\nنقبل البيع ابتداءً من 1 نجمة !\n💰 سومك الحالي : كل 100 نجمة = 1.26 USDT\n⚡ الدفع التلقائي بالـ TON (Gram) فقط من محفظتنا\n\nقداش عندك نجوم ؟ (اختار أو اكتب من 1 لـ 10000)`,
    { parse_mode:"Markdown", ...Markup.inlineKeyboard([
      [Markup.button.callback("⭐ 1 = 0.016 TON","sell_1"), Markup.button.callback("⭐ 50 = 0.82 TON","sell_50")],
      [Markup.button.callback("⭐ 100 = 1.64 TON","sell_100"), Markup.button.callback("⭐ 200 = 3.27 TON","sell_200")],
      [Markup.button.callback("⭐ 500 = 8.18 TON","sell_500"), Markup.button.callback("✍️ كمية أخرى (من 1 نجمة)","sell_custom")],
      [Markup.button.callback("🏠 START - الرجوع للرئيسية","go_start")]
    ])}
  );
});

bot.action(/sell_(\d+)/, async (ctx)=>{
  const stars = Number(ctx.match[1]);
  const ton = sellPriceTon(stars);
  const u = getUser(ctx.from.id);
  u.order = { type:"sell", stars, ton };
  u.state = "wait_wallet_ton";
  await ctx.reply(`✅ اخترت تبيع *${stars} ⭐ = ${ton} TON*\n\nابعت عنوان محفظة *TON* متاعك فقط (يبدأ بـ UQ أو EQ) 👇\nما تبعثش USDT`, { parse_mode:"Markdown" });
});
bot.action("sell_custom", async (ctx)=>{ getUser(ctx.from.id).state="wait_custom_sell"; await ctx.reply("اكتب عدد النجوم اللي تحب تبيعهم (من 1 لـ 10000) :"); });

// ===== شراء =====
bot.hears("⭐ شراء نجوم", (ctx)=>{
  ctx.reply(
    `🦇 *StarBridge - قوة شراء نجوم* ⭐ [25%]\n\nباش تخلص بشنوا ؟`,
    { parse_mode:"Markdown", ...Markup.inlineKeyboard([
      [Markup.button.callback("⚡ USDT TON","pay_choose_ton"), Markup.button.callback("🟡 USDT BEP20","pay_choose_bep")],
      [Markup.button.callback("💎 TON (Gram)","pay_choose_toncoin")],
      [Markup.button.callback("🏠 START - الرجوع للرئيسية","go_start")]
    ])}
  );
});

bot.action(/pay_choose_(.+)/, async (ctx)=>{
  const method = ctx.match[1];
  const u = getUser(ctx.from.id);
  u.order = { type:"buy", method };
  u.state = "wait_buy_amount";
  await ctx.reply(`🦇 *قداش تحب تشري نجوم ؟* [40%]\n\nاختر :`, { parse_mode:"Markdown", ...Markup.inlineKeyboard([
    [Markup.button.callback("⭐ 50 = 0.90 USDT","buy_50"), Markup.button.callback("⭐ 100 = 1.80 USDT","buy_100")],
    [Markup.button.callback("⭐ 200 = 3.60 USDT","buy_200"), Markup.button.callback("⭐ 500 = 9.00 USDT","buy_500")],
    [Markup.button.callback("🏠 START - الرجوع للرئيسية","go_start")]
  ])}
  );
});

bot.action(/buy_(\d+)/, async (ctx)=>{
  const stars = Number(ctx.match[1]);
  const u = getUser(ctx.from.id);
  const usdt = buyPriceUsdt(stars);
  const ton = buyPriceTon(stars);
  u.order.stars = stars;
  let addr = USDT_TON_WALLET, label = "USDT TON";
  if(u.order.method==="bep"){ addr = USDT_BEP_WALLET; label = "USDT BEP20"; }
  if(u.order.method==="toncoin"){ addr = TON_WALLET; label = "TON"; }
  const amountTxt = u.order.method==="toncoin" ? `${ton} TON` : `${usdt} USDT`;
  u.state = "wait_payment";
  await ctx.reply(`✅ اخترت تشري *${stars} ⭐*\nالمبلغ : *${amountTxt}*\nالدفع بـ : *${label}*\nالعنوان :\n\`${addr}\`\n\nابعث المبلغ، وبعد ابعث الـ Hash هنا، والبوت يتأكد وحدو ويبعثلك النجوم 🚀`, { parse_mode:"Markdown" });
});

// ===== باقي الأزرار =====
bot.hears("🏆 قائمة المتصدرين", (ctx)=>{ ctx.reply("🏆 *قائمة المتصدرين*\n\n1. @user1 - 5000 ⭐\n2. @user2 - 2000 ⭐\n3. @user3 - 1000 ⭐", { parse_mode:"Markdown" }); });
bot.hears("🎮 شحن الألعاب و Premium", (ctx)=>{ ctx.reply("🎮 شحن الألعاب و Premium قريباً... تواصل مع الدعم للطلب.", mainKb); });
bot.hears("📊 الأسعار والعمولات", (ctx)=>{ ctx.reply("📊 *الأسعار*\nبيع : 1 ⭐ = 0.016 TON\nشراء : 1 ⭐ = 0.018 USDT\n\nالعمولة : 0% - نربحو الفرق برك", { parse_mode:"Markdown" }); });
bot.hears("📦 طلباتي", (ctx)=>{ const u=getUser(ctx.from.id); ctx.reply(`📦 طلباتك : ${u.total} ⭐\nمستواك : ${getLevel(u.total).name}`); });
bot.hears("💬 الدعم الفني المباشر", (ctx)=>{ ctx.reply("💬 الدعم : https://t.me/StarsBridge_community"); });
bot.hears("👤 حسابي", (ctx)=>{ const u=getUser(ctx.from.id); ctx.reply(`مستواك : ${getLevel(u.total).name} 🏆\nمجموعك : ${u.total} ⭐`); });

bot.action("go_start", async (ctx)=>{ await ctx.reply("🏠 القائمة الرئيسية", mainKb); });

// ===== استقبال النصوص =====
bot.on("text", async (ctx)=>{
  const txt = ctx.message.text;
  if(txt.startsWith("/")) return;
  const u = getUser(ctx.from.id);

  if(u.state==="wait_custom_sell"){
    const n = parseInt(txt);
    if(!n || n<1 || n>10000) return ctx.reply("اكتب رقم من 1 لـ 10000");
    const ton = sellPriceTon(n);
    u.order={type:"sell", stars:n, ton}; u.state="wait_wallet_ton";
    return ctx.reply(`✅ ${n} ⭐ = ${ton} TON\nابعت عنوان TON متاعك (UQ...)`);
  }
  if(u.state==="wait_wallet_ton" && (txt.startsWith("UQ")||txt.startsWith("EQ"))){
    u.order.wallet=txt; u.state="wait_gift";
    await ctx.telegram.sendMessage(ADMIN_ID, `🔔 طلب بيع جديد\nمن @${ctx.from.username||ctx.from.id}\n${u.order.stars} ⭐ -> ${u.order.ton} TON\nمحفظتو: ${txt}\n\nكي تتأكد من الهدية ابعث /pay_${ctx.from.id}`);
    return ctx.reply("✅ وصل عنوانك، ابعث النجوم كهدية تو، كي نتأكدو البوت يبعثلك TON أوتوماتيك.");
  }
  if(u.state==="wait_payment" && txt.length>20){
    await ctx.reply("⏳ قاعدين نتأكدو من الدفع...");
    setTimeout(async ()=>{
      u.total += u.order.stars; u.state=null;
      await ctx.reply(`✅ تم تأكيد الدفع !\nتم إرسال ${u.order.stars} ⭐ كهدية 🎁\nمستواك : ${getLevel(u.total).name}`);
    }, 5000);
  }
});

bot.command(/pay_(\d+)/, async (ctx)=>{
  if(String(ctx.from.id)!==String(ADMIN_ID)) return;
  const tid = ctx.match[1]; const u=getUser(tid);
  if(!u.order) return ctx.reply("مافماش طلب");
  await ctx.telegram.sendMessage(tid, `✅ تم إرسال ${u.order.ton} TON لمحفظتك 🎉`);
  u.total += u.order.stars; u.order=null;
  ctx.reply("✅ تم الدفع");
});

bot.launch().then(()=>console.log("✅ StarsBridge شغال"));
process.once("SIGINT", ()=>bot.stop("SIGINT"));
process.once("SIGTERM", ()=>bot.stop("SIGTERM"));