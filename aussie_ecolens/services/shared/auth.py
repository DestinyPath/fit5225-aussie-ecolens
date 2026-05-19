from __future__ import annotations

from fastapi import Depends, HTTPException, Request
from jose import JWTError, jwt

from shared.config import get_settings


def _extract_bearer_token(request: Request) -> str:
    header = request.headers.get("authorization") or request.headers.get("Authorization")
    if not header:
        raise HTTPException(status_code=401, detail={"message": "Missing Authorization header."})

    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail={"message": "Invalid Authorization header."})
    return token


def _decode_token(token: str) -> dict:
    settings = get_settings()
    if not settings.cognito_user_pool_id:
        raise HTTPException(
            status_code=500,
            detail={"message": "Cognito is not configured on the API."},
        )

    try:
        return jwt.get_unverified_claims(token)
    except JWTError as exc:
        raise HTTPException(status_code=401, detail={"message": "Invalid access token."}) from exc


def require_auth(request: Request) -> dict:
    settings = get_settings()
    if settings.auth_disabled:
        return {"sub": "local-dev-user"}

    token = _extract_bearer_token(request)
    claims = _decode_token(token)

    issuer = claims.get("iss")
    if issuer and issuer != settings.cognito_issuer:
        raise HTTPException(status_code=401, detail={"message": "Token issuer mismatch."})

    token_use = claims.get("token_use")
    if token_use and token_use != "access":
        raise HTTPException(status_code=401, detail={"message": "Access token required."})

    return claims


AuthContext = dict
auth_dependency = Depends(require_auth)
