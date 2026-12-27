"""
Бриллиант (Brilliant) — Telegram Bot Entry & Notifications (python-telegram-bot v21)
- Supports 6 languages: RU, EN, AR, FR, ES, ZH
- /start sends exact Brilliant welcome card + inline [💎 Open] + [🌐 Language]
- Adds private Admin Panel button ONLY if from_user.id is in ADMIN_IDS
- Public Menu Button points strictly to index.html (never admin.html)
- Handles Telegram Stars pre_checkout_query & successful_payment (deposit:* and vip:*)
"""
import logging
import os
import httpx
from telegram import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    MenuButtonWebApp,
    Update,
    WebAppInfo,
)
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    PreCheckoutQueryHandler,
    filters,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("brilliant-bot")

BOT_TOKEN = os.environ["BOT_TOKEN"]
ADMIN_IDS = {int(x.strip()) for x in os.environ.get("ADMIN_IDS", "").split(",") if x.strip().isdigit()}
APP_URL = os.environ.get("APP_URL", "https://olayhn999-hue.github.io/For-profit/index.html")
ADMIN_URL = os.environ.get("ADMIN_URL", "https://olayhn999-hue.github.io/For-profit/admin.html")
BACKEND_URL = os.environ.get("BACKEND_URL", "https://for-profit-production.up.railway.app").rstrip("/")
INTERNAL_SECRET = os.environ.get("INTERNAL_BOT_SECRET", "")
WITHDRAW_RATE_PER_500 = float(os.environ.get("WITHDRAW_RATE_PER_500", "6.00"))

WELCOME_COPY = {
    "ru": (
        "💎 <b>Бриллиант (Brilliant)</b> ✨\n\n"
        "<blockquote>Мини-приложение внутри Telegram с поддержкой 6 языков (RU, EN, AR, FR, ES, ZH).</blockquote>\n\n"
        "• 💎 <b>Пополнение:</b> от 100 ★\n"
        "• 📈 <b>Инвестиции:</b> 300 → 320 • 500 → 540 • 700 → 760\n"
        "• 💳 <b>Вывод:</b> от 500 ★ (${rate:.2f}) — Binance / USDT (BEP20)\n\n"
        "💰 <b>Ваш баланс:</b> {balance} ★\n"
        "👇 Нажмите <b>💎 Open</b> или выберите язык в <b>🌐 Language</b>."
    ),
    "en": (
        "💎 <b>Бриллиант (Brilliant)</b> ✨\n\n"
        "<blockquote>Telegram Mini App supporting 6 languages (RU, EN, AR, FR, ES, ZH).</blockquote>\n\n"
        "• 💎 <b>Deposit:</b> from 100 ★\n"
        "• 📈 <b>Invest:</b> 300 → 320 • 500 → 540 • 700 → 760\n"
        "• 💳 <b>Withdraw:</b> from 500 ★ (${rate:.2f}) — Binance / USDT (BEP20)\n\n"
        "💰 <b>Your balance:</b> {balance} ★\n"
        "👇 Tap <b>💎 Open</b> or switch language via <b>🌐 Language</b>."
    ),
    "ar": (
        "💎 <b>Бриллиант (Brilliant)</b> ✨\n\n"
        "<blockquote>تطبيق مصغر داخل تيليغرام يدعم 6 لغات (RU, EN, AR, FR, ES, ZH).</blockquote>\n\n"
        "• 💎 <b>الإيداع:</b> ابتداءً من 100 ★\n"
        "• 📈 <b>الاستثمار:</b> 300 → 320 • 500 → 540 • 700 → 760\n"
        "• 💳 <b>السحب:</b> ابتداءً من 500 ★ (${rate:.2f}) — Binance / USDT (BEP20)\n\n"
        "💰 <b>رصيدك:</b> {balance} ★\n"
        "👇 اضغط <b>💎 Open</b> أو اختر اللغة من <b>🌐 Language</b>."
    ),
    "fr": (
        "💎 <b>Бриллиант (Brilliant)</b> ✨\n\n"
        "<blockquote>Mini-application Telegram en 6 langues (RU, EN, AR, FR, ES, ZH).</blockquote>\n\n"
        "• 💎 <b>Dépôt :</b> dès 100 ★\n"
        "• 📈 <b>Investir :</b> 300 → 320 • 500 → 540 • 700 → 760\n"
        "• 💳 <b>Retrait :</b> dès 500 ★ (${rate:.2f}) — Binance / USDT (BEP20)\n\n"
        "💰 <b>Votre solde :</b> {balance} ★\n"
        "👇 Appuyez sur <b>💎 Open</b> ou changez la langue via <b>🌐 Language</b>."
    ),
    "es": (
        "💎 <b>Бриллиант (Brilliant)</b> ✨\n\n"
        "<blockquote>Mini-app de Telegram con soporte para 6 idiomas (RU, EN, AR, FR, ES, ZH).</blockquote>\n\n"
        "• 💎 <b>Depósito:</b> desde 100 ★\n"
        "• 📈 <b>Inversión:</b> 300 → 320 • 500 → 540 • 700 → 760\n"
        "• 💳 <b>Retiro:</b> desde 500 ★ (${rate:.2f}) — Binance / USDT (BEP20)\n\n"
        "💰 <b>Tu saldo:</b> {balance} ★\n"
        "👇 Pulsa <b>💎 Open</b> o cambia el idioma en <b>🌐 Language</b>."
    ),
    "zh": (
        "💎 <b>Бриллиант (Brilliant)</b> ✨\n\n"
        "<blockquote>支持 6 种语言（RU, EN, AR, FR, ES, ZH）的 Telegram 小程序。</blockquote>\n\n"
        "• 💎 <b>充值：</b> 100 ★ 起\n"
        "• 📈 <b>投资：</b> 300 → 320 • 500 → 540 • 700 → 760\n"
        "• 💳 <b>提现：</b> 500 ★ 起（${rate:.2f}）— Binance / USDT (BEP20)\n\n"
        "💰 <b>当前余额：</b> {balance} ★\n"
        "👇 点击 <b>💎 Open</b> 或通过 <b>🌐 Language</b> 切换语言。"
    ),
}

