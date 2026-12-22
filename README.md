# 🛒 MarketHub Ecommerce Platform

MarketHub is a full-stack ecommerce platform designed for scalable online shopping experiences. It provides a modern storefront for customers and a robust backend API for managing products, orders, carts, users, and administrative operations.

Built with React, Redux Toolkit, Node.js, Express, Prisma, and PostgreSQL, the system is structured for maintainability and production-focused payment and authentication workflows.

---

## 🚀 Tech Stack

### 🖥️ Frontend

* **Framework:** React (TypeScript)
* **Build Tool:** Vite
* **State Management:** Redux Toolkit (+ redux-persist)
* **Routing:** React Router DOM (v7)
* **API Client:** Axios (with interceptors)
* **Styling:** Tailwind CSS
* **Icons:** Lucide React

### ⚙️ Backend

* **Runtime:** Node.js
* **Framework:** Express
* **Language:** TypeScript
* **Database:** PostgreSQL
* **ORM:** Prisma
* **Authentication:** JWT (JSON Web Tokens)
* **Validation:** Zod
* **Logging:** Winston

---

## 📂 Project Structure

This is a full-stack monorepo split into two main applications:

* [client/](client/) → React frontend (Ecommerce UI)
* [server/](server/) → Express backend (REST API)

Each module has its own documentation:

* 📖 Frontend Documentation → `client/README.md`
* 📖 Backend Documentation → `server/README.md`

---

## ✨ Core Features

### 🛍️ Customer Features

* Product catalog with search, filtering, sorting, and pagination
* Product cards with images, pricing, and quick add-to-cart
* Shopping cart with quantity management and persistence
* Secure checkout flow with shipment details
* Order placement and order success confirmation page
* Authentication (register, login, logout)
* Protected routes for checkout and order pages

### ⚙️ Backend Features

* JWT access tokens and rotating refresh-token families
* Role-based access control (Admin, Staff, Vendor, User)
* Product, category, subcategory, discount, and inventory management
* Atomic cart and checkout stock validation
* Cart, order, shipment, payment, and C2B reconciliation lifecycle management
* M-Pesa STK Push and C2B callback handling with callback admission controls
* Append-only C2B evidence and guarded reconciliation workflows
* Audit logging and ownership authorization for carts and payments

---

## 🏗️ Architecture Overview

The system follows a clean layered architecture:

### Frontend Architecture

* **Pages:** Route-level views (Home, Products, Cart, Checkout, Auth)
* **Components:** Reusable UI blocks (ProductCard, Navbar, Filters)
* **State:** Redux slices (auth, cart, products, orders)
* **Services:** Centralized API layer using Axios
* **Routing:** Protected + public routes separation

### Backend Architecture

* **Controllers:** Handle HTTP requests/responses
* **Services:** Business logic layer
* **Routes:** API endpoint definitions
* **Middlewares:** Auth, validation, RBAC enforcement
* **Prisma:** Database access layer
* **Schemas:** Zod validation rules

---

## 📦 Project Structure

```
client/
├── src/
│   ├── app/              # Redux store
│   ├── components/       # UI components
│   ├── features/         # Redux slices
│   ├── pages/            # Route pages
│   ├── routes/           # App routing logic
│   ├── services/         # API layer
│   ├── hooks/            # Custom hooks
│   └── types/            # TypeScript types
```

```
server/
├── src/
│   ├── controllers/      # Request handlers
│   ├── services/         # Business logic
│   ├── routes/           # API routes
│   ├── middlewares/      # Auth & validation
│   ├── schemas/          # Zod schemas
│   ├── utils/            # Helpers (JWT, Prisma, logging)
│   └── types/            # Type definitions
├── prisma/               # Database schema & migrations
```

---

## 🛠️ Getting Started

### 1. Clone Repository

```bash
git clone https://github.com/elainees-devs/CodeAlpha_MarketHub.git
cd CodeAlpha_MarketHub
```

---

### 2. Install Dependencies

**Frontend**

```bash
cd client
npm install
```

**Backend**

```bash
cd server
npm install
```

---

### 3. Environment Variables

Both frontend and backend require environment configuration.

Copy the provided placeholders and replace every secret locally:

