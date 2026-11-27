"""Password hashing, login tokens and the FastAPI dependencies that guard admin and customer routes."""
import hashlib
import hmac
import os
import time

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import settings
from .db import get_db

_bearer = HTTPBearer(auto_error=False)
_ROUNDS = 200_000


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _ROUNDS)
    return f"pbkdf2_sha256${_ROUNDS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, rounds, salt, digest = stored.split("$")
        check = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(rounds))
        return hmac.compare_digest(check.hex(), digest)
    except (ValueError, AttributeError):
        return False


def make_token(subject_id: str, kind: str = "admin") -> str:
    """kind is "admin" (staff) or "customer". A token of one kind is never accepted for the other."""
    life = settings.customer_token_days * 86400 if kind == "customer" else settings.token_hours * 3600
    payload = {"sub": subject_id, "typ": kind, "exp": int(time.time()) + life}
    return jwt.encode(payload, settings.secret_key, algorithm="HS256")


def _read_token(creds, kind: str) -> str:
    """Return the id inside a valid token of the given kind. Raises 401 otherwise."""
    if creds is None:
        raise HTTPException(401, "Sign in to continue.")
    try:
        payload = jwt.decode(creds.credentials, settings.secret_key, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Your session has ended. Sign in again.")
    if payload.get("typ", "admin") != kind:  # tokens issued before customer accounts existed have no "typ"
        raise HTTPException(401, "Sign in to continue.")
    return payload.get("sub")


def current_admin(creds: HTTPAuthorizationCredentials = Depends(_bearer)):
    """Any signed-in, active admin. Raises 401 otherwise."""
    admin = get_db().admins.find_one({"_id": _read_token(creds, "admin")})
    if not admin or not admin.get("active"):
        raise HTTPException(401, "This login is no longer active.")
    return admin


def super_admin(admin=Depends(current_admin)):
    if admin["role"] != "super":
        raise HTTPException(403, "Only the super admin can do this.")
    return admin


def current_customer(creds: HTTPAuthorizationCredentials = Depends(_bearer)):
    """The signed-in customer. Raises 401 when nobody is signed in or the account no longer exists."""
    customer = get_db().customers.find_one({"_id": _read_token(creds, "customer")})
    if not customer:
        raise HTTPException(401, "Sign in again to continue.")
    return customer


def optional_customer(creds: HTTPAuthorizationCredentials = Depends(_bearer)):
    """The signed-in customer, or None. Used where an order can also be opened with its mobile number."""
    if creds is None:
        return None
    try:
        return current_customer(creds)
    except HTTPException:
        return None
