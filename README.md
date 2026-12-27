# Twiggy Genie

Twiggy Genie is an AI-assisted food discovery and ordering application. Customers can find restaurants and dishes in their city, filter recommendations using dietary and allergen profiles, manage a cart, preview an order, and track its status. The admin panel provides management screens for restaurants, dishes, orders, and users.

## Problem and approach

Finding a meal is not only a search problem: dietary needs, allergens, budget, delivery timing, and the details of an order all matter. Twiggy Genie combines a React customer interface with an Express API, MongoDB-backed commerce rules, and a Gemini-powered assistant that calls user-scoped MCP tools. The server—not the model—enforces the profile, cart, budget, and order rules.

## Implemented features

- User registration with server-side input validation, bcrypt password hashing, email OTP verification, OTP expiry and resend controls.
- JWT access and rotating, single-use refresh tokens. Unverified or inactive users are rejected by authenticated routes.
- Customer profiles with city, dietary preference, allergens, and optional budget.
- Restaurant search and menus with server-enforced dietary/allergen filtering, restaurant hours, ETA estimates, and budget checks.
- Per-user carts, order previews, expiring one-use confirmations, order placement, order history, and cancellation before preparation.
- Gemini chat using MCP tools for restaurant, menu, cart, and order operations.
- Admin panel for dashboard metrics and restaurant, dish, order, and user management. Only `SUPER_ADMIN` can change roles or account activation.
- An order worker that advances eligible order statuses. This is a simulated progression, not a connection to a restaurant or courier network.
- Dataset seeding from `dataset/restaurants.json` and `dataset/dishes.json`.

Payments, live courier dispatch, push notifications, and a production SMS channel are not implemented.

## Technology

- Frontend: React 19, TypeScript, Vite, `lucide-react`, React Markdown.
- Backend: Node.js, TypeScript, Express 4, Zod.
- Data: MongoDB via Mongoose.
- Authentication: `jose` JWTs and `bcryptjs`.
- Email: Nodemailer over configured SMTP.
- AI and tools: Gemini `generateContent` API and the Model Context Protocol TypeScript SDK with Streamable HTTP transport.
- Tests: Vitest and Supertest.

## Architecture

The customer and admin UI call the REST API. The chat API calls Gemini and connects to the independently hosted MCP endpoint using the user's bearer token. The MCP server builds tools bound to the authenticated user and invokes the same commerce service and MongoDB repository used by the REST API.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the diagram, route list, data model, ordering flow, security details, and limitations.
## MCP Tools

The application exposes these authenticated MCP tools:

1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

All tools operate using the authenticated user's identity and enforce server-side authorization and commerce rules.
## Local setup

### Prerequisites

- Node.js 22.12 or newer (the configured Vitest version requires Node 22.12+).
- npm.
- A reachable MongoDB deployment.
- Gemini API access for the chat route.
- SMTP credentials or a Resend API key and verified sender domain for registration verification emails.

Install root/backend and frontend dependencies:

```sh
npm install
cd frontend
npm install
cd ..
```

### Environment configuration

The backend environment template is [.env.example](./.env.example). Fill in the values for your environment, but do not commit `.env` or credentials. The application reads `process.env`; it does not load `.env` files itself. Set variables in your shell, process manager, or deployment provider.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | API, MCP server, worker, seed/admin scripts | MongoDB connection string |
| `JWT_SECRET` | API and MCP server | JWT signing key; at least 32 characters |
| `PORT` | API; MCP server if set | API port (default `4000`). The MCP server also gives `PORT` precedence over `MCP_PORT`. |
| `MCP_PORT` | MCP server | MCP port when `PORT` is not set (default `4001`) |
| `GEMINI_API_KEY` | API chat route and standalone chat script | Gemini API key; required when the API mounts chat routes |
| `GEMINI_MODEL` | Gemini integration | Model name; defaults to `gemini-3.8-flash` |
| `MCP_URL` | API chat route and standalone chat script | MCP endpoint; defaults to `http://localhost:4001/mcp` |
| `EMAIL_PROVIDER` | API | `smtp` (default) or `resend` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | API when `EMAIL_PROVIDER=smtp` | SMTP server, transport security, and credentials |
| `RESEND_API_KEY` | API when `EMAIL_PROVIDER=resend` | Resend API key; sent over HTTPS |
| `EMAIL_FROM` | API | Sender address; must be authorized by the selected provider |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | `npm run make-admin` | Credentials used to create/update the initial `SUPER_ADMIN` |
| `VITE_API_URL` | Frontend build/runtime | Optional API base URL. It is not in `.env.example`; an empty value uses relative `/api/v1` URLs. |

For Gmail SMTP, set `EMAIL_PROVIDER=smtp`, use `smtp.gmail.com`, port `587`, `SMTP_SECURE=false`, a full Gmail address for `SMTP_USER`, and a Google App Password for `SMTP_PASS`. The sender must be that account or a provider-authorized alias. Port `465` uses `SMTP_SECURE=true`.

