# Jhatpat

Quick-commerce groceries, in the style of Blinkit: customers choose a dark store on a map and order from
it, staff pack the order, and a rider collects and delivers it while the customer follows along on a map.

## Run it

You need Docker (about 2 GB of free memory) and Node 20.19 or newer.

```bash
node scripts/setup-env.mjs            # creates .env with fresh secrets
docker compose up -d --build --wait   # the first build takes a few minutes
```

Open <http://localhost:3000>. Every login code is `123456` while `DEV_FIXED_OTP` is set.

| Role | Mobile number | Page |
|---|---|---|
| Customer | any other valid number | `/` |
| Store admin | 9999900001 | `/admin` |
| Rider | 9999900002 | `/rider` |

On Windows, if the build asks for `--allow=fs.read` or Vitest "failed to find the runner", your terminal is in `c:\\...`
with a small drive letter. Run `cd C:\\...` with a capital letter and try again.

Use separate browser profiles to be signed in as several people at once. Demo coupons: `WELCOME50`, `SAVE10`.

### Demo ride

A new order appears for every rider the moment it is placed, and the first to accept gets it. The rider goes to the
store, waits there until the order is marked packed in `/admin`, picks it up, and rides to the customer. The customer
sees each step, and both rides on the map.

With `DEMO_RIDE=true` a rider drives a scooter on the screen (pedals, or the ↑ and ↓ keys), and
the customer watches it move along the road. **Cruise** keeps it going while you look at another tab; 3× and 10× make
time pass faster, which both screens say, next to the riding time that matches the speed and distance. Before setting off, the rider searches for or taps
the place to start from, or says that they are already at the store. With `DEMO_RIDE=false` the rider's real GPS position is shared instead.

With `DELIVER_ANYWHERE=true` customers can order from any of the stores, however far away. With `false`,
each store delivers only within its own radius. Stock is kept per store; the demo data has 10 stores around Delhi.

### Google Maps

Put a key for the Maps JavaScript API in `.env` as `VITE_GOOGLE_MAPS_KEY` and rebuild `web`. Without a key, or if Google
refuses it, the app shows OpenStreetMap; the browser console says why. Ride maps on Google also show live traffic, which
the arrival time and the route do not take into account. The key is part of the page, so restrict it to
your own addresses. Routes and address search do not come from Google; check its terms before using them on its map
commercially.

## How it fits together

```
Browser ── nginx (web) ─┬─ /api/identity  → identity  (Node, Express)    ─ MongoDB, Redis
                        ├─ /api/commerce  → commerce  (Java, Spring Boot) ─ MongoDB ─ outbox ─┐
                        └─ /socket.io     → realtime  (Node, Socket.IO)   ◄── Redis stream ◄──┘
```

| Folder | What it does |
|---|---|
| `services/identity` | Login by SMS code, sessions, profiles, addresses, roles |
| `services/commerce` | Stores, catalogue, stock, pricing, coupons, orders, payments, refunds |
| `services/realtime` | Pushes order changes and the rider's position to browsers |
| `web` | React app for all three roles, and the nginx gateway |
| `deploy/k8s` | Kubernetes manifests: a base, plus staging and production overlays |

Decisions worth knowing before you change something:

- **Money is in paise**, as whole numbers. Only `PricingService` works out prices; the browser sends the total it
  showed, and the order is refused if it no longer matches.
- **Placing an order is one MongoDB transaction** covering stock, coupon, order and event. This is why catalogue
  and orders share a service, and why MongoDB must be a replica set.
- **`Idempotency-Key` makes checkout safe to repeat**: the same key always returns the same order.
- **Events go through an outbox**, so none are lost if Redis is down. They can repeat; `version` sorts that out.
- **Riders earn a fixed amount plus a rate per km** (`RIDER_PAY_PER_DELIVERY`, `RIDER_PAY_PER_KM`) of both rides,
  to the store and to the customer. It is worked out on delivery and saved with the order, so new rates do not change past earnings. Riders
  see it at `/rider/earnings`. Nothing is paid out: there is no transfer to a bank account.
- **Unpaid orders expire after 10 minutes** and release their stock. A payment that arrives later is refunded.
- **Finding a rider and packing run side by side.** The order status follows the store; `riderId` and `pickup` follow the
  rider. The two meet at the pickup, which needs status `READY`. An index allows a rider one open order at a time.
- **Each ride has one saved route** per starting point, from an OSRM server, so rider and customer see the same line. Only the two
  coordinates are sent there. If it cannot be reached, an approximate route is used.