def build_main_keyboard(user_id: int) -> InlineKeyboardMarkup:
    rows = [
        [
            InlineKeyboardButton("💎 Open", web_app=WebAppInfo(url=APP_URL)),
            InlineKeyboardButton("🌐 Language", callback_data="lang_menu"),
        ]
    ]
    # STRICT ISOLATION: Admin button is NEVER shown to regular users or Menu Button.
    if user_id in ADMIN_IDS:
        rows.append([InlineKeyboardButton("🔐 Admin Panel (Private)", web_app=WebAppInfo(url=ADMIN_URL))])
    return InlineKeyboardMarkup(rows)

def build_lang_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([
        [
            InlineKeyboardButton("RU", callback_data="set_lang:ru"),
            InlineKeyboardButton("EN", callback_data="set_lang:en"),
            InlineKeyboardButton("AR", callback_data="set_lang:ar"),
        ],
        [
            InlineKeyboardButton("FR", callback_data="set_lang:fr"),
            InlineKeyboardButton("ES", callback_data="set_lang:es"),
            InlineKeyboardButton("ZH", callback_data="set_lang:zh"),
        ],
        [InlineKeyboardButton("⬅️ Back", callback_data="back_start")],
    ])

async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    if not user or not update.message:
        return
    lang = context.user_data.get("lang", "ru")
    text = WELCOME_COPY.get(lang, WELCOME_COPY["ru"]).format(
        rate=WITHDRAW_RATE_PER_500, balance=0
    )
    await update.message.reply_html(text, reply_markup=build_main_keyboard(user.id))

async def handle_callback(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query or not query.from_user:
        return
    await query.answer()
    data = query.data or ""
    if data == "lang_menu":
        await query.edit_message_reply_markup(reply_markup=build_lang_keyboard())
    elif data.startswith("set_lang:"):
        lang = data.split(":", 1)[1]
        context.user_data["lang"] = lang
        text = WELCOME_COPY.get(lang, WELCOME_COPY["ru"]).format(
            rate=WITHDRAW_RATE_PER_500, balance=0
        )
        await query.edit_message_text(
            text=text,
            parse_mode="HTML",
            reply_markup=build_main_keyboard(query.from_user.id),
        )
    elif data == "back_start":
        await query.edit_message_reply_markup(reply_markup=build_main_keyboard(query.from_user.id))

async def pre_checkout_handler(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.pre_checkout_query
    if query:
        await query.answer(ok=True)

async def successful_payment_handler(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    msg = update.message
    user = update.effective_user
    if not msg or not msg.successful_payment or not user:
        return
    sp = msg.successful_payment
    payload = sp.invoice_payload  # "deposit:<uid>:<amt>" or "vip:<uid>:100"
    async with httpx.AsyncClient(timeout=12) as client:
        await client.post(
            BACKEND_URL + "/api/internal/stars-paid",
            headers={"X-Internal-Secret": INTERNAL_SECRET},
            json={
                "user_id": user.id,
                "username": user.username or f"user_{user.id}",
                "payload": payload,
                "total_amount": sp.total_amount,
                "telegram_payment_charge_id": sp.telegram_payment_charge_id,
            },
        )
    await msg.reply_text(f"✅ Payment confirmed: {sp.total_amount} ★")

async def post_init(app: Application) -> None:
    # Public Menu Button ALWAYS opens index.html only.
    await app.bot.set_chat_menu_button(
        menu_button=MenuButtonWebApp(text="💎 Open", web_app=WebAppInfo(url=APP_URL))
    )
    logger.info("Public Menu Button locked to index.html")

def main() -> None:
    application = Application.builder().token(BOT_TOKEN).post_init(post_init).build()
    application.add_handler(CommandHandler("start", start))
    application.add_handler(CallbackQueryHandler(handle_callback))
    application.add_handler(PreCheckoutQueryHandler(pre_checkout_handler))
    application.add_handler(MessageHandler(filters.SUCCESSFUL_PAYMENT, successful_payment_handler))
    application.run_polling(drop_pending_updates=True)

if __name__ == "__main__":
    main()