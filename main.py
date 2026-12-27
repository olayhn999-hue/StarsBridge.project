"""
Бриллиант (Brilliant) — FastAPI Backend (Railway)
=============================================================================
PRODUCTION WARNING (MANDATORY BEFORE LIVE LAUNCH):
This reference backend uses in-memory Python dicts (USERS, QUEUES, LEDGER)
for quick deployment verification. Replace them with persistent PostgreSQL
(SQLAlchemy / asyncpg) before launching to real users or real Telegram Stars.
=============================================================================
"""
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Dict, List, Literal, Optional
from urllib.parse import parse_qsl

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

BOT_TOKEN = os.environ.get("BOT_TOKEN", "")
ADMIN_IDS = {int(x.strip()) for x in os.environ.get("ADMIN_IDS", "").split(",") if x.strip().isdigit()}
CRYPTO_BEP20 = os.environ.get("CRYPTO_BEP20", "0xYOUR_BEP20_ADDRESS")
BINANCE_ID = os.environ.get("BINANCE_ID", "YOUR_BINANCE_PAY_ID")
WITHDRAW_RATE_PER_500 = float(os.environ.get("WITHDRAW_RATE_PER_500", "6.00"))
INTERNAL_BOT_SECRET = os.environ.get("INTERNAL_BOT_SECRET", "")
ALLOWED_ORIGINS = [
    "https://olayhn999-hue.github.io",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

app = FastAPI(title="Brilliant StarVault API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

PERMANENT_LEVELS = [
    {"level": 1, "name": "Bronze", "xp_required": 0, "protection_pct": 10},
    {"level": 2, "name": "Silver", "xp_required": 1000, "protection_pct": 25},
    {"level": 3, "name": "Gold", "xp_required": 3000, "protection_pct": 50},
    {"level": 4, "name": "Diamond", "xp_required": 7000, "protection_pct": 80},
]
WHEEL_SLICES = [600, 300, 150, 250, 400, 100]
INVEST_PLANS = {
    "plan_300": {"cost": 300, "total_return": 320, "xp": 0, "seat_key": "promo_left", "max": 100},
    "plan_500": {"cost": 500, "total_return": 540, "xp": 50, "seat_key": "invest_500_left", "max": 50},
    "plan_700": {"cost": 700, "total_return": 760, "xp": 200, "seat_key": "invest_700_left", "max": 20},
}

# In-memory demo stores — REPLACE WITH POSTGRESQL IN PRODUCTION
USERS: Dict[int, dict] = {}
SEATS: Dict[str, int] = {"promo_left": 100, "invest_500_left": 50, "invest_700_left": 20}
QUEUES: Dict[str, List[dict]] = {"vip_pending": [], "regular_pending": [], "vip_crypto_pending": []}
LEDGER: List[dict] = []

def verify_init_data(init_data: str) -> dict:
    if not BOT_TOKEN:
        raise HTTPException(status_code=503, detail="BOT_TOKEN not configured")
    pairs = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = pairs.pop("hash", "")
    if not received_hash:
        raise HTTPException(status_code=401, detail="Missing Telegram hash")
    auth_date = int(pairs.get("auth_date", "0"))
    if abs(time.time() - auth_date) > 86400:
        raise HTTPException(status_code=401, detail="Expired Telegram initData")
    check_str = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret_key = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret_key, check_str.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, received_hash):
        raise HTTPException(status_code=401, detail="Invalid Telegram signature")
    return json.loads(pairs.get("user", "{}"))

def get_user(x_telegram_init_data: Optional[str] = Header(default=None)) -> dict:
    if not x_telegram_init_data:
        raise HTTPException(status_code=401, detail="X-Telegram-Init-Data required")
    tg_user = verify_init_data(x_telegram_init_data)
    uid = int(tg_user["id"])
    if uid not in USERS:
        USERS[uid] = {
            "user_id": uid,
            "username": tg_user.get("username") or f"user_{uid}",
            "first_name": tg_user.get("first_name") or "Guest",
            "stars": 0,
            "withdrawable_usd": 0.0,
            "xp": 0,
            "vip": False,
            "vip_days_left": 0,
            "streak_count": 0,
            "wheel_spins_left": 2,
            "last_daily_ts": 0,
            "account_ready": False,
            "account_full_name": "",
            "payout_method": "",
            "payout_wallet": "",
            "is_admin": uid in ADMIN_IDS,
        }
    return USERS[uid]

def require_admin(user: dict = Depends(get_user)) -> dict:
    if user["user_id"] not in ADMIN_IDS:
        raise HTTPException(status_code=403, detail="Unauthorized: Admin access required")
    return user

async def notify_admins(text: str) -> None:
    if not BOT_TOKEN or not ADMIN_IDS:
        return
    url = f"https://api.telegram.org/bot{BOT_TOKEN}/sendMessage"
    async with httpx.AsyncClient(timeout=10) as client:
        for aid in ADMIN_IDS:
            await client.post(url, json={"chat_id": aid, "text": text})

class AmountReq(BaseModel):
    amount: int = Field(ge=100, le=50000)

class ConvertReq(BaseModel):
    stars_amount: int = Field(ge=300, le=100000)

class ProfileReq(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    region: Literal["outside_us", "inside_us"] = "outside_us"
    first_name: str = Field(min_length=2, max_length=60)
    last_name: str = Field(min_length=2, max_length=60)
    password: Optional[str] = Field(default=None, max_length=128)
    country: str = Field(default="United States (USD)", max_length=64)
    country_code: str = Field(default="US", max_length=6)
    currency_code: str = Field(default="USD", max_length=6)
    currency_symbol: str = Field(default="$", max_length=8)
    currency_rate: float = Field(default=1.0, gt=0)

class WithdrawReq(BaseModel):
    method: Literal["Binance", "USDT BEP20"]
    wallet: str = Field(min_length=4, max_length=120)
    usd_amount: float = Field(gt=0)

class InvestReq(BaseModel):
    plan_id: Literal["plan_300", "plan_500", "plan_700"]

@app.get("/health")
def health():
    return {"ok": True, "service": "brilliant-starvault", "rate_per_500": WITHDRAW_RATE_PER_500}

@app.get("/api/balance")
def balance(user: dict = Depends(get_user)):
    return {"user": user, "seats": SEATS, "levels": PERMANENT_LEVELS, "wheel_slices": WHEEL_SLICES}

@app.post("/api/daily/claim")
def daily_claim(user: dict = Depends(get_user)):
    now = int(time.time())
    if now - user["last_daily_ts"] < 86400:
        raise HTTPException(status_code=400, detail="Daily bonus already claimed")
    user["last_daily_ts"] = now
    user["streak_count"] += 1
    xp_gain = 50 + min(100, user["streak_count"] * 10)
    user["xp"] += xp_gain
    return {"ok": True, "xp_added": xp_gain, "streak": user["streak_count"], "user": user}

@app.post("/api/wheel/spin")
def wheel_spin(user: dict = Depends(get_user)):
    if user["wheel_spins_left"] <= 0:
        raise HTTPException(status_code=400, detail="No wheel spins left today")
    idx = secrets.randbelow(len(WHEEL_SLICES))
    reward = WHEEL_SLICES[idx]
    user["wheel_spins_left"] -= 1
    user["xp"] += reward
    return {"ok": True, "slice_index": idx, "reward_xp": reward, "user": user}

@app.post("/api/invest")
def invest(req: InvestReq, user: dict = Depends(get_user)):
    plan = INVEST_PLANS[req.plan_id]
    if SEATS[plan["seat_key"]] <= 0:
        raise HTTPException(status_code=400, detail="Plan sold out")
    if user["stars"] < plan["cost"]:
        raise HTTPException(status_code=400, detail="Insufficient Stars")
    SEATS[plan["seat_key"]] -= 1
    user["stars"] = user["stars"] - plan["cost"] + plan["total_return"]
    user["xp"] += plan["xp"]
    return {"ok": True, "user": user, "seats": SEATS}

@app.post("/api/account/profile")
def save_profile(req: ProfileReq, user: dict = Depends(get_user)):
    user["account_first_name"] = req.first_name.strip()
    user["account_last_name"] = req.last_name.strip()
    user["account_full_name"] = f"{req.first_name.strip()} {req.last_name.strip()}"
    user["region"] = req.region
    user["country"] = req.country
    user["country_code"] = req.country_code
    user["currency_code"] = req.currency_code
    user["currency_symbol"] = req.currency_symbol
    user["currency_rate"] = req.currency_rate
    if req.password and len(req.password) >= 4:
        salt = secrets.token_bytes(16)
        dk = hashlib.scrypt(req.password.encode(), salt=salt, n=16384, r=8, p=1)
        user["password_hash"] = f"{salt.hex()}:{dk.hex()}"
    user["account_ready"] = True
    return {"ok": True, "user": user}

@app.post("/api/convert")
def convert_stars(req: ConvertReq, user: dict = Depends(get_user)):
    if user["stars"] < req.stars_amount:
        raise HTTPException(status_code=400, detail="Insufficient Stars balance")
    usd_added = round((req.stars_amount / 500.0) * WITHDRAW_RATE_PER_500, 2)
    user["stars"] -= req.stars_amount
    user["withdrawable_usd"] = round(user["withdrawable_usd"] + usd_added, 2)
    return {"ok": True, "usd_added": usd_added, "user": user}

@app.post("/api/withdraw")
async def withdraw(req: WithdrawReq, user: dict = Depends(get_user)):
    if not user["account_ready"]:
        raise HTTPException(status_code=400, detail="Registration is required before withdrawing.")
    if user["withdrawable_usd"] < req.usd_amount:
        raise HTTPException(status_code=400, detail="Convert stars to balance in Step 1 first.")
    user["withdrawable_usd"] = round(user["withdrawable_usd"] - req.usd_amount, 2)
    qkey = "vip_pending" if user["vip"] else "regular_pending"
    item = {
        "id": f"WD-{secrets.token_hex(3).upper()}",
        "user_id": user["user_id"],
        "username": user["username"],
        "method": req.method,
        "wallet": req.wallet,
        "usd_amount": req.usd_amount,
        "status": "PENDING",
    }
    QUEUES[qkey].append(item)
    await notify_admins("New withdraw: {0} (@{1}) - ${2:.2f}".format(item["id"], user["username"], req.usd_amount))
    return {"ok": True, "item": item, "user": user}

@app.post("/api/deposit/stars-invoice")
async def stars_invoice(req: AmountReq, user: dict = Depends(get_user)):
    url = f"https://api.telegram.org/bot{BOT_TOKEN}/createInvoiceLink"
    payload = {
        "title": f"Brilliant {req.amount} Stars Deposit",
        "description": "Top up your Brilliant Stars balance",
        "payload": f"deposit:{user['user_id']}:{req.amount}",
        "currency": "XTR",
        "prices": [{"label": "Stars", "amount": req.amount}],
    }
    async with httpx.AsyncClient(timeout=12) as client:
        r = await client.post(url, json=payload)
        data = r.json()
    if not data.get("ok"):
        raise HTTPException(status_code=502, detail="Telegram invoice creation failed")
    return {"ok": True, "invoice_link": data["result"], "amount": req.amount}

@app.post("/api/vip/stars-invoice")
async def vip_invoice(user: dict = Depends(get_user)):
    url = f"https://api.telegram.org/bot{BOT_TOKEN}/createInvoiceLink"
    payload = {
        "title": "Brilliant VIP Pass (7 days)",
        "description": "VIP (7d): instant payout + lower fees.",
        "payload": f"vip:{user['user_id']}:100",
        "currency": "XTR",
        "prices": [{"label": "VIP 7d", "amount": 100}],
    }
    async with httpx.AsyncClient(timeout=12) as client:
        r = await client.post(url, json=payload)
        data = r.json()
    if not data.get("ok"):
        raise HTTPException(status_code=502, detail="VIP invoice creation failed")
    return {"ok": True, "invoice_link": data["result"], "amount": 100}

@app.post("/api/internal/stars-paid")
def internal_stars_paid(body: dict, x_internal_secret: Optional[str] = Header(default=None)):
    if not INTERNAL_BOT_SECRET or not hmac.compare_digest(x_internal_secret or "", INTERNAL_BOT_SECRET):
        raise HTTPException(status_code=403, detail="Forbidden")
    uid = int(body["user_id"])
    payload = str(body.get("payload", ""))
    amt = int(body.get("total_amount", 0))
    if uid not in USERS:
        USERS[uid] = {"user_id": uid, "stars": 0, "withdrawable_usd": 0.0, "xp": 0, "vip": False, "vip_days_left": 0}
    if payload.startswith("vip:"):
        USERS[uid]["vip"] = True
        USERS[uid]["vip_days_left"] = 7
    else:
        USERS[uid]["stars"] += amt
    LEDGER.append({"user_id": uid, "payload": payload, "amount": amt})
    return {"ok": True}

@app.get("/api/admin/queues")
def admin_queues(_: dict = Depends(require_admin)):
    all_items = QUEUES["vip_pending"] + QUEUES["regular_pending"] + QUEUES["vip_crypto_pending"]
    real_items = [x for x in all_items if x.get("tag", "REAL") == "REAL"]
    mock_items = [x for x in all_items if x.get("tag") == "MOCK/TEST"]
    return {
        "counters": {
            "real_pending": len([x for x in real_items if x["status"] == "PENDING"]),
            "mock_pending": len([x for x in mock_items if x["status"] == "PENDING"]),
            "paid": len([x for x in all_items if x["status"] == "PAID"]),
        },
        "queues": {
            "real_pending": real_items,
            "mock_pending": mock_items,
            "vip_pending": [x for x in QUEUES["vip_pending"] if x.get("tag", "REAL") == "REAL"],
            "regular_pending": [x for x in QUEUES["regular_pending"] if x.get("tag", "REAL") == "REAL"],
            "vip_crypto_pending": [x for x in QUEUES["vip_crypto_pending"] if x.get("tag", "REAL") == "REAL"],
        },
        "ledger": LEDGER[-50:],
        "seats": SEATS,
    }

@app.post("/api/admin/mock-deposit")
def admin_mock_deposit(body: dict, admin: dict = Depends(require_admin)):
    amount = max(50, min(50000, int(body.get("amount", 500))))
    admin["stars"] += amount
    LEDGER.append({"user_id": admin["user_id"], "action": "MOCK_DEPOSIT", "amount": amount, "tag": "MOCK/TEST"})
    return {"ok": True, "amount": amount}

@app.post("/api/admin/test-withdraw")
def admin_test_withdraw(body: dict, admin: dict = Depends(require_admin)):
    stars = max(100, min(50000, int(body.get("stars_amount", 300))))
    method = "Binance" if body.get("method") == "Binance" else "USDT BEP20"
    wallet = str(body.get("wallet") or "0xTEST...ADMIN_SIM")
    usd = round((stars / 500.0) * WITHDRAW_RATE_PER_500, 2)
    item = {
        "id": f"MOCK-{secrets.token_hex(3).upper()}",
        "user_id": admin["user_id"],
        "username": admin["username"],
        "method": method,
        "wallet": wallet,
        "stars_amount": stars,
        "usd_amount": usd,
        "status": "PENDING",
        "tag": "MOCK/TEST",
    }
    QUEUES["regular_pending"].insert(0, item)
    return {"ok": True, "item": item}