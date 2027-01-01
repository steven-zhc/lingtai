# Event store and database tests

Read [ADR 0115](../../doc/decisions/0115-unit-gates-integration-follows.md) before changing tests or connections.

- Integration uses a fresh SQLite file by default. `packages/event-store/test-support/teardown.ts` creates and removes it for the run; tests never read the operator's machine config or log.
- Put files that assert Postgres behavior on `ON_POSTGRES` in `test/postgres.ts`, with a reason. `unit/on-postgres.test.ts` checks the list. Wrap those tests in `describe.skipIf(!postgresUnderTest())` so a missing test URL is an explicit skip.
- Tests that only record events can use `createMemoryEventStore()` from `@lingtai/event-store/memory`. The shared contract covers that store and the real stores.
- Set `LINGTAI_TEST_DATABASE_URL` in the test process for Postgres tests, pointing to a separate test database through a direct or session connection (ADR 0115). Current code accepts a pooled test URL with `LINGTAI_TEST_DIRECT_DATABASE_URL`, but the waker uses that companion only when hostname and database path match; otherwise it falls back to the pooled URL. This support does not relax the test rule.
- Do not put the integration half in a ticket's *Done when* or run it during ticket work.
- Change `contract.prisma`, then run `pnpm contract:emit`; do not edit its emitted contract by hand.
