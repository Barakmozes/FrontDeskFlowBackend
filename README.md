# FrontDeskFlow – Hotel Extension (Reference Implementation)

This folder contains a **complete, working** hotel PMS extension module built on:
- Next.js (App Router)
- Prisma ORM + PostgreSQL
- A service layer that encapsulates all business rules (availability, bookings, billing, housekeeping tasks, messaging)

It’s designed to be **drop-in compatible** with an existing Prisma/Next stack, or runnable as a standalone module.

---

## 1) Setup

1. Copy `.env.example` to `.env` and update `DATABASE_URL`.
2. Install dependencies:

```bash
npm install
```

3. Create DB schema & generate Prisma client:

```bash
npm run prisma:migrate
npm run prisma:generate
npm run prisma:seed
```

4. Start the dev server:

```bash
npm run dev
```

Open:
- `http://localhost:3000/hotel/login`

> Demo auth uses `localStorage` + request headers. Replace with your real auth (NextAuth/JWT) in production.

---

## 2) Key Architecture

### Prisma schema
`prisma/schema.prisma` contains all hotel models:
- Inventory: `RoomType`, `Amenity`, `RoomTypeAmenity`, `Area`, `Table(kind=ROOM)`
- Reservations: `Booking`, `BookingRoom`, `BookingNight`
- Billing: `Folio`, `FolioLine`, `Payment`, `Invoice`
- Operations: `RoomMove`, `EmployeeTask`, `TaskComment`, `MessageTemplate`, `MessageLog`
- RBAC: `User`, `Role`, `Permission`, `UserPermission`

### Services (business rules)
Located in `services/hotel/*`:
- `availability.ts` – availability search
- `pricing.ts` – nightly pricing + taxes/fees + occupancy rules
- `billing.ts` – folio summary + invoice generation
- `booking.ts` – create/update/cancel/no-show/check-in/check-out/room-move/room-board/daily ops
- `tasks.ts` – create tasks, update status, comments
- `messaging.ts` – queue messages + worker stub

The service layer is built to work with **PrismaClient or TransactionClient** (no nested transactions).

### Next.js API routes
Located in `app/api/hotel/*`:
- `GET /api/hotel/daily-ops?date=YYYY-MM-DD`
- `GET /api/hotel/room-board?start=YYYY-MM-DD&end=YYYY-MM-DD`
- `POST /api/hotel/availability`
- `GET/POST /api/hotel/bookings`
- `GET/PATCH /api/hotel/bookings/:id`
- `POST /api/hotel/bookings/:id/check-in`
- `POST /api/hotel/bookings/:id/check-out`
- `POST /api/hotel/bookings/:id/cancel`
- `POST /api/hotel/bookings/:id/no-show`
- `POST /api/hotel/bookings/:id/reprice`
- `POST /api/hotel/bookings/:id/assign-room`
- `POST /api/hotel/bookings/:id/move-room`
- `GET /api/hotel/meta` (room types, rooms, areas, policies, rate plans)

### UI
Located in `app/hotel/*`:
- `/hotel/login` – demo login
- `/hotel` – dashboard (arrivals/departures/in-house)
- `/hotel/board` – room board grid
- `/hotel/bookings` – booking list
- `/hotel/bookings/new` – create booking form
- `/hotel/bookings/:id` – booking detail + assign/check-in/out
- `/hotel/tasks` – task list

---

## 3) Optional GraphQL
If you have a GraphQL server, you can mount:
`graphql/hotel.ts`  
It exports:
- `hotelTypeDefs`
- `hotelResolvers`

You’ll need a `DateTime` scalar and a `Json` scalar in your server.

---

## 4) Notes / Production Hardening

- Replace demo auth (`x-user-*` headers) with your real auth provider.
- Add payment endpoints (card/cash) and enforce settlement at checkout.
- Add room-status workflows (clean/dirty/inspection) and housekeeping mobile UI.
- Add audit logging for all financial actions.
- Add background queue (BullMQ/Temporal) for message sending.

---

## 5) License
Reference implementation – adapt freely.
