# Analyzing a codebase

Work from the outside in. At each step note `component, kind, path:line`.

## 1. What is it made of

- Manifests: `package.json`, `pnpm-workspace.yaml`, `pyproject.toml`, `requirements.txt`, `pom.xml`, `build.gradle`, `go.mod`, `composer.json`, `Gemfile`, `*.csproj`.
- For each notable dependency, search for where it is imported. Report it as in use only if you find one.
- Deployment: `Dockerfile`, `docker-compose.yml`, `.github/workflows`, Terraform, Kubernetes, `vercel.json`, `serverless.yml`.

## 2. Where it starts

Look at `main`, `bin`, `scripts.start`, and the container command, then open that file. Also look for workers, scheduled jobs, queue consumers, and command-line entry points, which are easy to miss.

## 3. The API

Endpoints are often split between where a router is defined and where it is mounted. Join the prefixes.

| Stack | Where to look |
| --- | --- |
| Express, Fastify, Koa | `app.use(prefix, router)`, `router.get(...)`, `fastify.register(..., { prefix })` |
| Next.js | `app/**/route.ts`, `pages/api/**`, server actions (`'use server'`), `middleware.ts` |
| NestJS | `@Controller(prefix)` with `@Get()`, global prefix in `main.ts`, guards |
| Django, FastAPI, Flask | `urls.py`, `include()`, `APIRouter(prefix=)`, `include_router`, blueprints |
| Spring | `@RequestMapping` on class and method, security configuration |
| Laravel, Rails | `routes/*.php`, `config/routes.rb`, route groups and middleware |
| GraphQL, gRPC | schema files with resolvers, `.proto` files with service implementations |

For authentication, list the middleware that applies in order: application, router, route, then checks inside the handler. Distinguish *who are you* (authentication) from *may you do this* (authorization, including whether the record belongs to the caller).

## 4. Behavior behind it

From each handler, follow calls to services, then to data access and outside services. Dependency injection hides the target: find where the interface is bound. Note anything asynchronous (events, queues, webhooks), because the link between sender and receiver is usually a string.

## 5. Data

Read the schema source: Prisma, Drizzle, TypeORM, Mongoose, SQLAlchemy, Django models, JPA entities, or SQL migrations. With migrations, apply them in order; later ones change earlier ones. Record keys, required fields, and references. A field named `user_id` without a declared constraint is an inferred reference.

## 6. Trace one real request

Choose the request that matters most to the business, such as checkout or sign-in. Follow it from the user interface to the database and back, noting each call's `path:line`. This becomes the sequence diagram and usually exposes a component you missed.

## Useful searches

Search, then open the match. A search hit alone is not evidence, because it may be a comment or dead code.

- Outside services: SDK imports, `fetch(`, `axios`, `http.request`, base URLs
- Configuration: `process.env`, `os.environ`, `getenv`, `@Value`
- Async work: `emit(`, `publish(`, `queue`, `consumer`, `cron`, `schedule`
- Dead code: a file that nothing imports and no framework loads by convention

## What you cannot see

Say so when behavior depends on runtime configuration, feature flags, generated code, reflection, a private package, or infrastructure set up by hand.
