# Web

Frontend UI for Aussie EcoLens.

Suggested responsibilities:

- Sign up, sign in, sign out, and route protection with AWS Cognito.
- Upload images and videos.
- Search by tags, species, and uploaded query file.
- Display image thumbnails and video URLs.
- Add or remove tags in bulk.
- Delete uploaded files.

Suggested internal folders:

- `src/api/`: API client functions.
- `src/auth/`: Cognito authentication helpers.
- `src/components/`: reusable UI components.
- `src/pages/`: page-level views.
- `src/config/`: frontend environment and endpoint configuration.

## Local Development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Fill `.env.local` with the Cognito User Pool OIDC and API Gateway values before testing login or backend actions.

Required environment variables:

- `VITE_API_BASE_URL`
- `VITE_COGNITO_AUTHORITY`
- `VITE_COGNITO_CLIENT_ID`
- `VITE_COGNITO_REDIRECT_URI`
- `VITE_COGNITO_LOGOUT_URI`

For local development, add these URLs to your Cognito app client callback/sign-out settings:

- Allowed callback URL: `http://localhost:5173`
- Allowed sign-out URL: `http://localhost:5173`

The current API client expects these protected endpoints:

- `POST /uploads`
- `POST /search/tags`
- `POST /search/species`
- `GET /lookup/full-image?thumbnailUrl=...`
- `POST /search/file`
- `POST /tags/bulk`
- `POST /files/delete`
- `POST /notifications/subscribe`

最后api设计完成 打包S3 + CloudFront 部署到AWS，前端先这样
