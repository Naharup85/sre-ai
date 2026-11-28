# SRE AI

A Vercel/Render-style deployment and hosting platform powered by GitHub Apps, Paketo Buildpacks (zero-Dockerfile builds), platform-managed Docker & Kubernetes runtimes, and AI-assisted deployment diagnostics.

## Implemented Phases

- **Phase 1**: Project Foundation (pnpm monorepo, Express API, Vite React frontend, PostgreSQL + Drizzle ORM).
- **Phase 2**: Authentication (Email/Password with Argon2id, `httpOnly` JWT cookies via `jose`) + Structured Winston Logging with sensitive-field redaction.
- **Phase 3**: GitHub App Integration & Repository Selection (CSRF-protected installation flow, Octokit, repository listing/search/import).
- **Phase 4**: Automatic Framework & Runtime Detection + Project Creation (Node.js, Python, Java, Go, PHP, Custom + Monorepo `rootDirectory` detection).
- **Phase 5**: Encrypted Project Environment Variables (`AES-256-GCM` at rest, secret masking in UI/API).
- **Phase 6**: Platform-Managed Build & Docker Deployment Engine (Git clone + Paketo `pack build` + container orchestration).
- **Phase 7**: Platform-Managed Kubernetes Deployment Adapter (Namespace, `Secret`, zero-downtime `Deployment` with TCP probes, `ClusterIP` `Service`, and `Ingress`).
- **Phase 8**: Automatic Deployments on Git Push (HMAC-SHA256 GitHub Webhooks with idempotency & monorepo path filtering) + Redeploy & Instant Image Rollback.
- **Phase 9**: AI Deployment Diagnostics & Root Cause Analysis (Gemini / OpenAI / Anthropic RCA on failed deployments with one-click config fix & redeploy).

---

## Prerequisites

- **Node.js** >= 20
- **pnpm** >= 9
- **Docker & Docker Compose**
- **Paketo `pack` CLI** (for building OCI images without a Dockerfile):
  ```bash
  brew install buildpacks/tap/pack
  ```

---

## Getting Started

```bash
# 1. Install dependencies
pnpm install

# 2. Start PostgreSQL container
docker compose up -d

# 3. Create .env file for the API
cp apps/api/.env.example apps/api/.env
# Set JWT_SECRET (min 32 chars), ENCRYPTION_KEY (openssl rand -hex 32),
# GITHUB_WEBHOOK_SECRET, and your GitHub App credentials.

# 4. Run database migrations
pnpm --filter @sre-ai/api db:migrate

# 5. Start development servers
pnpm dev
```

- **Frontend**: http://localhost:5173
- **API**: http://localhost:3000
- **API Health check**: http://localhost:3000/api/v1/health

---

## GitHub App Configuration Guide

1. Go to GitHub **Settings** &rarr; **Developer settings** &rarr; **GitHub Apps** &rarr; **New GitHub App**.
2. General settings:
   - **GitHub App name**: `sre-ai-app` (globally unique)
   - **Homepage URL**: `http://localhost:5173`
   - **Callback URL**: `http://localhost:3000/api/v1/github/callback`
   - **Webhook**:
     - Check **Active** if using auto-deploy on `git push`.
     - **Webhook URL**: `https://<your-api-domain>/api/v1/github/webhooks`
     - **Webhook secret**: Must match `GITHUB_WEBHOOK_SECRET`.
3. **Permissions** (Least Privilege):
   - **Repository permissions**: `Metadata` (**Read-only**), `Contents` (**Read-only**).
   - **Subscribe to events** (for Phase 8): `Push`.
4. **Where can this GitHub App be installed?**: **Any account**.
5. After creating the app:
   - Copy **App ID** &rarr; `GITHUB_APP_ID`
   - Copy **App Slug** &rarr; `GITHUB_APP_SLUG`
   - Click **Generate a private key** and store the `.pem` contents as a single line with `\n` escapes in `GITHUB_APP_PRIVATE_KEY`.

