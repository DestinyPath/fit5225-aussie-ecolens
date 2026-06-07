# Frontend deploy (S3 + CloudFront)

## Resources

| Item | Value |
|------|--------|
| Region | `ap-southeast-2` |
| S3 bucket | `frontend-aussie-ecolens-2026-237422644215-ap-southeast-2-an` |
| CloudFront | `https://d2oxs37g6f6g0h.cloudfront.net` |
| Distribution ID | `E1AMP1MT8Z9HP4` |

## Cognito (app client `679c0i5eio6g65t6cib5eof5e9`)

The web app uses **embedded sign-in/sign-up** (`USER_PASSWORD_AUTH`), not Hosted UI OAuth redirects. In the app client:

- Enable **ALLOW_USER_PASSWORD_AUTH**
- Allow sign-up if registration is used
- Ensure writable attributes include `email` and `name` (see attribute permissions)

## Deploy

```bash
chmod +x infra/aws/deploy-frontend.sh
./infra/aws/deploy-frontend.sh
```

Update `web/.env.production` (`VITE_API_BASE_URL`, etc.) before building when the API is ready.

## Troubleshooting

| Issue | Fix |
|-------|-----|
| `Unable to locate credentials` (CLI) | Create IAM access key → `aws configure --profile ecolens` → `AWS_PROFILE=ecolens ./infra/aws/deploy-frontend.sh` |
| S3 console: cannot list buckets | Team policy needs `s3:ListAllMyBuckets` (see `infra/aws/iam/EcoLens-Team-Developer.json`); re-login after policy update |
| `AccessDenied` XML | Use CloudFront URL only; check S3 OAC bucket policy in console |
| Login error | App client has `USER_PASSWORD_AUTH`; check `VITE_COGNITO_CLIENT_ID` / authority in `.env.production` |
| Stale UI | Wait for invalidation or hard refresh |