For a host that blocks SMTP egress (including [Render Free web services](https://render.com/docs/free#other-limitations)), use the Resend HTTPS API instead: set `EMAIL_PROVIDER=resend`, configure `RESEND_API_KEY`, and set `EMAIL_FROM` to an address on a domain verified with Resend. SMTP variables are not used in this mode.

### Run the API, MCP server, and frontend

Run the API from the repository root:

```sh
npm run start
```

Run the MCP server in a second terminal. It listens on `PORT` if that variable is set; otherwise it uses `MCP_PORT`. If the API terminal has `PORT=4000`, set the MCP terminal's `PORT=4001` to avoid a port collision:

```sh
npm run start:mcp
```

Run the frontend in a third terminal:

```sh
cd frontend
npm run dev
```

Vite serves the frontend on its development server and proxies `/api` to `http://localhost:4000`. For a separate deployed API, set `VITE_API_URL` to its base URL and ensure that API allows the frontend origin through CORS.

Optional order-status worker:

```sh
npm run start:worker
```

The worker uses `MONGODB_URI` and optional `STEP_SECONDS` (default `60`). It polls every five seconds and advances eligible statuses; it does not contact a restaurant or delivery provider.

Seed the MongoDB restaurant and dish data:

```sh
npm run seed
```

### Admin setup

Set `MONGODB_URI`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in the environment, then run:

```sh
npm run make-admin
```

The script creates or updates that account as an active, email-verified `SUPER_ADMIN`. Its password must be at least 12 characters, include uppercase and lowercase letters, a number, and a special character, and fit within bcrypt's 72-byte limit. Use your own secrets in your environment; do not place real credentials in documentation or source control.

## Login and demo access

There is no hard-coded demo account. To try the customer flow, register with an email address you control, retrieve the emailed code, verify it, and then sign in.

To create an administrator for a local or staging database, use placeholders such as:

```text
ADMIN_EMAIL=<your-admin-email>
ADMIN_PASSWORD=<your-strong-admin-password>
```

Run `npm run make-admin`, then sign in with the same values. Do not use these placeholder strings as credentials.

## API surface

All REST routes below use `/api/v1` unless otherwise noted. Protected routes require a bearer access token.

| Group | Routes |
| --- | --- |
| Health/evaluation | `GET /health`; `POST /api/eval/token` (evaluation helper) |
| Authentication | `POST /auth/register`, `/auth/login`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/refresh`, `/auth/logout`; `GET /auth/me` |
| Profile | `GET /users/me`; `PATCH /users/me` |
| Restaurants and menu | `GET /restaurants`; `GET /restaurants/:id/menu` |
| Cart | `GET /cart`; `POST /cart/items`; `PATCH /cart/items/:id`; `DELETE /cart/items/:id`; `DELETE /cart` |
| Customer orders | `POST /orders/preview`; `POST /orders`; `GET /orders`; `GET /orders/:id`; `POST /orders/:id/cancel` |
| Chat | `POST /api/v1/chat`; `POST /api/v1/chat/confirm` |
| Admin | `/api/v1/admin/dashboard`, `/restaurants`, `/dishes`, `/orders`, and `/users`; write operations use the route-specific `POST`, `PATCH`, or `DELETE` methods implemented by the server. |
| MCP | Authenticated `POST /mcp` on the MCP server |

For the exact admin route methods and request schemas, see `src/admin-routes.ts` and `src/routes.ts`.

## Run checks

From the repository root:

```sh
npm run typecheck
npm test
```

The frontend has its own scripts:

```sh
cd frontend
npm run build
npm run lint
```

The backend Vitest suite imports chat routes, which require `GEMINI_API_KEY` to be present at test startup. Most tests use fakes and do not call Gemini or live SMTP. The SMTP tests use a mocked transport.

## Current status and limitations

- **Implemented:** customer registration/login, email verification, profile-aware food search, cart, order preview/placement/history/cancellation, AI chat, MCP tools, admin management, and seeded data.
- **Email delivery:** SMTP and Resend HTTPS API delivery are supported. SMTP failures are logged with redacted diagnostics; Resend failures log only safe status diagnostics. Actual delivery depends on provider credentials and sender authorization. Production has returned `EMAIL_DELIVERY_FAILED` (HTTP 503) with an SMTP connection timeout; successful delivery is not confirmed until configured and tested in the deployment. If deployed on Render Free, use Resend because that plan blocks outbound SMTP ports. Failed registrations remain unverified and can use the resend flow.
- **Deployment configuration:** the repository has no Render blueprint or configured backend service URL. The API defaults to port `4000`; the MCP server defaults to `4001`.
- **Frontend origin:** the API CORS allowlist currently contains `https://twiggy-genie-navy-one.vercel.app` and `http://localhost:5173`. Other production domains need corresponding server configuration.
- **Order progression:** the worker simulates status advancement; there is no real fulfillment integration.
- **Chat state:** active agent sessions are held in process memory and expire after 30 minutes of inactivity.
- **Evaluation endpoint:** `POST /api/eval/token` creates a verified `USER` token from submitted profile data. Treat this as an evaluation helper and restrict or disable it if it is not intended for a public production deployment.
- **Logging:** the agent currently logs user prompts and tool arguments/results. Protect and limit access to production logs; review/redact these debug logs before handling sensitive conversations at scale.
- **Browser token storage:** the frontend stores access and refresh tokens in `localStorage`, which makes them accessible to JavaScript running on the page.

## AI usage log

The chat route creates an agent using the configured Gemini model (default `gemini-3.8-flash`). It sends conversation history, a fixed food-ordering system instruction, and available MCP function declarations to Gemini's `generateContent` endpoint. The agent uses MCP tools for current restaurant, dish, cart, and order data instead of treating model knowledge as authoritative. The model is not offered the `place_order` tool during normal chat turns; the agent's confirmation operation calls it only after an explicit confirmation. The server revalidates cart, price, budget, and order confirmation before placement.

## Project and deployment links

- Source repository: [rishabh-garg001/twiggy-genie](https://github.com/rishabh-garg001/twiggy-genie)
- Frontend origin currently allowed by the API: [twiggy-genie-navy-one.vercel.app](https://twiggy-genie-navy-one.vercel.app)
- Backend deployment URL: not present in repository configuration. Set `VITE_API_URL` to the actual API URL when deploying the frontend separately, and update the API CORS allowlist for that frontend origin.
