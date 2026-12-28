# Twiggy Genie Architecture

This document describes the currently implemented application, not planned integrations. Setup and package scripts are documented in [README.md](./README.md).

## System diagram

```mermaid
flowchart LR
    Browser["React + TypeScript<br/>Vite frontend"]
    API["Express REST API<br/>:4000"]
    Gemini["Gemini generateContent API"]
    MCPClient["MCP client<br/>in chat API"]
    MCP["Streamable HTTP MCP server<br/>:4001/mcp"]
    Commerce["Commerce and order domain"]
    Mongo[("MongoDB")]
    Email["SMTP or Brevo Transactional Email API"]
    Worker["Order status worker"]

    Browser -->|"REST /api/v1<br/>Bearer JWT"| API
    API --> Commerce
    API -->|"Chat prompt + tool declarations"| Gemini
    API --> MCPClient
    MCPClient -->|"POST /mcp<br/>same user JWT"| MCP
    MCP --> Commerce
    Commerce --> Mongo
    API -->|"OTP email"| Email
    Worker --> Mongo
```

The API and MCP server are separate Node processes. The API's chat route creates an MCP client using `MCP_URL`. Each MCP request is authenticated against MongoDB and constructs tools bound to that request's user. Both interfaces use the same commerce domain and Mongo repositories.

## Component responsibilities

### Frontend

`frontend/src/App.tsx` implements customer registration/login, email verification, profile-aware chat, restaurant/menu browsing, cart, checkout preview, and order history. `frontend/src/AdminPanel.tsx` provides admin data management. `frontend/src/Toast.tsx` and `ToastContext.ts` provide notifications. The Vite development proxy forwards `/api` requests to `http://localhost:4000`.

The frontend sends API requests to `${VITE_API_URL}/api/v1` when `VITE_API_URL` is set, or to relative `/api/v1` otherwise. Tokens are currently stored in browser `localStorage`.

### REST API

`src/server.ts` connects MongoDB and starts the Express app. The app mounts:

- General REST routes at `/api/v1`.
- Gemini chat routes at `/api/v1/chat`.
- Admin routes at `/api/v1/admin`.
- `GET /health`.
- `POST /api/eval/token`, an evaluation helper.

The API handles account lifecycle, profile and commerce endpoints, Gemini orchestration, and email verification. Zod schemas validate request bodies and query parameters. `authenticateUser` validates the JWT and then reloads the user; role and account status are taken from MongoDB rather than trusted from token input.

### MCP server

`src/mcp-server.ts` starts an authenticated Streamable HTTP MCP server at `/mcp`. By default it listens on `MCP_PORT` (`4001`), unless `PORT` is set, in which case `PORT` takes precedence. `src/mcp.ts` creates a server for each request and derives the current user from the bearer token. User identity is not a tool argument.

The tools registered in `src/mcp.ts` are:

1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

The chat agent filters `place_order` from the tools offered to Gemini during normal turns. The agent's explicit confirmation path may call it after confirmation.

### MongoDB and worker

Mongoose models persist user, restaurant, dish, cart, confirmation, order, refresh-token, email-verification, and auth-rate-limit data. The optional worker runs `advanceOrders` periodically; it is a local status simulator, not an external order-management or courier integration.

## Authentication and email verification

1. `POST /api/v1/auth/register` validates name, email, password complexity, and profile fields. Passwords are hashed with bcrypt.
2. A new `User` is created with `emailVerified: false`. A cryptographically generated six-digit code is HMAC-hashed with `JWT_SECRET` and stored in `EmailVerification` with a five-minute expiry.
3. The configured email provider sends the code through SMTP (`EMAIL_PROVIDER=smtp`, the default) or Brevo's Transactional Email HTTPS API (`EMAIL_PROVIDER=brevo`). Brevo receives the sender name `Twiggy Genie` and the sender email from `EMAIL_FROM`. The API response does not contain the code. Failures return the generic `EMAIL_DELIVERY_FAILED` response; the pending account remains unverified and can use the resend endpoint.
4. `POST /api/v1/auth/verify-email` validates the code, expiry, and attempt count, marks the user verified, and deletes the verification record.
5. `POST /api/v1/auth/login` checks bcrypt credentials and requires an active, verified account before issuing JWT access and refresh tokens.
6. Authenticated routes verify the JWT, reload the user, and reject users who are inactive or unverified. Refresh tokens are stored as hashes and consumed once when refreshed.

