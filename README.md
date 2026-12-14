# FixNear

A local home-services marketplace that connects customers with nearby plumbers, electricians, carpenters and other professionals.

This README describes the code in this repository. Gaps and partially implemented features are listed under [Known Limitations](#known-limitations) and in [DOCUMENTATION_AUDIT.md](DOCUMENTATION_AUDIT.md).

## Contents

[Overview](#project-overview) · [Features](#key-features) · [Stack](#technology-stack) · [Architecture](#system-architecture) · [Workflow](#project-workflow) · [Search](#nearby-provider-search) · [Chat and Tracking](#live-chat-and-tracking) · [Security](#authentication-and-security) · [Payments](#payment-and-invoice) · [AI Support](#ai-customer-support) · [Structure](#project-structure) · [Database](#database-design) · [API](#api-documentation) · [Installation](#installation) · [Environment](#environment-variables) · [Deployment](#deployment) · [Testing](#testing) · [Limitations](#known-limitations) · [Contributors](#contributors)

## Project Overview

FixNear is a web application with a React single-page frontend and a Node.js/Express backend backed by MongoDB. Customers find providers near a location, compare distance and listed prices, book a time window, chat, follow the provider's shared GPS position, approve an itemised final price and pay. Providers publish services, manage availability, handle requests, share location and review earnings.

There are two account roles: `customer` and `provider`. There is no admin role or admin interface. A few privileged API actions are granted to specific user IDs through `PAYMENT_VERIFIER_USER_IDS`.

## Problem Statement

Finding a reliable nearby home-service professional often relies on word of mouth, with little visibility into distance, price or job progress.

## Objectives

- Make discovery of nearby home-service providers faster.
- Show distance and listed prices before booking.
- Track a booking from request to completion.
- Require customer approval of the final price before payment.
- Keep location sharing under the provider's consent.

## Key Features

### Customer

| Feature | Notes |
|---|---|
| Registration and login | Email OTP; phone OTP when `PHONE_VERIFICATION_MODE=required` |
| Profile | Name, address and coordinates, password change, verified phone change |
| Discovery | Category selection, nearby search, radius, price sort and maximum price |
| Provider profile | Active services, starting prices, distance |
| Saved professionals | Save and remove providers |
| Booking | Date, time window, address, coordinates, problem description, emergency flag |
| Booking management | Status view, cancellation with reason, reschedule request |
| Chat | One conversation per booking |
| Live tracking | Leaflet map with provider position and road route |
| Final price | Accept or request revision |
| Payment | Cash, manual UPI, Razorpay (test mode only) |
| Invoice | PDF download |
| Support | AI assistant (optional) and support tickets |
| Reviews and ratings | **Not implemented.** `rating` fields exist, but no review model or endpoint does |

### Service Provider

| Feature | Notes |
|---|---|
| Registration and profile | Category, hourly rate, experience, bio |
| Services | Create, list and deactivate listings with a starting price and service area (update is available in the API) |
| Availability | On/off toggle; no calendar |
| Requests | Accept, or reject with a reason; respond to reschedule requests |
| Job progress | `accepted` → `provider_on_the_way` → `in_progress` → `completed` |
| Location sharing | Consent-based browser GPS, arrival confirmation within a radius |
| Final price | Labour, material, additional charge and discount, versioned |
| Earnings | Gross, commission, net, settlement status |

## Technology Stack

Versions are those resolved in the lock files.

| Technology | Purpose in FixNear | Actual implementation status |
|---|---|---|
| React 19 | UI | Used |
| JavaScript (JSX, CommonJS on server) | Language | Used. No TypeScript source; `@types/*` packages are dev dependencies only |
| Vite 8 | Dev server and build | Used |
| React Router 7 | Client routing | Used |
| React Context | Auth, socket, notifications, saved professionals | Used |
| Axios | HTTP client | Used |
| Tailwind CSS 4, custom CSS | Styling | Used |
| lucide-react | Icons | Used |
| oxlint | Linting | Configured |
| Node.js, Express 4 | REST API | Used |
| MongoDB, Mongoose 8 | Database and ODM | Used. Atlas is a hosting choice set through `MONGO_URI` |
| `2dsphere` index, `$geoNear` | Nearby search | Used |
| Socket.IO 4 | Real-time events | Used |
| Browser Geolocation API | Location capture and tracking | Used (`getCurrentPosition`, `watchPosition`) |
| Leaflet, OpenStreetMap tiles | Maps | Used |
| Nominatim | Geocoding and place search, proxied by the backend | Used |
| OSRM | Road route on the tracking map, called from the browser | Used; defaults to the public demo server |
| JSON Web Tokens | Authentication | Used |
| bcryptjs | Password hashing | Used |
| Nodemailer + Brevo SMTP | Email | Implemented; selected with `EMAIL_PROVIDER=brevo_smtp` |
| Resend (HTTP API) | Alternative email provider | Implemented; the default when `EMAIL_PROVIDER` is unset |
| MSG91, Twilio | SMS OTP | Implemented in code; active only if configured |
| Groq / OpenAI-compatible API | AI support | Implemented; disabled by default; live operation not verified |
| Razorpay | Online payment | Test mode only; live keys are rejected |
| Manual UPI, Cash | Offline payment | Implemented with manual confirmation |
| PDFKit, Noto Sans | Invoice PDF | Used |
| Vercel | Frontend hosting | `client/vercel.json` provides the SPA rewrite |
| Render | Backend hosting | Referenced in `server/.env.example`; no Render config file |

## System Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA]
    Geo[Geolocation API]
    Map[Leaflet]
  end
  subgraph Backend[Node.js server]
    API[Express REST API]
    IO[Socket.IO]
    SVC[Services]
  end
  DB[(MongoDB)]
  UI -->|HTTPS JSON, Bearer JWT| API
  UI <-->|WebSocket or polling, JWT handshake| IO
  Geo --> UI
  UI --> Map
  Map -->|tiles| OSM[OpenStreetMap]
  UI -->|route request| OSRM[OSRM]
  UI -->|checkout script| RZP[Razorpay]
  API --> SVC
  API --> DB
  IO --> DB
  SVC --> DB
  SVC --> NOM[Nominatim]
  SVC --> MAIL[Brevo SMTP or Resend]
  SVC --> SMS[MSG91 or Twilio]
  SVC --> AI[AI provider]
  SVC <--> RZP
```

### Frontend

- `main.jsx` renders `App.jsx`, which nests `AuthProvider`, `SocketProvider`, `SavedProfessionalsProvider` and `NotificationProvider` inside the router.
- Routes: `/`, `/login`, `/register`, `/customer` (sections chosen with `?section=`), `/customer/services` (redirect) and `/provider` (tabs).
- `ProtectedRoute` enforces the role on the client. The server enforces it independently.
- `services/api.js` is a shared Axios instance. It attaches the token, retries failed GET requests up to 5 times on network errors and 500/502/503/504, and clears the stored session on 401.

### Backend

Requests pass through CORS, body parsing, a database-readiness gate (503 if MongoDB is disconnected; `/api/health` and `/api/location` are exempt), a route with optional rate limit and `protect`/`authorize`, a controller, then services and models, with a central error handler.

At startup the server validates OTP, payment, Razorpay, arrival-radius and commission settings, connects to MongoDB, migrates notification indexes, builds indexes and, only for a local database outside production, seeds demo users.

### Communication

REST handles commands and reads. Socket.IO pushes notifications, booking updates, chat messages and location. Each socket joins a private `user_<id>` room, and most events are sent there.

## Project Workflow

### Booking statuses

`pending`, `accepted`, `rejected`, `provider_on_the_way`, `in_progress`, `completed`, `cancelled`

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> accepted: provider
  pending --> rejected: provider, reason required
  accepted --> provider_on_the_way: provider
  provider_on_the_way --> in_progress: provider
  in_progress --> completed: provider
  pending --> cancelled: either party
  accepted --> cancelled: either party
  provider_on_the_way --> cancelled: either party
  in_progress --> cancelled: either party
  completed --> [*]
  rejected --> [*]
  cancelled --> [*]
```

Transitions use a conditional update on the previous status, so only one of two concurrent changes succeeds. Cancellation requires a reason of 3–500 characters. Arrival confirmation is stored separately (`arrivalConfirmedAt`) and is not required to start work.

### Booking sequence

```mermaid
sequenceDiagram
  actor C as Customer
  participant UI as BookingModal
  participant API as bookingController
  participant DB as MongoDB
  participant IO as Socket.IO
  actor P as Provider
  C->>UI: Choose provider, service, date, slot
  UI->>API: POST /api/bookings
  API->>API: Check role, provider availability, address, coordinates, slot, description
  API->>DB: Create Booking (pending) with price snapshot
  API->>DB: Create Notification
  API->>IO: notification:new, new_booking_request
  IO-->>P: Request shown
  API-->>UI: 201 booking
  P->>API: PATCH /api/bookings/:id/status
  API->>DB: Conditional status update and history
  API->>IO: notification:new, booking_status_updated
  IO-->>C: Status update
  P->>API: PATCH status (on the way, in progress, completed)
  P->>API: POST /api/bookings/:id/price-proposals
  C->>API: PATCH .../price-proposals/:version/accept
  API->>DB: Lock acceptedPrice
  C->>API: Select or perform payment
  API->>DB: Payment record
  Note over API,DB: Once paid, an earning with commission is recorded
  Note over API,DB: Invoice is automatic for Razorpay, on request for cash and UPI
```

Booking emails are sent in the background only when `EMAIL_PROVIDER=brevo_smtp`.

## Nearby Provider Search

### Location capture and storage

1. The browser calls `navigator.geolocation.getCurrentPosition`, or the user picks a place from Nominatim search results.
2. Coordinates travel as `lng` and `lat` query parameters.
3. `User.location` holds a GeoJSON-style `Point` with `coordinates: [longitude, latitude]`.
4. The index is `userSchema.index({ 'location.coordinates': '2dsphere' })`.

### Query

`getNearbyProviders` in `server/src/controllers/providerController.js`:

1. `Service.distinct('provider', ...)` finds providers with an active service matching the category and `maxServicePrice`.
2. `$geoNear` (spherical) filters those providers by `maxDistance` and by `role`, `isActive`, `emailVerified`, `isAvailable` (unless `includeUnavailable=true`) and optional `maxPrice` on `hourlyRate`.
3. `distanceKm` is computed and rounded to two decimals.
4. `$lookup` attaches matching services sorted by `startingPrice`; the first becomes `categoryStartingPrice`.
5. Optional `$sort`, then `$facet` for pagination.

`maxDistance` is in metres, default 10000, clamped to 100–100000. The Services page offers 5, 10, 15 and 20 km. `limit` defaults to 20, maximum 50.

```mermaid
sequenceDiagram
  actor C as Customer
  participant UI as ServicesDashboard
  participant G as Geolocation
  participant API as providerController
  participant DB as MongoDB
  C->>UI: Choose category and location
  UI->>G: getCurrentPosition
  G-->>UI: longitude, latitude
  UI->>API: GET /api/providers/nearby
  API->>DB: Service.distinct(provider)
  API->>DB: User.aggregate($geoNear, $lookup, $sort, $facet)
  DB-->>API: providers and total
  API-->>UI: providers with distanceKm and services
```

## Price and Distance Comparison

| `sortBy` | Ordering |
|---|---|
| `distance` (default) | Nearest first, from `$geoNear` |
| `price_low` | `categoryStartingPrice` ascending, then distance |
| `price_high` | `categoryStartingPrice` descending, then distance |
| `rating` | Rejected with 400, as is `minRating` |

Radius, category, maximum price and availability can be combined with any supported sort.

**Technique summary**

- Geospatial filtering and distance ordering: MongoDB `$geoNear` with a `2dsphere` index.
- Price sorting: MongoDB `$sort`.
- JavaScript sorting: `LandingPage.jsx` additionally uses `Array.prototype.sort` on returned results.
- Explicit algorithm: the **Haversine formula** is implemented for arrival eligibility (`arrivalService.js`) and in the tracking utilities (`trackingMotion.js`, `liveRoute.js`). It is not used for provider search. `routeProgress.js` projects the GPS point onto the route's line segments to estimate progress.
- Road routing is delegated to OSRM. The project implements no Dijkstra, A* or other pathfinding algorithm of its own.

## Live Chat and Tracking

### Socket connection

The client sends the JWT in `socket.handshake.auth.token`. The server verifies it, requires an active, email-verified account (and a verified phone unless in `email_only` mode), joins `user_<id>`, and rechecks the account before every incoming event.

| Client to server | Purpose |
|---|---|
| `join_booking`, `leave_booking` | Booking room; participants only |
| `messages:join`, `messages:leave` | Conversation room; participants only |
| `messages:send` | Send a message, with acknowledgement |
| `tracking:start`, `tracking:stop` | Control a sharing session; provider only |
| `tracking:location` (legacy `update_provider_location`) | Publish a position |

| Server to client | Purpose |
|---|---|
| `new_booking_request`, `booking_status_updated` | Booking changes |
| `booking_reschedule_updated`, `booking_arrival_confirmed` | Reschedule and arrival |
| `notification:new` | New notification |
| `messages:new`, `messages:conversation`, `messages:read` | Chat |
| `tracking_status_updated` | Sharing state |
| `tracking:location:update`, `provider_location_updated` | Position, sent to the customer |
| `tracking:arrival:eligibility` | Arrival eligibility, sent to the provider |

### Chat

Messages are persisted (`Conversation`, `Message`), limited to 4000 characters, and deduplicated by a unique `(senderId, clientMessageId)` index. History loads 50 at a time with a `before` cursor. If the socket is disconnected or the acknowledgement times out, the client sends through REST. Errors are returned as `{ success: false, message }` acknowledgements. Sending over REST is limited to 30 per minute; the socket path has no equivalent limit.

```mermaid
sequenceDiagram
  actor A as Sender
  participant IO as socketHandler
  participant S as conversationService
  participant DB as MongoDB
  actor B as Receiver
  A->>IO: messages:send
  IO->>S: createMessage
  S->>DB: Check participant and open conversation
  S->>DB: Insert Message, update Conversation
  S->>DB: Insert Notification
  S-->>B: notification:new
  S-->>B: messages:new (conversation room)
  S-->>B: messages:conversation (user room)
  IO-->>A: acknowledgement
```

### Live tracking

This uses real browser GPS readings; no simulated marker is generated. The 700 ms marker animation only interpolates between received positions.

1. The provider gives profile consent (`autoLocationSharingConsent`).
2. `ProviderLocationSharing.jsx` emits `tracking:start`, then runs `watchPosition` (`enableHighAccuracy: true`, `maximumAge: 3000`).
3. Updates are sent at most once per second; the server enforces the same minimum.
4. The server checks ownership, status, consent and coordinate ranges, and stores **only the latest point** on the booking.
5. The customer receives it. `LiveTrackingMap.jsx` ignores readings that are stale (over 120 s), out of order, less accurate than 100 m or implying implausible speed.
6. While the provider is approaching, the browser requests an OSRM route, at most every 15 s by default and after at least 25 m of movement.
7. Stopping, cancelling, completing, rejecting or accepting a reschedule removes the stored point.

Arrival can be confirmed when status is `provider_on_the_way`, the point is under 120 s old, accuracy is 50 m or better and the Haversine distance is within `ARRIVAL_RADIUS_METERS` (default 100).

```mermaid
sequenceDiagram
  actor P as Provider
  participant G as watchPosition
  participant IO as socketHandler
  participant DB as MongoDB
  participant M as LiveTrackingMap
  participant R as OSRM
  P->>IO: tracking:start
  IO->>DB: trackingStatus active
  G-->>P: position
  P->>IO: tracking:location
  IO->>DB: Save latest point
  IO-->>M: tracking:location:update
  IO-->>P: tracking:arrival:eligibility
  M->>M: Validate and move marker
  M->>R: Request driving route
  P->>IO: tracking:stop
  IO->>DB: Remove latest point
  IO-->>M: tracking_status_updated
```

## Authentication and Security

### Registration

`register` stores a `PendingRegistration` (30-minute TTL) and sends an email OTP. After verification (and phone OTP in `required` mode), `complete-registration` creates the `User` and returns a token. In `email_only` mode the account keeps `phoneVerified: false`.

OTPs are 6 digits, stored as HMAC-SHA256 hashes (`OTP_PEPPER`, else `JWT_SECRET`), valid 10 minutes, with 5 attempts, 5 resends and a 60-second default cooldown.

### Login and protected requests

```mermaid
sequenceDiagram
  participant UI as React
  participant API as Express
  participant DB as MongoDB
  UI->>API: POST /api/auth/login
  API->>DB: Find user with password hash
  API->>API: bcrypt compare, account checks
  API-->>UI: JWT (7 days) and user
  UI->>UI: Store in localStorage
  UI->>API: Request with Authorization Bearer token
  API->>API: protect verifies JWT
  API->>DB: Load user, check active and email verified
  API->>API: authorize checks role
  API-->>UI: Response, 401 or 403
```

### Implemented measures

- bcrypt password hashing (10 rounds); password hash excluded from queries by default.
- Registration password rule: 8+ characters with upper case, lower case, digit and symbol.
- Role middleware plus per-resource ownership checks on bookings, payments, invoices, earnings, conversations, tickets and notifications.
- Booking responses are filtered by viewer and status.
- Timing-safe comparison for OTP hashes, Razorpay signatures and the development OTP key.
- Server-side amounts: payment values come from the stored accepted price.
- Secrets are redacted from email and AI diagnostics.
- Development OTP retrieval requires development mode, a mock provider, a loopback address and a 32+ character key.

### Rate limits

In-memory, per IP address.

| Scope | Limit |
|---|---|
| Register / password change / profile phone OTP | 8 per 15 min each |
| Resend OTP | 10 per 15 min per channel |
| Login / booking create | 20 per 15 min each |
| Verify OTP / booking price / payments / AI chat | 30 per 15 min |
| Booking status actions / invoices | 40 per 15 min |
| Earnings | 60 per 15 min |
| Provider search / services API | 90 per 15 min |
| Conversation message (REST) | 30 per min |
| Geocoding and place search | 20 per min |
| Support ticket creation | 10 per hour |

The Razorpay webhook, `GET /api/providers/:id`, and the notification, saved-professional and most conversation routes have no limiter.

### Email and notifications

`emailService.js` selects `resend` (default), `brevo_smtp` or `mock`. Brevo uses port 587 by default with STARTTLS required and TLS 1.2 or later. Brevo SMTP sends email only; it is not an SMS service. Templates are in `emailTemplates.js`. There is **no automatic fallback** between providers.

In-app notifications are stored in MongoDB and pushed by socket. Booking-related emails (creation, requests, status changes, arrival, reschedules, price events) are sent only with Brevo; failures are logged without failing the request. Payment and chat notifications are not emailed.

To test Brevo credentials without sending mail, run `npm run diagnose:brevo-smtp` in `server`.

## Payment and Invoice

Payment is available after a booking is `completed` and the customer has accepted a final price. Amounts are stored in integer paise. Each booking has at most one payment record.

```mermaid
flowchart TD
  A[Booking completed] --> B[Provider proposes price]
  B --> C{Customer}
  C -->|revision| B
  C -->|accept| D{Method}
  D -->|cash| E[pending] --> F[Provider confirms receipt] --> P[paid]
  D -->|manual UPI| G[pending] --> H[Customer submits reference] --> I[verification_pending]
  I -->|verifier approves| P
  I -->|verifier rejects| X[failed]
  D -->|Razorpay test| J[Create order] --> K[Checkout]
  K --> L[Signature and capture verified, or webhook] --> P
  P --> M[Provider earning]
  P --> N[Invoice]
  P -->|verifier marks| R[refunded, earning reversed]
```

| Method | How it is confirmed |
|---|---|
| Cash | The assigned provider explicitly confirms receipt |
| Manual UPI | **A submitted reference is not proof of payment.** A user listed in `PAYMENT_VERIFIER_USER_IDS` must verify it through the API; there is no screen for this |
| Razorpay | Checkout HMAC signature plus a server-side fetch of a captured payment; or a signed webhook. Orders, attempts and webhook events are tracked to prevent duplicates |

`refunded` is a record only; the application does not move money.

### Commission and earnings

`commission = round(gross × PLATFORM_COMMISSION_RATE_BPS / 10000)`; net is gross minus commission. The rate is stored on each `ProviderEarning`. Settlement recording (`PATCH /api/earnings/:id/settle`) is an authorised bookkeeping entry; **no bank transfer is initiated**.

### Invoices

An invoice requires a completed booking, a matching accepted price and a trusted paid payment. It stores an immutable snapshot, numbered `FN-<year>-<6 digits>` (year in Asia/Kolkata), and is rendered on demand to PDF with PDFKit.

## AI Customer Support

`POST /api/support/chat`:

1. Some questions (reviews, other marketplaces, search distance, recognised service requests and similar) are answered by fixed rules in `supportKnowledge.js`, without an AI call.
2. Otherwise configuration is checked. `AI_PROVIDER` must be `groq` or `openai_compatible`, with base URL (HTTPS in production), model and key.
3. The server builds a system prompt including up to 12 of the user's recent bookings and their payment status.
4. It posts `{ model, messages, temperature: 0.2 }` to `<SUPPORT_AI_BASE_URL>/chat/completions` with a 25-second timeout. Only earlier *user* messages are replayed.
5. The reply is read from `choices[0].message.content` and capped at 6000 characters.

Errors: 503 when unconfigured or unreachable; 502 when the provider rejects the request or returns nothing. There is no fallback model or provider; users can file a support ticket.

**Status:** AI is disabled in the example configuration, the code has no default model, and live operation was not verified. A `model_not_found` error reported earlier in production would be resolved by setting `SUPPORT_AI_MODEL` to a model your provider account currently lists, using the matching base URL, then redeploying and testing. Any `GROQ_API_KEY` variable is not used for requests; set `SUPPORT_AI_API_KEY`.

## Project Structure

```text
.
├── .gitignore
├── client/
│   ├── public/                 SVG logos and icons
│   ├── src/
│   │   ├── assets/             hero.png
│   │   ├── components/         Booking, payment, map, chat, support and UI components
│   │   ├── context/            Auth, Socket, Notification, SavedProfessionals
│   │   ├── layouts/            Public and dashboard layouts
│   │   ├── pages/              Landing, Login, Register, Customer, Provider, Services
│   │   ├── services/api.js     Axios instance
│   │   ├── utils/              Location, routing, tracking helpers and tests
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── index.html
│   ├── vite.config.js          Port 5173; proxies /api to localhost:5000
│   ├── vercel.json             SPA rewrite
│   ├── .oxlintrc.json
│   └── package.json
└── server/
    ├── scripts/verify-brevo-smtp.js
    ├── src/
    │   ├── config/             Database and provider configuration
    │   ├── controllers/        Request handlers
    │   ├── middlewares/        Auth, rate limit, errors, dev OTP access
    │   ├── models/             Mongoose schemas
    │   ├── routes/             Express routers
    │   ├── services/           Email, OTP, notifications, payments, invoices, geocoding
    │   ├── sockets/            socketHandler.js
    │   └── utils/              Validation, seed data, index migration
    ├── tests/
    ├── server.js
    ├── .env.example
    └── package.json
```

## Database Design

```mermaid
erDiagram
  User ||--o{ Service : offers
  User ||--o{ Booking : "customer or provider"
  Booking ||--o| Conversation : has
  Conversation ||--o{ Message : contains
  Booking ||--o| Payment : has
  Payment ||--o| Invoice : produces
  Payment ||--o| ProviderEarning : produces
  Invoice |o--o| ProviderEarning : linked
  Booking ||--o{ Notification : concerns
  User ||--o{ Notification : receives
  User ||--o{ SavedProfessional : saves
  User ||--o{ SupportTicket : files
  Booking |o--o{ SupportTicket : referenced
  Payment |o--o{ RazorpayWebhookEvent : receives
```

`PendingRegistration` and `InvoiceCounter` stand alone.

Service categories: `plumber`, `electrician`, `carpenter`, `painter`, `cleaning`, `appliance_repair`, `ac_repair`, `pest_control`, `other`.

| Model | Important fields (type) | Required | Indexes and validation |
|---|---|---|---|
| `User` | `name`, `email`, `password` (String), `role`, `phone`, `location`, `serviceCategory`, `hourlyRate`, `isAvailable`, `autoLocationSharingConsent`, OTP fields | name, email, password | unique `email`; `2dsphere` on `location.coordinates`; name ≤50, bio ≤300 |
| `PendingRegistration` | `pendingId`, contact details, `passwordHash`, OTP hashes and counters, `expiresAt` | pendingId, name, email, phone, passwordHash, role, address, expiresAt | unique `pendingId`; TTL on `expiresAt` |
| `Service` | `provider` (ref User), `name`, `category`, `description`, `startingPrice` (Number, rupees), `serviceArea`, `isActive` | all except isActive | price 1–100000; provider and category compound indexes |
| `Booking` | `customer`, `provider` (ref User), `serviceCategory`, `problemDescription`, `status`, `customerLocation`, `hourlyRate`, service snapshot, `scheduledDate`, `timeSlot`, `statusHistory[]`, `rescheduleRequests[]`, `priceProposals[]`, `acceptedPrice`, tracking fields, `latestProviderLocation`, `arrivalConfirmedAt` | customer, provider, category, description (10–1000), hourlyRate | `status`; customer and provider compound indexes |
| `Conversation` | `bookingId`, `customerId`, `providerId`, last message, unread counts, `status` | three IDs | unique `bookingId` |
| `Message` | `conversationId`, `senderId`, `receiverId`, `text`, `clientMessageId`, `readAt` | all except readAt | unique sender + client ID |
| `Notification` | `recipientId`, `bookingId`, `type`, `title`, `message`, `isRead`, `dedupeKey` | recipient, booking, type, title, message | unique sparse `dedupeKey` |
| `Payment` | `bookingId`, `customerId`, `providerId`, `amount` (paise), `amountBasis`, `currency` (INR), `paymentMethod` (cash/upi/razorpay), `paymentStatus` (pending/verification_pending/paid/failed/refunded), `verification`, `razorpayAttempts[]` | IDs, amount, method | unique `bookingId`; unique sparse Razorpay order and payment IDs |
| `Invoice` | `invoiceNumber`, booking/payment/user IDs, `snapshot`, `totalAmountPaise`, `paymentMethod`, `issuedAt`, `status` (issued/void) | all core fields, immutable | unique `invoiceNumber` and `paymentId` |
| `InvoiceCounter` | `_id` (year), `sequence` | both | `_id` |
| `ProviderEarning` | IDs, gross, `commissionRateBps`, commission, net, `status` (pending_settlement/settled/reversed), `settlement`, `reversal` | IDs, amounts, method | unique `paymentId` |
| `RazorpayWebhookEvent` | `eventId`, `eventType`, `payloadHash`, `paymentId`, `status`, `attempts` | first three | unique `eventId` |
| `SavedProfessional` | `customerId`, `providerId` | both | unique pair |
| `SupportTicket` | `ticketNumber`, `userId`, `userRole`, `bookingId`, `category`, `description`, `status`, `replies[]` | number, user, role, category, description | unique `ticketNumber` |

## API Documentation

Base path `/api`. **Auth** values: Public; User (any valid JWT); Customer; Provider; Participant (the booking's customer or provider); Verifier (`PAYMENT_VERIFIER_USER_IDS`).

Common errors: `400` invalid input, `401` missing or invalid token, `403` not permitted, `404` not found, `409` state conflict, `429` rate limit, `503` database or dependency unavailable, `500` unexpected. Failures use:

```json
{ "success": false, "message": "Human-readable reason" }
```

Examples below are abbreviated and use placeholder values.

### Health and location

| Method and path | Purpose | Auth | Input | Success | Errors |
|---|---|---|---|---|---|
| GET `/api/health` | Health | Public | – | `{success,status,database,timestamp}` | 503 |
| GET `/api/location/reverse-geocode` | Address from coordinates | Public | query `lat`, `lon` | `{success,data:{address,...}}` | 400, 429, 503 |
| GET `/api/location/search` | Place search | Public | query `q` (3+ chars) | `{success,data:{results}}` | 400, 429, 503 |

### Authentication and users

| Method and path (`/api/auth`) | Purpose | Auth | Body | Success | Errors |
|---|---|---|---|---|---|
| POST `/register` | Start registration | Public | `name,email,phone,password,confirmPassword,role,address`, optional `latitude,longitude`; providers: `serviceCategory,hourlyRate,experienceYears,bio` | 201 `data:{pendingId,phoneVerificationRequired}` | 400, 409, 429, 502, 503 |
| POST `/verify/email` | Verify email | Public | `pendingId,otp` | `data:{emailVerified}` | 400, 404 |
| POST `/verify/phone` | Verify phone | Public | `pendingId,otp` | `data:{phoneVerified}` | 400, 404 |
| POST `/resend/email`, `/resend/phone` | Resend OTP | Public | `pendingId` | `data:{channel}` | 400, 404, 429 |
| POST `/complete-registration` | Create account | Public | `pendingId` | 201 `data:{token,user}` | 400, 403, 404, 409 |
| POST `/login` | Log in | Public | `email,password` | `data:{token,user}` | 400, 401, 403 |
| GET `/me` | Current user | User | – | `data:{user}` | 401 |
| PATCH `/profile` | Update profile | User | `name,bio,hourlyRate,serviceCategory,experienceYears,address,latitude,longitude,autoLocationSharingConsent` | `data:{user}` | 400 |
| POST `/profile/phone/request` | OTP to new number | User | `phone` | `data:{phoneOtpSent}` | 400, 409, 429, 502, 503 |
| POST `/profile/phone/verify` | Confirm new number | User | `otp` | `data:{user}` | 400, 409, 429 |
| DELETE `/profile/phone` | Cancel change | User | – | message | 404 |
| PATCH `/password` | Change password | User | `currentPassword,newPassword` | message | 400, 401 |
| PATCH `/availability` | Set or toggle availability | Provider | optional `isAvailable` | `{isAvailable,user}` | 400, 403 |

```json
{ "success": true, "message": "Logged in successfully.", "token": "<jwt>",
  "user": { "_id": "<id>", "role": "customer" },
  "data": { "token": "<jwt>", "user": { "_id": "<id>", "role": "customer" } } }
```

Development only (`/api/dev/otp`, mounted when `NODE_ENV=development` and a mock provider is on): GET `/email` and GET `/phone`, query `pendingId`, header `x-dev-otp-key`, loopback only. Success `data:{otp}`; otherwise 404.

### Providers, services and saved professionals

| Method and path | Purpose | Auth | Input | Success | Errors |
|---|---|---|---|---|---|
| GET `/api/providers/nearby` | Nearby search | Public | `lng,lat` required; `maxDistance,category,maxPrice,maxServicePrice,includeUnavailable,sortBy,page,limit` | `{count,pagination,query,providers}` | 400, 429 |
| GET `/api/providers/:id` | Provider profile | Public | optional `lng,lat,category,maxDistance,maxServicePrice` | `{provider,services,distanceKm}` | 400, 404 |
| GET `/api/services` | List active services | Public | `providerId,category,page,limit` | `data:{services,pagination}` | 400 |
| GET `/api/services/mine` | Own services | Provider | – | `data:{services}` | 403 |
| POST `/api/services` | Create | Provider | `name,category,description,startingPrice,serviceArea` | 201 `data:{service}` | 400 |
| PATCH `/api/services/:id` | Update own | Provider | any of the above, `isActive` | `data:{service}` | 400, 404 |
| DELETE `/api/services/:id` | Deactivate own | Provider | – | `data:{service}` | 400, 404 |
| GET `/api/saved-professionals` | List | Customer | – | `data:{professionals}` | 403 |
| POST `/api/saved-professionals/:providerId` | Save | Customer | – | 201 or 200 `data:{saved:true}` | 400, 404 |
| DELETE `/api/saved-professionals/:providerId` | Remove | Customer | – | `data:{saved:false}` | 400 |

```json
{ "success": true, "count": 1, "pagination": { "page": 1, "limit": 20, "total": 1, "pages": 1 },
  "providers": [ { "_id": "<id>", "name": "<name>", "distanceKm": 1.24, "categoryStartingPrice": 500, "services": [] } ] }
```

### Bookings and location tracking

| Method and path (`/api/bookings`) | Purpose | Auth | Body or query | Success | Errors |
|---|---|---|---|---|---|
| POST `/` | Create | Customer | `providerId,serviceCategory,problemDescription,address,latitude,longitude,scheduledDate,timeSlot`, optional `serviceId,emergency` | 201 `{booking}` | 400, 404, 409 |
| GET `/my-bookings` | Own bookings | User | `status,page,limit` | `{count,total,page,pages,bookings}` | 400 |
| GET `/:id` | Details | Participant | – | `{booking}` | 400, 403, 404 |
| PATCH `/:id/status` | Change status | Participant | `status`, `rejectionReason`; `cancellationReason` when cancelling | `{booking}` | 400, 403, 404, 409 |
| PATCH `/:id/cancel` | Cancel | Participant | `cancellationReason` | `{booking}` | 400, 403, 404, 409 |
| POST `/:id/reschedule` | Request change | Customer | `requestedDate` (YYYY-MM-DD), `requestedTimeSlot` | 201 `{booking}` | 400, 404, 409 |
| PATCH `/:id/reschedule/:requestId` | Respond | Provider | `decision`, optional `reason` | `{booking}` | 400, 404, 409 |
| PATCH `/:id/tracking-consent` | Set consent | Provider | `providerConsent` (boolean) | `{trackingStatus,providerConsent}` | 400, 403, 404, 409 |
| POST `/tracking/stop-all` | Stop all sharing | Provider | – | `{stoppedCount}` | 403 |
| PATCH `/:id/confirm-arrival` | Confirm arrival | Provider | – | `{arrivalConfirmedAt,booking}` | 403, 404, 409 |
| POST `/:id/price-proposals` | Propose price | Provider | `laborPaise,materialPaise,additionalPaise,discountPaise,additionalDescription` | `data:{proposal,proposals}` | 400, 403, 404, 409 |
| PATCH `/:id/price-proposals/:version/:action` | `accept` or `revision` | Customer | `reason` for revision | `data:{proposal,...}` | 400, 403, 404, 409 |

Time slots: `09:00 AM - 11:00 AM`, `11:00 AM - 01:00 PM`, `02:00 PM - 04:00 PM`, `04:00 PM - 06:00 PM`, `06:00 PM - 08:00 PM`.

```json
{ "providerId": "<providerId>", "serviceCategory": "plumber", "problemDescription": "Kitchen tap is leaking.",
  "address": "<address>", "latitude": 28.61, "longitude": 77.21,
  "scheduledDate": "YYYY-MM-DD", "timeSlot": "02:00 PM - 04:00 PM" }
```

### Payments

| Method and path (`/api/payments`) | Purpose | Auth | Body | Success | Errors |
|---|---|---|---|---|---|
| GET `/bookings/:bookingId` | Payment state | Participant | – | `data:{payment,amount,razorpayConfigured}` | 400, 403, 404 |
| POST `/bookings/:bookingId/select` | Choose cash or UPI | Customer | `paymentMethod` | `data:{payment}` | 400, 403, 409, 503 |
| PATCH `/:paymentId/cash/confirm` | Confirm cash | Provider | `confirmReceived: true` | `data:{payment}` | 400, 403, 404, 409 |
| POST `/:paymentId/upi/reference` | Submit reference | Customer | `transactionReferenceId` | `data:{payment}` | 400, 403, 404, 409 |
| PATCH `/:paymentId/verify` | Verify or refund (admin action) | Verifier | `status` (paid/failed/refunded), `note` | `data:{payment}` | 400, 403, 404, 409 |
| POST `/bookings/:bookingId/razorpay/order` | Create order | Customer | – | 201 or 200 `data:{paymentId,orderId,amount,keyId}` | 403, 409, 502, 503 |
| POST `/:paymentId/razorpay/verify` | Verify checkout | Customer | `razorpay_payment_id,razorpay_order_id,razorpay_signature` | `data:{payment}` | 400, 403, 409, 502, 503 |
| POST `/:paymentId/razorpay/reconcile` | Recheck attempts | Customer | – | `data:{paymentStatus,attempts}` | 403, 409, 502, 503 |
| POST `/razorpay/webhook` | Gateway events | Razorpay HMAC signature | raw event | `{success:true}` | 401, 409, 503 |

### Invoices and earnings

| Method and path | Purpose | Auth | Input | Success | Errors |
|---|---|---|---|---|---|
| GET `/api/invoices` | List (verifiers see all) | User | `limit` | `data:{invoices}` | 401 |
| POST `/api/invoices/payments/:paymentId/generate` | Issue | Participant or Verifier | – | 201 or 200 `data:{invoice}` | 400, 403, 404, 409 |
| GET `/api/invoices/:id` | Details | Participant or Verifier | – | `data:{invoice}` | 400, 403, 404 |
| GET `/api/invoices/:id/pdf` | PDF | Participant or Verifier | – | `application/pdf` | 400, 403, 404 |
| GET `/api/earnings/summary` | Totals | Provider | `from,to` | `data:{summary}` | 400 |
| GET `/api/earnings` | List | Provider | `from,to,page,limit` | `data:{earnings,pagination}` | 400 |
| GET `/api/earnings/:id` | Details | Provider | – | `data:{earning}` | 400, 404 |
| PATCH `/api/earnings/:id/settle` | Record settlement (admin action) | Verifier | `settlementReference,note` | `data:{earning}` | 400, 403, 404, 409 |

### Chat and notifications

| Method and path | Purpose | Auth | Input | Success | Errors |
|---|---|---|---|---|---|
| GET `/api/conversations` | List | User | – | `data:{conversations}` | 401 |
| POST `/api/conversations` | Open for booking | Participant | `bookingId` | `data:{conversation}` | 400, 404 |
| GET `/api/conversations/:id/messages` | History, marks read | Participant | `before` | `data:{messages,hasMore}` | 400, 404 |
| POST `/api/conversations/:id/messages` | Send | Participant | `text,clientMessageId` | 201 or 200 `data:{message,duplicate}` | 400, 404, 409, 429 |
| GET `/api/notifications` | List | User | `limit` | `data:{notifications,unreadCount}` | 401 |
| PATCH `/api/notifications/read-all` | Mark all | User | – | `data:{modifiedCount,unreadCount}` | 401 |
| PATCH `/api/notifications/:id/read` | Mark one | User | – | `data:{notification,unreadCount}` | 400, 404 |

### Support

| Method and path (`/api/support`) | Purpose | Auth | Input | Success | Errors |
|---|---|---|---|---|---|
| GET `/status` | AI configured? | User | – | `data:{aiAvailable}` | 401 |
| POST `/chat` | Ask | User | `message` (≤2000), `history[]` | `data:{reply}` | 400, 429, 502, 503 |
| GET `/tickets` | Own tickets | User | `limit` | `data:{tickets}` | 401 |
| POST `/tickets` | Create | User | `category,description`, optional `bookingId` | 201 `data:{ticket}` | 400, 404, 429 |
| GET `/tickets/:id` | Own ticket | User | – | `data:{ticket}` | 400, 404 |

## Installation

### Prerequisites

- Node.js **20.19+ or 22.12+** (required by Vite 8) and npm.
- Git.
- MongoDB: a local server or an Atlas cluster.

### Setup (Windows CMD)

```bat
node -v
git --version
git clone <your-repository-url> FixNear
cd FixNear

cd server
npm ci
if not exist .env copy .env.development.example .env

cd ..\client
npm ci
if not exist .env.local copy .env.example .env.local
```

Skip `git clone` if you already have the folder.

### MongoDB

- Local: `MONGO_URI=mongodb://127.0.0.1:27017/fixnear`
- Atlas: create a cluster and database user, allow your server's IP address, and put the connection string in `MONGO_URI`.

## Environment Variables

Templates: [client/.env.example](client/.env.example), [server/.env.development.example](server/.env.development.example) (local) and [server/.env.example](server/.env.example) (production). Never commit real values.

### Client

| Variable | Required | Used for |
|---|---|---|
| `VITE_API_URL` | Production | REST base URL |
| `VITE_SOCKET_URL` | Production | Chat, tracking, notifications |
| `VITE_OSRM_ROUTE_URL` | No | Routing service |
| `VITE_ROUTE_MIN_RECALCULATION_INTERVAL_MS` | No | Route refresh interval |

### Server

| Variable | Required | Used for |
|---|---|---|
| `MONGO_URI` | Yes | Database |
| `JWT_SECRET` | Yes | Tokens |
| `PLATFORM_COMMISSION_RATE_BPS` | Yes (startup fails without it) | Commission |
| `NODE_ENV` | Set explicitly | Mode, mocks, seeding |
| `PORT` | No (5000) | HTTP port |
| `CLIENT_URL` | Production (default `http://localhost:5173`) | CORS for REST and sockets |
| `MONGO_SERVER_SELECTION_TIMEOUT_MS` | No (5000) | Connection timeout |
| `PHONE_VERIFICATION_MODE` | No (`required`) | Registration |
| `EMAIL_PROVIDER` | No (`resend`) | Email selection |
| `BREVO_SMTP_HOST`, `BREVO_SMTP_USER`, `BREVO_SMTP_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`; `BREVO_SMTP_PORT` optional | With `brevo_smtp` | Email |
| `RESEND_API_KEY`, `EMAIL_FROM` | With `resend` | Email |
| `SMS_PROVIDER` | In `required` mode outside development | SMS |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | With `msg91` | SMS |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` or `TWILIO_PHONE_NUMBER` | With `twilio` | SMS |
| `DEV_OTP_ACCESS_KEY` | With a mock provider | Local OTP retrieval |
| `OTP_PEPPER`, `OTP_RESEND_COOLDOWN_SECONDS` | No | OTP |
| `AI_PROVIDER`, `SUPPORT_AI_BASE_URL`, `SUPPORT_AI_MODEL`, `SUPPORT_AI_API_KEY` | For AI | AI support |
| `UPI_MERCHANT_VPA`, `UPI_MERCHANT_NAME` | For UPI, set together | Manual UPI |
| `PAYMENT_VERIFIER_USER_IDS` | For verification and settlement | Privileged actions |
| `RAZORPAY_MODE`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | For Razorpay; the three keys together | Test checkout |
| `ARRIVAL_RADIUS_METERS` | No (100; 1–5000) | Arrival |
| `NOMINATIM_BASE_URL` | No | Geocoding |

`DISABLE_AUTH_RATE_LIMIT` is a test-only switch honoured when `NODE_ENV=test`. `GROQ_API_KEY` and `OPENAI_API_KEY` appear only in log redaction.

## Running the Project

**Backend** (first terminal):

```bat
cd server
npm start
```

> `npm run dev` currently fails in a clean copy: it preloads `server\dns-fix.js`, which is not in the repository. For auto-reload use `npx nodemon server.js`.

**Frontend** (second terminal):

```bat
cd client
npm run dev
```

Open `http://localhost:5173`. Check the backend with `curl http://localhost:5000/api/health`.

**Registering locally with mock email.** After submitting the form, find `pendingId` in the browser's Network tab, then:

```bat
curl -H "x-dev-otp-key: YOUR_DEV_OTP_ACCESS_KEY" "http://localhost:5000/api/dev/otp/email?pendingId=YOUR_PENDING_ID"
```

**Making a provider searchable.** The provider needs saved coordinates, at least one active service in the category and availability switched on. Demo users seeded into a local database (see `server/src/utils/seedData.js`) start unavailable and without coordinates.

**Production build** (frontend; the backend has no build step):

```bat
cd client
npm run build
npm run preview
```

## Deployment

The intended setup is Vercel (frontend), Render (backend) and MongoDB Atlas. The health of any live deployment was not checked.

**Atlas:** create the cluster and user, allow the backend's outbound access, and set `MONGO_URI`.

**Render** (no config file in the repository; settings follow from `package.json`):

| Setting | Value |
|---|---|
| Root directory | `server` |
| Build command | `npm ci` |
| Start command | `npm start` |
| Health check path | `/api/health` |
| Environment | Based on `server/.env.example`, with `NODE_ENV=production` |

**Vercel:** root directory `client`, build `npm run build`, output `dist`. Set `VITE_API_URL` and `VITE_SOCKET_URL` to the backend origin before building. `vercel.json` rewrites all paths to `index.html`.

**CORS:** `CLIENT_URL` accepts one exact origin (no trailing slash). Vercel preview URLs will be blocked.

**Razorpay test webhook:** point it to `<backend>/api/payments/razorpay/webhook` for `payment.authorized`, `payment.captured` and `payment.failed`.

### Troubleshooting

| Symptom | Check |
|---|---|
| Server exits at startup | The log names the stage; verify required variables |
| API returns 503 | MongoDB connection and Atlas network access |
| Browser CORS error | `CLIENT_URL` matches the frontend origin |
| Chat or tracking silent in production | `VITE_SOCKET_URL` was set at build time |
| OTP email fails | Provider credentials and verified sender; Brevo diagnostic script |
| AI returns 502 | Server log line `[Support AI]`; verify model and base URL |
| Many users hit 429 | See the proxy limitation below |

## Screenshots

No application screenshots are in the repository. Suggested captures to add under a new `docs/screenshots/` folder:

1. Landing page
2. Registration and OTP
3. Nearby search with filters
4. Booking form
5. Customer bookings and live tracking
6. Chat
7. Provider dashboard
8. Price approval and payment
9. Invoice PDF

Note that the current `.gitignore` excludes `docs/`.

## Testing

The server uses Node scripts and `node:test`; many suites use `mongodb-memory-server`, which downloads a MongoDB binary on first use. The client uses `node:test`.

```bat
cd client
npm run test:customer-tracking
npm run lint

cd ..\server
npm test
npm run test:payments
npm run test:support
```

See both `package.json` files for all `test:*` scripts. `npm test` runs only the authentication suite; there is no single run-all command. `tests/bookings.test.js`, `providers.test.js` and `socket.test.js` need a server already running on port 5000.

### Results from this documentation pass

Run on Node 22 **without installed dependencies** (package installs were unavailable):

| Area | Result |
|---|---|
| Client: 14 of 16 `test:*` scripts | 119 tests passed, 0 failed |
| Client: `test:service-search`, `test:saved-messaging` | Not run: `lucide-react` missing |
| Server: `test:support-knowledge` | 8 passed |
| Server: `locationGeocoding.test.js` | 6 passed |
| Server: `availability.test.js` | Passed |
| Remaining server suites, lint, production build | **Not verified** |

Gaps: no browser end-to-end tests, no component rendering framework, no coverage reporting and no CI configuration.

## Security

Before real use, address these findings:

1. **Provider location exposure.** The public `/api/providers/nearby` and `/api/services` responses include providers' stored `location`, including coordinates and address.
2. **Rate limiting behind a proxy.** `trust proxy` is not set, so on a hosted proxy many users may share one bucket. Limits also reset on restart and are not shared between instances.
3. **Token handling.** JWTs are in `localStorage`, last 7 days and are not revoked on password change.
4. **Error detail.** Unexpected error messages are returned to clients.
5. **Booking checks.** Creation does not require the provider to be active or email-verified.
6. **Pending registrations.** A new request for the same email or phone deletes the earlier pending one.
7. **No security-header middleware** such as Helmet.
8. **Third-party data sharing.** Coordinates go to Nominatim and OSRM; booking summaries go to the AI provider when enabled; map tiles and category images load from external hosts.

Dependency vulnerabilities were not audited. Run `npm audit` in `client` and `server`.

## Known Limitations

- No reviews or ratings, admin panel or mobile application.
- No screen for UPI verification, refunds or settlement recording.
- No staff endpoint to reply to or close support tickets.
- Razorpay is test mode only; payouts and gateway refunds are not implemented.
- A failed manual UPI payment cannot be retried or switched to another method.
- A refund does not void the invoice.
- Scheduling conflicts are checked only during rescheduling, not at booking creation or acceptance.
- Location sharing depends on the provider keeping the page that runs it open; there is no background tracking.
- Landing page: the "Most Experienced" sort reads a field the search API does not return, and unticking availability does not include unavailable providers.
- The public OSRM and Nominatim services have usage restrictions and no uptime guarantee for this project.

## Future Scope

Not currently implemented:

- Verified reviews and better provider recommendations
- Smarter location matching and route optimisation across multiple jobs
- Advanced search filters
- Automated payment settlement and live payments
- Provider identity verification
- Mobile application
- Analytics and admin dashboard
- Improved AI support with fallback models

## Contributors

| Name | Responsibilities |
|---|---|
| Happy Saini | Backend development, API and database integration, authentication, booking workflows, real-time communication, payment and invoice integration, deployment and system integration |
| Aadarsh | Frontend development, UI components, dashboards, navigation, frontend–backend integration |
| Om Prakash | Project documentation, requirements, technical reports, supporting documentation |
| Anuraj | Research, problem identification, feasibility analysis, technology research |

## License

No license file is included. Until one is added, default copyright applies and no reuse rights are granted. Third-party services and map data have their own terms and attribution requirements.
