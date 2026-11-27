"""Customer accounts: create an account, sign in, and see your own orders.

A customer must be signed in to place an order. The website keeps the login token in the
browser and sends it as `Authorization: Bearer <token>`.
"""
from fastapi import APIRouter, Depends, HTTPException
from pymongo.errors import DuplicateKeyError

from . import logic
from .db import get_db, next_seq, now_ms
from .schemas import CustomerLoginIn, RegisterIn
from .security import current_customer, hash_password, make_token, verify_password

router = APIRouter(prefix="/api/account", tags=["account"])

EMAIL_TAKEN = "An account with this email already exists. Sign in instead."
# Checked when the email is unknown, so a wrong email takes as long to reject as a wrong password.
_NO_ACCOUNT_HASH = hash_password("no-account")


def public_customer(c: dict) -> dict:
    return {"id": c["_id"], "name": c["name"], "email": c["email"], "address": c.get("address")}


def _session(customer: dict) -> dict:
    return {"token": make_token(customer["_id"], "customer"), "customer": public_customer(customer)}


@router.post("/register", status_code=201)
def register(body: RegisterIn):
    db = get_db()
    if db.customers.find_one({"email": body.email}):
        raise HTTPException(409, EMAIL_TAKEN)
    customer = {
        "_id": f"C{next_seq(db, 'customer'):04d}", "name": body.name, "email": body.email,
        "passwordHash": hash_password(body.password), "address": None, "createdAt": now_ms(),
    }
    try:
        db.customers.insert_one(customer)
    except DuplicateKeyError:  # two sign-ups with the same email at the same moment
        raise HTTPException(409, EMAIL_TAKEN)
    return _session(customer)


@router.post("/login")
def login(body: CustomerLoginIn):
    customer = get_db().customers.find_one({"email": body.email})
    ok = verify_password(body.password, customer["passwordHash"] if customer else _NO_ACCOUNT_HASH)
    if not customer or not ok:
        raise HTTPException(401, "The email or password is not correct.")
    return _session(customer)


@router.get("/me")
def me(customer=Depends(current_customer)):
    return public_customer(customer)


@router.get("/orders")
def my_orders(customer=Depends(current_customer)):
    """Orders placed from this account, newest first. Unpaid and failed-payment attempts are left out."""
    cursor = get_db().orders.find({
        "customerId": customer["_id"], "status": {"$ne": "awaiting_payment"}, "payment.status": {"$ne": "failed"},
    }).sort("createdAt", -1).limit(100)
    return [logic.public_order(o) for o in cursor]