---

## Environment Variables (`apps/api/.env`)

| Variable | Required | Default / Description |
|---|---|---|
| `PORT` | Yes | `3000` |
| `NODE_ENV` | Yes | `development` / `production` / `test` |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `FRONTEND_URL` | Yes | `http://localhost:5173` |
| `JWT_SECRET` | Yes | Minimum 32-character HMAC key |
| `JWT_EXPIRES_IN` | No | `15m` |
| `ENCRYPTION_KEY` | Yes | 32-byte hex (64 chars) or base64 key (`openssl rand -hex 32`) |
| `GITHUB_APP_ID` | Optional in dev | Numeric GitHub App ID |
| `GITHUB_APP_PRIVATE_KEY` | Optional in dev | PEM private key (`\n`-escaped) or base64 PEM |
| `GITHUB_APP_NAME` | No | `sre-ai-app` |
| `GITHUB_APP_SLUG` | No | `sre-ai-app` |
| `GITHUB_CLIENT_ID` | Optional | GitHub App OAuth Client ID |
| `GITHUB_CLIENT_SECRET` | Optional | GitHub App OAuth Client Secret |
| `GITHUB_CALLBACK_URL` | No | `http://localhost:3000/api/v1/github/callback` |
| `GITHUB_WEBHOOK_SECRET` | Required in prod | HMAC-SHA256 secret for `POST /api/v1/github/webhooks` |
| `PLATFORM_BASE_DOMAIN` | No | `localhost` (used for live deployment URLs & K8s Ingress hosts) |
| `PLATFORM_DOCKER_MODE` | No | `local` or `ssh` |
| `PLATFORM_DOCKER_HOST` | When `ssh` | Managed Docker host IP/hostname |
| `PLATFORM_DOCKER_USER` | No | `ubuntu` |
| `PLATFORM_DOCKER_PRIVATE_KEY` | When `ssh` | SSH private key for managed Docker host |
| `PLATFORM_K8S_MODE` | No | `kubeconfig` or `in-cluster` |
| `PLATFORM_KUBECONFIG_PATH` | Optional | Path to managed cluster kubeconfig |
| `PLATFORM_KUBECONFIG_BASE64` | Optional | Base64-encoded managed cluster kubeconfig |
| `CONTAINER_REGISTRY_URL` | No | `ghcr.io` |
| `CONTAINER_REGISTRY_NAMESPACE` | Optional | Registry org/username for Kubernetes image publishing |
| `CONTAINER_REGISTRY_USERNAME` | Optional | Registry username |
| `CONTAINER_REGISTRY_TOKEN` | Optional | Registry auth token |
| `AI_PROVIDER` | No | `gemini` (`gemini` / `openai` / `anthropic`) |
| `AI_API_KEY` | Optional | Enables automatic & manual AI failure diagnostics (`503` if unset) |
| `AI_MODEL` | Optional | Defaults: `gemini-2.5-flash`, `gpt-4o-mini`, `claude-3-5-haiku-latest` |

---

## Security & Architecture Highlights

- **Authentication**: Passwords hashed with **Argon2id**; short-lived `HS256` JWTs stored in `httpOnly` cookies (`credentials: "include"`, never `localStorage`).
- **Encryption at Rest**: Project environment variables are encrypted with **AES-256-GCM** (`src/utils/crypto.ts`). Secret values are masked (`••••••••`) in API responses and UI.
- **Log & Prompt Sanitization**: GitHub installation tokens, SSH keys, kubeconfigs, registry tokens, and decrypted env values are stripped from `deployments.logs` and Winston logs. AI RCA prompts receive only environment variable **key names**, never values.
- **Webhook Security**: `POST /api/v1/github/webhooks` verifies `X-Hub-Signature-256` with `crypto.timingSafeEqual` over the raw request body and enforces delivery idempotency via `X-GitHub-Delivery`.

---

## API Endpoints