- **Address search** goes through commerce to a Photon server (`PLACES_URL`), or to Nominatim
  (`PLACES_BACKUP_URL`) when that does not answer. Only the search text is sent there.
- **Access tokens last 15 minutes** and are verified with identity's public key. Refresh tokens rotate and live in
  an HTTP-only cookie. A role change takes effect within one access-token lifetime.

Order status: `PENDING_PAYMENT → PLACED → PACKING → READY → OUT_FOR_DELIVERY → DELIVERED`, or `CANCELLED` at any
point before a rider picks it up.

## Develop

```bash
docker compose up -d mongo redis
(cd services/identity && npm ci && npm run dev)     # :4001
(cd services/realtime && npm ci && npm run dev)     # :4002
(cd services/commerce && mvn spring-boot:run -Dspring-boot.run.profiles=local)   # :8080
(cd web && npm ci && npm run dev)                   # :5173
```

Tests start their own MongoDB and Redis containers:

```bash
(cd services/identity && npm test)
(cd services/realtime && npm test)
(cd services/commerce && mvn test)
(cd web && npm test)        # also shows how much of the code the tests cover; details in web/coverage/index.html
(cd web && npm run e2e)     # needs the whole stack running, and Google Chrome
```

## Go live

CI runs on every pull request. A push to `main` tests, builds and scans the images, pushes them to GitHub's
registry, deploys to staging and then to production. Deployment is off until you do the following.

1. **Accounts.** MongoDB (Atlas or another replica set) with backups, a Redis with persistence and
   `noeviction`, Razorpay, Twilio, a map-tile provider, and a Kubernetes cluster (1.30+) with an ingress
   controller, cert-manager and metrics-server. SMS to Indian numbers also needs DLT registration.
2. **Host names.** Replace `jhatpat.example.com` in `deploy/k8s`, and set `REAL_IP_FROM` in
   `deploy/k8s/base/kustomization.yaml` to your cluster's pod range. Without that, all visitors share one rate limit.
3. **Namespaces and secrets**, for `staging` and `production` separately:

   ```bash
   NS=jhatpat-staging
   kubectl create namespace $NS
   kubectl -n $NS create secret generic identity-secrets \
     --from-literal=IDENTITY_MONGO_URI=... --from-literal=REDIS_URL=... \
     --from-literal=JWT_PRIVATE_KEY_B64=... --from-literal=OTP_PEPPER=... --from-literal=ADMIN_PHONES=+91... \
     --from-literal=TWILIO_ACCOUNT_SID=... --from-literal=TWILIO_AUTH_TOKEN=... --from-literal=TWILIO_FROM=...
   kubectl -n $NS create secret generic commerce-secrets \
     --from-literal=COMMERCE_MONGO_URI=... --from-literal=REDIS_URL=... \
     --from-literal=RAZORPAY_KEY_ID=... --from-literal=RAZORPAY_KEY_SECRET=... --from-literal=RAZORPAY_WEBHOOK_SECRET=...
   kubectl -n $NS create secret generic realtime-secrets --from-literal=REDIS_URL=...
   ```

   Use a new signing key and pepper for each environment; `scripts/setup-env.mjs` shows how they are made. If the
   GitHub packages are private, also add an image pull secret to the namespace's default service account.
   For road routes, run your own OSRM server and set `ROUTING_URL` in `commerce-config`; the public one is for light use
   only. Without it, routes are approximate. The same goes for address search: run your own Photon server and set
   `PLACES_URL`, or leave it empty and customers use the map only.
4. **Razorpay.** Add a webhook for `payment.captured` at `https://<host>/api/commerce/payments/webhook`. Use test
   keys in staging, and make a real payment, a cancellation and a refund there before going further.
5. **GitHub.** Create the environments `staging` and `production`, each with a `KUBECONFIG_B64` secret. Add
   required reviewers to `production`. Set the repository variables `GOOGLE_MAPS_KEY` or `MAP_TILE_URL`, and `DEPLOY_ENABLED=true`.
6. **Data.** Demo data is refused in production. Insert your `stores`, `categories` and `coupons` into MongoDB (the
   shapes are in `DemoData.java`), then add products and stock at `/admin`.

The services refuse to start in production with the mock payment, console SMS, fixed-code, demo-ride or deliver-anywhere settings.

## Not built yet

- Monitoring: each service exposes Prometheus metrics and JSON logs, but there are no dashboards or alerts.
- Per-store staff accounts (an admin sees every store), and admin screens for stores, categories and coupons.
- Partial refunds, item substitutions, returns, ratings, invoices with GST, and push notifications.
- Load testing. The replica counts and memory limits are starting points, not measurements.