```bash
cp client/.env.example client/.env
cp server/.env.example server/.env
```

**Frontend (`client/.env`)**

```env
VITE_API_URL=http://localhost:5000/api
```

**Backend (`server/.env`)**

```env
DATABASE_URL=postgresql://user:password@localhost:5432/markethub
JWT_SECRET=replace-with-a-long-random-access-secret
JWT_EXPIRES_IN=1h
REFRESH_TOKEN_SECRET=replace-with-a-long-random-refresh-secret
REFRESH_TOKEN_EXPIRES_IN=7d
REFRESH_TOKEN_REPLAY_GRACE_MS=30000
PORT=5000

MPESA_CONSUMER_KEY=replace-with-daraja-consumer-key
MPESA_CONSUMER_SECRET=replace-with-daraja-consumer-secret
MPESA_SHORTCODE=174379
MPESA_PASSKEY=replace-with-daraja-passkey
MPESA_CALLBACK_URL=https://example.com/api/payments/callback/mpesa
MPESA_CALLBACK_SECRET=replace-with-a-random-callback-secret
MPESA_CALLBACK_ALLOWED_IPS=
```

Never commit real environment files. The root `.gitignore` excludes local secrets, generated output, logs, databases, uploads, IDE files, and temporary files.

---

### 4. Database Setup

```bash
cd server
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
```

---

## 🏃 Running the Application

### Start Backend

```bash
cd server
npm run dev
```

### Start Frontend

```bash
cd client
npm run dev
```

Frontend runs on:

```
http://localhost:5173
```

Backend runs on:

```
http://localhost:5000
```

## 🧪 Testing and Verification

Server build and full Jest suite:

```bash
cd server
npm run build
JWT_SECRET=test REFRESH_TOKEN_SECRET=refresh-test npm test -- --runInBand
```

Focused authentication refresh tests:

```bash
cd server
JWT_SECRET=test REFRESH_TOKEN_SECRET=refresh-test npm test -- --runInBand --runTestsByPath tests/auth/token.test.ts tests/auth/refresh-rotation.test.ts
```

PostgreSQL concurrency tests require an explicit real database:

```bash
cd server
RUN_PG_CONCURRENCY_TESTS=true JWT_SECRET=test REFRESH_TOKEN_SECRET=refresh-test npm test -- --runInBand --runTestsByPath tests/order/postgres-concurrency.test.ts
```

Frontend tests and production build:

```bash
cd client
npm test
npm run build
```

GitHub Actions runs server and frontend builds/tests for pushes and pull requests targeting `main` or `dev`.

---

## 🔐 Authentication Flow

* Access and refresh credentials use separate secrets and JWT audiences.
* Refresh tokens are stored as SHA-256 hashes and rotate within a tracked refresh family.
* Reuse outside the replay grace period revokes the family; concurrent browser refreshes share one refresh operation.
* Logout and password changes revoke refresh credentials.
* Deleted or inactive users cannot refresh sessions.
* Axios attaches access tokens and retries only safely refreshable `401` requests.
* Protected routes enforce authentication and role/permission checks.

---

## 🧾 Key API Modules

### Auth

* Register / Login / Refresh Token
* Get current user

### Products

* Create, update, delete products
* Fetch product listings with filters

### Cart

* Add/remove/update cart items
* Persistent cart per user

### Orders

* Checkout process
* Order history and status tracking

### Admin

* Role & permission management
* Audit logs
* Discount control

---

## 🧠 Implementation Highlights

* Centralized API layer for clean frontend-backend communication
* Redux Toolkit for predictable global state
* Prisma ORM for type-safe database operations
* Modular backend with strict separation of concerns
* Persistent cart state using redux-persist
* Protected routing for sensitive pages
* Scalable RBAC system for future growth

---

## 🚀 Future Improvements

* Production Stripe/PayPal payment providers
* Real-time order updates (WebSockets)
* Product reviews and ratings system
* Advanced analytics dashboard (admin panel)
* Email notifications for orders
* Docker and deployment automation
* Live Daraja callback verification against production provider controls

---

## 👨‍💻 Author

Elaine
Full-stack (MERN) Developer

---

