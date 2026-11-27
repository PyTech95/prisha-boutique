"""API used by the shop.

Browsing and pricing a cart need no login. Placing an order needs a signed-in customer (see routes_account.py).
"""
import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from . import logic
from .config import settings
from .db import get_db, out
from .schemas import OrderIn, PaymentIn, PhoneIn, QuoteIn, clean_phone
from .security import current_customer, optional_customer
from .seed import CATEGORIES, DEMO_CUSTOMER, SIZES

router = APIRouter(prefix="/api", tags=["shop"])

PUBLIC_PRODUCT = {"opening": 0}  # everything except the opening-stock figure


NO_ORDER = "No order matches that order number and mobile number."


def _order_for(order_id: str, phone: Optional[str], account: Optional[dict]) -> dict:
    """An order opens for the signed-in customer who placed it, or for anyone who has the order
    number together with the mobile number given at checkout (the tracking form)."""
    order = get_db().orders.find_one({"_id": order_id.strip().upper()})
    if order and account and order.get("customerId") == account["_id"]:
        return order
    if not (phone or "").strip():
        raise HTTPException(404, "This order is not on your account. Enter the mobile number used for it." if account
                            else "Sign in to see this order, or enter the mobile number used for it.")
    try:
        phone = clean_phone(phone)
    except ValueError as e:
        raise HTTPException(422, str(e))
    if not order or order["customer"]["phone"] != phone:
        raise HTTPException(404, NO_ORDER)
    return order


@router.get("/config")
def config():
    db = get_db()
    s = logic.store_settings(db)
    cfg = {
        "storeName": "Prisha Boutique", "demo": settings.demo_mode, "categories": CATEGORIES, "sizes": SIZES,
        "offerText": s["offerText"], "freeShipAbove": s["freeShipAbove"], "shipFee": s["shipFee"],
        "payment": {"mode": "razorpay" if settings.razorpay_enabled else "demo", "keyId": settings.razorpay_key_id},
    }
    if settings.demo_mode:  # shown on the sign-in pages so the demo can be tried
        cfg["demoCustomer"] = {"label": f"{DEMO_CUSTOMER['name']} (sample customer)", "email": DEMO_CUSTOMER["email"],
                               "password": settings.demo_admin_password}
        cfg["demoLogins"] = [
            {"label": f"{a['name']} ({'super admin' if a['role'] == 'super' else 'admin'})", "username": a["username"],
             "password": settings.demo_admin_password}
            for a in db.admins.find({"_id": {"$in": ["A001", "A002", "A003"]}}).sort("_id", 1)
        ]
    return cfg


@router.get("/products")
def list_products(
    category: Optional[str] = None,
    q: Optional[str] = Query(default=None, max_length=60),
    sort: str = "new",
    max_price: Optional[int] = Query(default=None, ge=0),
    limit: int = Query(default=60, ge=1, le=100),
):
    query = {"active": True}
    if category:
        query["category"] = category
    if q and q.strip():
        query["name"] = {"$regex": re.escape(q.strip()), "$options": "i"}
    if max_price is not None:
        query["price"] = {"$lte": max_price}
    order = {"new": [("createdAt", -1)], "price_low": [("price", 1)], "price_high": [("price", -1)],
             "popular": [("sold", -1)]}.get(sort, [("createdAt", -1)])
    cursor = get_db().products.find(query, PUBLIC_PRODUCT).sort(order).limit(limit)
    return [out(p) for p in cursor]


@router.get("/products/{product_id}")
def get_product(product_id: str):
    p = get_db().products.find_one({"_id": product_id, "active": True}, PUBLIC_PRODUCT)
    if not p:
        raise HTTPException(404, "This product is not available.")
    return out(p)


@router.post("/cart/quote")
def cart_quote(body: QuoteIn):
    return logic.quote(get_db(), body.items, body.couponCode)


@router.post("/orders", status_code=201)
def place_order(body: OrderIn, account=Depends(current_customer)):
    order = logic.create_order(get_db(), body, account)
    result = {"order": logic.public_order(order), "payment": None}
    if order["status"] == "awaiting_payment":
        pay = order["payment"]
        result["payment"] = {
            "mode": pay["gateway"], "amount": order["total"],
            "keyId": settings.razorpay_key_id if pay["gateway"] == "razorpay" else "",
            "gatewayOrderId": pay["gatewayOrderId"],
        }
    return result


@router.post("/orders/{order_id}/payment")
def settle_payment(order_id: str, body: PaymentIn, account=Depends(optional_customer)):
    order = _order_for(order_id, body.phone, account)
    return logic.public_order(logic.settle_payment(get_db(), order, body))


@router.get("/orders/{order_id}")
def track_order(order_id: str, phone: Optional[str] = None, account=Depends(optional_customer)):
    return logic.public_order(_order_for(order_id, phone, account))


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: str, body: PhoneIn, account=Depends(optional_customer)):
    order = _order_for(order_id, body.phone, account)
    return logic.public_order(logic.change_status(get_db(), order, "cancelled", "Customer", note="Cancelled by customer"))
