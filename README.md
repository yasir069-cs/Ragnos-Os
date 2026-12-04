# Ragnos GymOS

Ragnos GymOS is a bilingual gym management application for Kuwait. The React and Vite frontend uses an Express API backed by Oracle. The application supports Arabic RTL, Asia/Kuwait timestamps, and three-decimal KWD amounts.

## Modules

Dashboard, Members, Membership Plans, Billing and Receipts, Attendance, Personal Training, Lockers, Academy, Daily Visitors, Trainers and Staff, Inventory, Reports, Staff Activity Logs, Settings, and Support.

## Local development

Use Node.js 24.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. The local server can use synthetic demo fixtures when Oracle is unavailable. Use the fixture profiles shown on the local sign-in page. To connect a local Oracle installation, copy `.env.example` to `.env` and supply the connection settings through your local environment. [Oracle setup](database/README.md)

```sh
npm run lint
npm run build
npm audit
```

## Managed deployment

Build the frontend and run the Express server with `NODE_ENV=production npm start`. Provide a secure session secret, exact HTTPS origins, Oracle access and a trusted TLS ingress. The managed frontend requires the API to sign in. Use the Oracle staging checks and deployment gates before promoting a build. [Security audit and deployment checklist](docs/security-audit.md)

### Vercel frontend and Oracle backend

Run Express on a host that can reach the private Oracle service. Apply the required migrations through 12 and configure the Express host with the production environment variables. Include `https://ragnos-os.vercel.app` in the backend's `ALLOWED_ORIGINS` when using the project's current frontend domain.

Set `RAGNOS_API_ORIGIN` in the Vercel Production environment to the Express server's HTTPS origin and redeploy. Keep Oracle credentials and the session secret in the Express host's environment. Vercel forwards the browser API paths on the existing frontend domain so cookies stay same-origin. Use a separate Oracle-backed staging service and an exact allowed origin for preview deployments.

Verify that `/api/oracle/v1/health` on the frontend domain returns JSON with `mode` equal to `oracle-live`. Then verify that `/api/auth/me` returns a JSON `401` before sign-in and a JSON `200` after signing in with a real account. [Oracle setup](database/README.md)