Registration, login, OTP verification/resend, and refresh endpoints have IP rate limits stored in MongoDB. Verification codes also have an attempt ceiling and a resend cooldown.

### Authentication endpoints

All paths are prefixed by `/api/v1`:

- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/verify-email`
- `POST /auth/resend-verification`
- `POST /auth/refresh`
- `POST /auth/logout`
- `GET /auth/me`

## RBAC

Roles are `USER`, `ADMIN`, and `SUPER_ADMIN`.

- `USER` accesses authenticated customer/profile, restaurant, cart, chat, and own-order routes.
- `ADMIN` and `SUPER_ADMIN` can access the admin router.
- Only `SUPER_ADMIN` can change another user's role or active status.
- Role and `isActive` values are loaded from MongoDB during authentication and cannot be assigned through registration or profile updates.
- `npm run make-admin` creates or updates the configured admin as an active, verified `SUPER_ADMIN`.

## MongoDB data model

The following are Mongoose model names; Mongoose maps them to its default pluralized collections.

| Model | Stored data | Relationships |
| --- | --- | --- |
| `User` | Name, unique email, password hash, role, active/verified flags, dietary profile, city, optional budget | Parent for user-owned cart, orders, refresh tokens, and verification record |
| `Restaurant` | Name, city, cuisine, location, rating, hours, open status, price band | Referenced by `Dish`, `Cart`, and `Order` by restaurant ID |
| `Dish` | Restaurant ID, name, diet, allergen and spice data, price, prep time, availability | `restaurantId` references `Restaurant` |
| `Cart` | Restaurant ID, version, embedded dish IDs and quantities | Cart document `_id` is the user ID |
| `OrderConfirmation` | Hashed confirmation ID, user ID, cart version, total, expiry, used flag | References user by ID; pins an order preview to the cart version |
| `Order` | User/restaurant IDs, total, status, embedded line items and status history | References user and restaurant by IDs |
| `RefreshToken` | Hashed refresh token, user ID, expiry | References user; TTL cleanup uses `purgeAt` |
| `EmailVerification` | Email key, user ID, OTP HMAC, expiry, resend time, attempts | References pending user; TTL cleanup uses `purgeAt` |
| `AuthRateLimit` | Hashed rate-limit key, count, window reset time | Independent of user documents; TTL cleanup uses `purgeAt` |

Cart line items, order line items, and order history are embedded rather than normalized into separate collections. Restaurant and dish data can be initialized from the JSON dataset with `npm run seed`; the seed uses `$setOnInsert` so rerunning it does not overwrite admin edits.

## Ordering and tracking flow

1. Restaurant and menu queries read MongoDB and apply open-hours, city, diet, allergen, price, rating, and ETA rules.
2. Cart writes are per-user and use a version to detect conflicting updates. The server enforces saved and requested spending limits, including the fixed ₹40 delivery fee.
3. `POST /api/v1/orders/preview` validates and prices the cart, then persists a random confirmation ID as a hash. The confirmation expires after five minutes and is bound to the user and cart version.
4. `POST /api/v1/orders` rechecks the current cart, prices, and confirmation. It requires an additional explicit flag for totals above ₹2,000. The Mongo repository transaction consumes the confirmation, clears the matching cart version, and creates the order.
5. Users can view their own order history, track an order, and cancel before preparation begins. The worker advances status through `PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, and `DELIVERED`; cancellation is allowed only before preparation.

