---
inclusion: always
---

# Security: BranchPulse

These rules are mandatory. If a request conflicts with them, stop and flag it
instead of proceeding.

## 1. No real customer information

- Use **synthetic data only**: fake names (or none), fake branches, fake staff.
  Generate it with the seed script in `backend/src/seed/`.
- Never paste, import or commit real Cebuana customer, staff or transaction data,
  screenshots of real systems, or real phone numbers and emails.
- Test fixtures use obviously fake values (e.g. `Juan Dela Cruz (TEST)`,
  `+63 900 000 0000`, `@example.com`).
- Demo branch names may reference real cities but must not reproduce real internal
  branch codes or addresses.

## 2. No hardcoded credentials

- No passwords, tokens, AWS access keys, API keys, connection strings or private
  keys in source code, tests, config files, docs or commit history.
- Lambda functions use their **IAM execution role**, never static AWS access keys.
- Developers authenticate to AWS through AWS IAM Identity Center (SSO) or short-lived
  credentials, never long-lived keys stored in the repo.
- If a secret is committed by mistake: treat it as leaked, **rotate it immediately**,
  then remove it from history.

## 3. No exposed API keys

- The frontend bundle is public. **Anything with a `VITE_` prefix is visible to
  anyone.** Only non-secret values (API base URL, region, Cognito pool IDs) may be
  exposed to the frontend.
- Third-party keys (maps, SMS, etc.) are called **from Lambda**, not from the
  browser, unless the key is designed to be public and restricted by domain.
- Add secret scanning: `gitleaks` (or GitHub secret scanning / push protection) in CI.
- `.gitignore` must include `.env`, `.env.*` (except `.env.example`), `*.pem`,
  `amplify/#current-cloud-backend`, AWS credential files.

## 4. Environment variables for secrets and configuration

- Commit a `.env.example` listing every variable with placeholder values and a
  comment; never commit real `.env` files.
- **Non-secret config** (table name, stage, log level): Lambda environment variables
  set by IaC.
- **Secrets** (third-party API keys): **AWS Secrets Manager** or **SSM Parameter
  Store SecureString**, read by Lambda at cold start and cached. Lambda env vars hold
  only the secret's name/ARN, not the value.
- Frontend build-time variables are set in the Amplify console per branch.
- `backend/src/lib/config.ts` validates required variables at startup and fails fast.

## 5. Least-privilege AWS permissions

- One IAM role per Lambda (or per route group) granting only the actions it needs
  on only the resources it needs, e.g. `dynamodb:GetItem`, `dynamodb:Query` on the
  specific table ARN and its indexes. No `*` actions or `*` resources.
- Read-only handlers get read-only DynamoDB permissions.
- Only the functions that need a secret get `secretsmanager:GetSecretValue` on that
  one secret ARN.
- API Gateway: CORS restricted to known origins; throttling enabled; staff
  endpoints protected by an authorizer (Cognito or equivalent, see Open decisions).
- Server-side authorization: check the caller's role and branch scope on every staff
  request; never rely on hidden UI buttons.
- Team AWS access: separate IAM Identity Center users, MFA on, no shared root
  credentials. Set an AWS Budget alert on the account.

## 6. Data minimization

- Collect only what the feature needs. The queue ticket **does not need a customer
  name, phone or ID**: a random ticket token and number are enough.
- If an optional contact field is added later (e.g. for notifications), it must be
  justified, optional, masked in the UI, excluded from logs, and auto-deleted via
  DynamoDB TTL.
- Ticket tokens are random and unguessable (e.g. `crypto.randomUUID()`), not
  sequential.
- Dashboards show aggregates, not individual customer details.
- Logs contain request IDs and technical context only; no request bodies containing
  user input, no tokens, no personal data.
- Set DynamoDB TTL on tickets and keep CloudWatch log retention short (e.g. 14 days).

## 7. Other baseline controls

- HTTPS only (Amplify and API Gateway default). Encryption at rest is on by default
  for DynamoDB; keep it.
- Validate and sanitize all input (see `development-standards.md`); React escapes
  output by default, so never use `dangerouslySetInnerHTML` with user data.
- Set security headers on Amplify (Content-Security-Policy, X-Content-Type-Options,
  Referrer-Policy, frame-ancestors).
- Keep dependencies updated; run `npm audit` in CI and fix high/critical issues.

## Pre-merge security checklist

- [ ] No secrets, keys or real personal data in the diff
- [ ] New env vars added to `.env.example` with placeholders
- [ ] New Lambda permissions are scoped to specific actions and resource ARNs
- [ ] New inputs validated with zod on the backend
- [ ] No personal data written to logs
- [ ] Staff-only endpoints check role and branch scope server-side

## Open decisions

1. Staff authentication method (Cognito recommended) and the role model
   (teller, branch manager, area manager).
2. Whether any customer contact data (e.g. mobile number for notifications) is
   collected at all. Recommendation: no, for MVP.
3. Secrets store: Secrets Manager vs. SSM Parameter Store (cheaper).
4. Whether the hackathon organisers impose additional data or security rules.
