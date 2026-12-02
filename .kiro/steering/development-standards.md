---
inclusion: always
---

# Development standards: BranchPulse

These rules apply to all code Kiro or any contributor writes in this repository.

## General principles

- **Clean and small:** functions do one thing; aim for under ~40 lines. Files under
  ~300 lines; split when larger.
- **Reusable:** extract shared logic into `domain/`, `lib/`, `shared/` or shared
  components once it is used twice. Do not copy-paste.
- **Readable over clever:** clear names beat comments; comment the *why*, not the *what*.
- **No dead code:** remove unused imports, variables, files and commented-out code.
- **Respect the layers** defined in `architecture.md`.

## TypeScript and type safety

- `"strict": true` in every `tsconfig.json`, plus `noUncheckedIndexedAccess` and
  `noImplicitOverride`.
- **No `any`.** Use `unknown` and narrow it. `// @ts-ignore` and `as any` are not
  allowed; `@ts-expect-error` only with a comment explaining why.
- Prefer `type` aliases and discriminated unions for domain states
  (e.g. `TicketStatus = 'waiting' | 'called' | 'served' | 'no_show'`).
- Explicit return types on exported functions.
- API request/response types are **derived from zod schemas in `shared/`**
  (`z.infer<typeof Schema>`), never duplicated by hand.

## Naming conventions

| Thing | Convention | Example |
| --- | --- | --- |
| Variables, functions | camelCase | `estimateWaitMinutes` |
| React components, types, interfaces, classes | PascalCase | `QueueCard`, `Ticket` |
| Constants and env var names | UPPER_SNAKE_CASE | `MAX_QUEUE_LENGTH`, `TABLE_NAME` |
| React component files | PascalCase `.tsx` | `QueueCard.tsx` |
| Other TS files | kebab-case `.ts` | `wait-time.ts`, `ticket-repository.ts` |
| Hooks | `use` prefix | `useBranchPulse` |
| Lambda handlers | `<resource>.handler.ts` | `tickets.handler.ts` |
| Tests | same name + `.test.ts(x)` | `wait-time.test.ts` |
| API paths | lowercase, kebab-case, plural nouns, versioned | `/v1/branches/{branchId}/tickets` |
| JSON fields | camelCase | `estimatedWaitMinutes` |
| Booleans | `is/has/can/should` prefix | `isOpen`, `hasActiveCounter` |
| Git branches | `feature/`, `fix/`, `chore/` + kebab-case | `feature/teller-console` |

Use the domain glossary in `product.md` consistently (Branch, Service, Ticket,
Counter, Pulse). Do not invent synonyms such as "queue item" for Ticket.

## Frontend: component-based

- Organize by **feature** (`features/queue/`, `features/dashboard/`), with shared
  pieces in `components/`.
- Function components and hooks only. No class components.
- Split **presentational** components (props in, JSX out, no data fetching) from
  **container** components/hooks that fetch data.
- Props typed with a named `type XxxProps`. Avoid prop drilling beyond two levels;
  use context or composition.
- Data fetching only via TanStack Query hooks that call the typed API client.
- Every data view handles **loading, empty and error** states.
- Accessibility: semantic HTML, labels on inputs, keyboard navigable, sufficient
  colour contrast.

## Backend

- Handlers are thin: parse -> validate -> call domain -> map response.
- Domain functions are pure where possible and receive dependencies (repositories,
  clock, id generator) as parameters so they are easy to test.
- Read configuration only through `backend/src/lib/config.ts`, which validates
  required env vars at cold start and fails fast if missing.

## Input validation

- Validate **all external input** at the boundary with **zod** schemas from `shared/`:
  path params, query strings, request bodies, and env vars.
- Frontend validates forms with the same schemas for user feedback, but the
  **backend is the source of truth** and always re-validates.
- Reject unknown fields (`.strict()`), enforce lengths, formats and enums.
- Never trust IDs from the client to imply authorization; check role and branch
  ownership on the server.

## Error handling

- Use typed application errors in `backend/src/lib/errors.ts`
  (e.g. `ValidationError`, `NotFoundError`, `ConflictError`, `ForbiddenError`).
- A single wrapper maps errors to HTTP responses. Unknown errors become `500` with a
  generic message; details go to logs only.
- Consistent response envelope:

  ```json
  { "data": { ... } }
  { "error": { "code": "TICKET_NOT_FOUND", "message": "Ticket not found", "requestId": "..." } }
  ```

- Never leak stack traces, AWS error messages or internal IDs to the client.
- Log with structured JSON (`level`, `message`, `requestId`, context). No personal
  data or secrets in logs.
- Frontend: show friendly messages, use an error boundary at app level, and retry
  idempotent GETs only.

## Unit testing

- **Vitest** for frontend and backend; **React Testing Library** for components.
- Required coverage focus: **all domain logic** (wait-time estimate, ticket state
  transitions, queue numbering) must have unit tests including edge cases.
- Handlers: test validation failures and error mapping with mocked repositories.
- Components: test behaviour from the user's point of view (render, click,
  expected text), not implementation details.
- Tests are deterministic: inject clock and random/id generators; no real AWS calls
  in unit tests.
- Target **80% line coverage on `backend/src/domain/`**; no hard target elsewhere.
- Tests run in CI on every pull request; a failing test blocks merge.

## Tooling and workflow

- ESLint (typescript-eslint, react-hooks plugin) and Prettier; lint must pass before
  merge.
- Conventional commit messages: `feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`.
- Work on short-lived branches and merge via pull request with at least one reviewer.
- Keep dependencies minimal; justify any new dependency in the PR description.

## Open decisions

1. Confirm Vitest (recommended) vs. Jest.
2. Confirm zod for validation (recommended) vs. another library.
3. CI provider: GitHub Actions (recommended) vs. Amplify build checks only.
4. Required PR reviewers and branch protection on `main`.
