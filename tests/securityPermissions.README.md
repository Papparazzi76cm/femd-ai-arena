# FEMD permission regression
This fixture-only test runs the exact Drizzle migration against an ephemeral PostgreSQL via PGlite. No real data, tokens, or network calls are used at runtime. Run `npm install --no-save --package-lock=false @electric-sql/pglite` in a temporary checkout, then `node tests/securityPermissions.database.mjs`.
The original competition-engine tests (`node scripts/test-knockout.mjs`) are unchanged.
