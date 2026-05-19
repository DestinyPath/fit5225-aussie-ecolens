# Frontend deploy (S3 + CloudFront)

## Resources

| Item | Value |
|------|--------|
| Region | `ap-southeast-2` |
| S3 bucket | `frontend-aussie-ecolens-2026-237422644215-ap-southeast-2-an` |
| CloudFront | `https://d2oxs37g6f6g0h.cloudfront.net` |
| Distribution ID | `E1AMP1MT8Z9HP4` |

## Cognito (app client `679c0i5eio6g65t6cib5eof5e9`)

**Login pages** — callback / sign-out URLs (CloudFront / localhost only — **never** the API Gateway URL):

- `https://d2oxs37g6f6g0h.cloudfront.net`
- `http://localhost:5173`

If Cognito redirects to `execute-api.../prod/uploads?code=...`, uploads will fail with CORS errors. Remove any API URL from callback URLs.

Scopes: `openid`, `email`, `profile` (no client secret).

## Deploy

```bash
chmod +x infra/aws/deploy-frontend.sh
./infra/aws/deploy-frontend.sh
```

Update `web/.env.production` (`VITE_API_BASE_URL`, etc.) before building when the API is ready.

## Troubleshooting

| Issue | Fix |
|-------|-----|
| `AccessDenied` XML | Use CloudFront URL only; check S3 OAC bucket policy in console |
| Login error | Callback URLs + scopes match `web/src/auth/oidcConfig.ts` |
| Stale UI | Wait for invalidation or hard refresh |