### Auth & Health
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | None | API health check |
| `POST` | `/api/v1/auth/register` | Rate limited | Register new user |
| `POST` | `/api/v1/auth/login` | Rate limited | Log in & set `httpOnly` cookie |
| `GET` | `/api/v1/auth/me` | `requireAuth` | Current user profile |
| `POST` | `/api/v1/auth/logout` | None | Clear auth cookie |

### GitHub App, Repositories & Webhooks
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/github/install` | `requireAuth` | Generate GitHub App install URL + CSRF state |
| `GET` | `/api/v1/github/callback` | State Token | Handle GitHub App installation callback |
| `GET` | `/api/v1/github/installation` | `requireAuth` | Current user's GitHub installation |
| `DELETE` | `/api/v1/github/installation` | `requireAuth` | Disconnect GitHub installation |
| `GET` | `/api/v1/github/repositories` | `requireAuth` | List/search accessible repos (`?search=&page=`) |
| `POST` | `/api/v1/github/repositories/select` | `requireAuth` | Import a repository |
| `GET` | `/api/v1/github/repositories/selected` | `requireAuth` | List imported repositories |
| `DELETE` | `/api/v1/github/repositories/:id` | `requireAuth` | Remove imported repository |
| `POST` | `/api/v1/github/webhooks` | HMAC-SHA256 | Receive GitHub `ping`, `installation`, and `push` events |

### Projects, Detection & Environment Variables
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/projects/detect/:repositoryId` | `requireAuth` | Auto-detect runtime/framework (`?rootDirectory=...`) |
| `POST` | `/api/v1/projects` | `requireAuth` | Create configured project |
| `GET` | `/api/v1/projects` | `requireAuth` | List user's projects |
| `GET` | `/api/v1/projects/:id` | `requireAuth` | Get project details |
| `PATCH` | `/api/v1/projects/:id` | `requireAuth` | Update config, `rootDirectory`, `deploymentTarget`, `autoDeploy` |
| `DELETE` | `/api/v1/projects/:id` | `requireAuth` | Delete project |
| `GET` | `/api/v1/projects/:id/env` | `requireAuth` | List env vars (secrets masked) |
| `PUT` | `/api/v1/projects/:id/env` | `requireAuth` | Bulk upsert/replace encrypted env vars |

### Deployments & AI Diagnostics
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/deployments` | `requireAuth` | List all deployments across user's projects |
| `POST` | `/api/v1/deployments/project/:projectId` | `requireAuth` | Trigger Docker or Kubernetes deployment |
| `GET` | `/api/v1/deployments/project/:projectId` | `requireAuth` | List deployment history for a project |
| `GET` | `/api/v1/deployments/:id` | `requireAuth` | Get deployment details, live logs & `aiAnalysis` |
| `POST` | `/api/v1/deployments/:id/redeploy` | `requireAuth` | Full rebuild & redeploy of the same commit |
| `POST` | `/api/v1/deployments/:id/rollback` | `requireAuth` | Instant rollback to an existing built `imageTag` |
| `POST` | `/api/v1/deployments/:id/analyze` | `requireAuth` | Run AI Root Cause Analysis on a deployment |

---

## Testing & Scripts

```bash
pnpm --filter @sre-ai/api test   # Run all 10 API test suites (73 tests)
pnpm typecheck                   # TypeScript checks across api, web, shared
pnpm build                       # Production build for all packages
pnpm lint                        # Lint frontend
```

| Command | Description |
|---|---|
| `pnpm dev` | Start all dev servers concurrently |
| `pnpm build` | Build all packages and applications |
| `pnpm typecheck` | Run TypeScript type checks across the monorepo |
| `pnpm lint` | Lint frontend and backend code |
| `pnpm test` | Run automated test suites |
| `pnpm --filter @sre-ai/api db:generate` | Generate Drizzle migrations |
| `pnpm --filter @sre-ai/api db:migrate` | Run Drizzle migrations against PostgreSQL |