## Gemini integration

`src/agent.ts` calls the Gemini REST `generateContent` endpoint using `GEMINI_API_KEY` and `GEMINI_MODEL` (default `gemini-3.8-flash`). The request includes the conversation, a food-ordering system prompt, and MCP function declarations. The agent allows up to eight model/tool steps per message.

The system prompt directs the model to use tools for live commerce facts, respect profile/budget/allergen checks, show a preview, and not claim success without a tool result. The model is not offered `place_order` during ordinary turns; explicit confirmation is handled separately. The server revalidates order constraints and does not rely on the model for enforcement.

The current Gemini integration logs prompts, tool arguments, and tool results in `src/agent.ts`; production log access should be limited and these debug logs reviewed or redacted before handling sensitive conversations.

## REST route inventory

| Prefix | Routes |
| --- | --- |
| `/api/v1` | Authentication and profile routes listed above; `GET /restaurants`; `GET /restaurants/:id/menu`; cart `GET /cart`, `POST /cart/items`, `PATCH /cart/items/:id`, `DELETE /cart/items/:id`, `DELETE /cart`; customer orders `POST /orders/preview`, `POST /orders`, `GET /orders`, `GET /orders/:id`, `POST /orders/:id/cancel` |
| `/api/v1/chat` | `POST /` and `POST /confirm` |
| `/api/v1/admin` | `GET /dashboard`; restaurant and dish list/create/update/delete routes; `GET /orders`, `PATCH /orders/:id/status`; `GET /users`, `PATCH /users/:id/role`, `PATCH /users/:id/active` |
| `/mcp` | Authenticated Streamable HTTP MCP `POST` |

See `src/routes.ts` and `src/admin-routes.ts` for the exact admin paths and accepted methods.

## Security considerations

- JWTs use HS256 and require a signing secret of at least 32 characters. Access tokens expire after 15 minutes; refresh tokens are random, stored hashed, and single-use.
- Passwords use bcrypt. Email verification stores an HMAC of the OTP, not the OTP itself; codes expire, are attempt-limited, and are invalidated on verification.
- Email delivery errors are translated to a generic API response. SMTP and Brevo diagnostics redact credentials, email addresses, and six-digit codes; Brevo HTTP failures record the status and sanitized provider error details. Provider credentials stay in environment variables.
- Zod validates backend input; registration and login reject client-supplied roles. Authorization checks run server-side.
- User-owned cart/order operations scope reads and writes by authenticated user ID. The order confirmation is hashed, time-limited, one-use, and bound to a cart version.
- API CORS currently allows only `https://twiggy-genie-navy-one.vercel.app` and `http://localhost:5173`; other domains require a deliberate allowlist update.
- The frontend currently stores bearer and refresh tokens in `localStorage`; an XSS vulnerability could expose them.
- The unauthenticated `POST /api/eval/token` endpoint creates verified evaluation users and tokens. Restrict or remove it if not intended for production.
- Gemini agent debug logs include user input and tool data. Do not treat logs as a safe place for personal or sensitive data.

## Trade-offs and known limitations

- Chat sessions are kept in a process-local `Map` and expire after 30 minutes of inactivity. They are not shared across multiple API instances and do not survive restarts.
- The order worker simulates state changes; it is not real fulfillment or live location tracking.
- Email delivery depends on correct provider configuration, authentication, and sender authorization. Delivery is not verified by mocked tests. Hosts that block SMTP egress can use Brevo's HTTPS API with `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, and an authorized `EMAIL_FROM` address.
- There is no backend deployment URL or Render deployment manifest in the repository. The only configured production frontend origin is the Vercel URL in the API CORS allowlist.
- `PORT` takes precedence over `MCP_PORT` in `src/mcp-server.ts`; when running API and MCP processes from one environment, assign them different ports explicitly.
- The in-repository CORS allowlist is static rather than environment-driven.
