# Aussie EcoLens — Web Frontend

React + Vite UI for wildlife observation: media upload, search, tagging, and alerts. Authentication uses **embedded Cognito forms** on the same site theme (not Cognito Hosted UI redirect).

## Features

- Sign up, sign in, sign out, and session protection with AWS Cognito
- Upload images and videos
- Search by tags, species, and uploaded query file
- **Popular species word cloud** on the Search panel — click a tag to run a species search
- Display image thumbnails and video URLs
- Add or remove tags in bulk
- Delete uploaded files

## Authentication (custom UI)

The app calls Cognito directly via `@aws-sdk/client-cognito-identity-provider` (`USER_PASSWORD_AUTH`). Users never leave the CloudFront origin for login or registration. Styling reuses the eco theme (`login-card`, green gradient buttons, glassmorphism) from `src/styles.css`.

### Sign up

Collects **email**, **first name**, **last name**, and **password** (with confirm).

Submitted attributes:

| Field | Cognito attribute |
|-------|-------------------|
| Email | `email` (also used as `Username`) |
| First name | `given_name` |
| Last name | `family_name` |
| Full name | `name` (`first + last`) |

After sign-up, the user is sent to **Verify your email** (`ConfirmPage`) to enter the code from Cognito. Copy notes that the message may be in the spam/junk folder.

### Sign in

Email + password on `AuthPage`. If the pool returns `NEW_PASSWORD_REQUIRED` (e.g. temporary password from email), the same page shows **Set your new password** before entering the dashboard.

### Forgot password

From the sign-in view: **Forgot your password?** → `ForgotPasswordPage`

1. Enter email → Cognito sends a reset code  
2. Enter code + new password + confirm → return to sign in  

### Signed-in account (Settings menu)

The top bar shows the **display name** (first + last name from Cognito; falls back to email local-part). A **Settings** button opens a dropdown:

| Menu item | Page / action |
|-----------|----------------|
| Edit profile | `EditProfilePage` — update `given_name` / `family_name` |
| Change password | `ChangePasswordPage` — current + new password |
| Sign out | Clears `sessionStorage` tokens |

Click outside the menu or press `Esc` to close it.

### Session storage

After login, tokens and profile hints are stored in `sessionStorage`:

- `accessToken`, `idToken`, `refreshToken` — API calls use `accessToken` as `Authorization: Bearer …`
- `userEmail`, `userDisplayName`, `userGivenName`, `userFamilyName` — header label and profile forms

### Auth-related source files

```
src/auth/
  cognitoAuth.ts      # SignUp, SignIn, ConfirmSignUp, Forgot/ConfirmForgot, ChangePassword, Get/UpdateUser
  AuthContext.tsx     # App-wide auth state
  userProfile.ts      # Display name from IdToken / Cognito attributes

src/pages/
  AuthPage.tsx           # Sign in / sign up (toggle)
  ConfirmPage.tsx        # Email verification code
  ForgotPasswordPage.tsx # Reset password flow
  EditProfilePage.tsx    # Edit first / last name
  ChangePasswordPage.tsx # Change password while signed in

src/components/
  UserSettingsMenu.tsx   # Settings dropdown in top bar
  PageShell.tsx          # Layout shell with title + settings
  TagWordCloud.tsx       # Popular-species word cloud (Search panel)
```

## Popular species word cloud

The Search panel shows a **Popular species** word cloud above the search forms. It helps users discover common tags without typing JSON or comma-separated species names.

### Behaviour

1. When the user opens the **Search** tool, the UI calls `GET /tags/popular?limit=15` with the access token.
2. Tags are rendered as clickable chips; font size reflects rank (most frequent = largest).
3. Underscores in species names are shown as spaces (e.g. `Vombatus_ursinus` → “Vombatus ursinus”).
4. Clicking a chip fills the species search field, highlights the chip, and runs `POST /search/species` for that tag.
5. While a search or upload is in progress, chips are disabled; the active chip stays highlighted after selection.
6. If the API returns no tags or the request fails, the panel is hidden (no empty placeholder).

### Word cloud source files

```
src/components/TagWordCloud.tsx   # Chip layout, rank-based sizing, colour palette
src/pages/DashboardPage.tsx       # Fetch on Search tab; handleWordCloudSelect()
src/api/client.ts                 # getPopularTags(token, limit?)
src/api/types.ts                  # PopularTag { tag, count }
src/styles.css                    # .tag-word-cloud-* panel and chip styles
```

### API client

```typescript
import { getPopularTags } from "./api/client";

const tags = await getPopularTags(accessToken, 15);
// [{ tag: "Vombatus_ursinus", count: 12 }, ...]
```

No extra npm dependencies — the cloud is built from styled `<button>` chips, not a third-party word-cloud library.

## Project layout

- `src/api/` — API client (`Bearer` token on protected routes)
- `src/auth/` — Cognito helpers and React context
- `src/components/` — Reusable UI
- `src/pages/` — Full-page views (auth + dashboard)
- `src/config/` — Environment (`env.ts`)

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Fill `.env.local` before testing login or API calls.

### Required environment variables

| Variable | Purpose |
|----------|---------|
| `VITE_API_BASE_URL` | API Gateway base URL |
| `VITE_COGNITO_AUTHORITY` | Issuer URL, e.g. `https://cognito-idp.<region>.amazonaws.com/<poolId>` |
| `VITE_COGNITO_CLIENT_ID` | User pool app client ID |

Optional: `VITE_COGNITO_REGION` (if omitted, parsed from `VITE_COGNITO_AUTHORITY`).

Production values live in `.env.production` (used by `npm run build`).

## Upload preprocessing (browser)

Before calling `POST /uploads`, the UI prepares large media in the browser (`src/utils/prepareUpload.ts`):

- Images over `IMAGE_COMPRESS_ABOVE_BYTES` are auto-compressed to fit `MAX_UPLOAD_BYTES`.
- Videos are re-encoded as H.264/AAC MP4 and **only trimmed when longer than 8 seconds** (then trimmed to 8 seconds).

### Cognito app client (console)

For this frontend to work:

1. Enable **ALLOW_USER_PASSWORD_AUTH** on the app client  
2. Allow **user sign-up** if registration is used  
3. Attribute permissions: **Write** for `email`, `given_name`, `family_name` (and `name` if required)  
4. Enable **email** verification and password recovery as required by your user pool  

Do **not** rely on Hosted UI OAuth redirect for this app; callback URLs are not part of the sign-in flow.

## Production deploy

From the repo root:

```bash
chmod +x infra/aws/deploy-frontend.sh
./infra/aws/deploy-frontend.sh
```

Builds with `.env.production`, syncs to S3, invalidates CloudFront. See `infra/aws/FRONTEND_DEPLOY.md` for bucket and distribution details.

## API endpoints (authenticated)

The client sends `Authorization: Bearer <accessToken>`:

- `POST /uploads`
- `GET /tags/popular?limit=15`
- `POST /search/tags`
- `POST /search/species`
- `GET /lookup/full-image?thumbnailUrl=...`
- `POST /search/file`
- `POST /tags/bulk`
- `POST /files/delete`
- `POST /notifications/subscribe`
