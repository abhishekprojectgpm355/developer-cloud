# PostgreSQL R5 Secret Scanner False-Positive Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5-R2` | **Date (UTC):** `2026-11-28` | **Status:** `EXCEPTION IMPLEMENTED — HELD AT DAG WALK (reflect-metadata)`

## 1. Exact False-Positive Diagnosis (`packages/database/dist/config.js`)

- **File:** `packages/database/dist/config.js` (`11,299` bytes, `SHA256=9F37EF993A9B96AAE08F262FF843154718146C7E8CE2C92507B65E1A10E9F004`), compiled from `packages/database/src/config.ts` (`11,147` bytes, `SHA256=E0D71A061110361BF552DEA773E96B93FC4D7CB82618F886C214936BAB8DD1E9`).
- **Exact Line & Surrounding JS (`L231`):** `return \`postgresql://${encodedUser}:${encodedPassword}@${config.host}:${config.port}/${encodedDb}?schema=${encodedSchema}\`;`
- **Exact Matched Span:** `postgresql://${encodedUser}:${encodedPassword}@` (`SECRET-URL-01`). Both credential components are variable references; zero literal credentials exist; no other scanner rules matched `config.js`.

## 2. Narrow Exception Design ([build-runtime-boundary.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/build-runtime-boundary.mjs))

- Defined `SECRET_SCAN_RULES` (`SECRET-KEY-01`, `SECRET-URL-01`, `SECRET-ENV-01`) with `/g` (`matchAll`) so every match in every file is evaluated individually.
- Defined `REVIEWED_FALSE_POSITIVE_EXCEPTIONS` bound to exact `ruleId` (`SECRET-URL-01`), exact `relPath` (`packages/database/dist/config.js`), exact `fileSha256` (`9F37EF99...`), and exact `matchedExpression` (`postgresql://${encodedUser}:${encodedPassword}@`). Any modified file hash, path, or expression fails closed.
