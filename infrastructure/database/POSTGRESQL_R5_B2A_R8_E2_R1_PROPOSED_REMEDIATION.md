# PostgreSQL R5-B2A-R8-E2-R1 Proposed Remediation (Design Only)

**Status:** `DESIGN ONLY — NOT IMPLEMENTED`  
**Trigger:** `ACTUAL_CONFIG_SOURCE_URI_UNAVAILABLE`

## 1. Objective

Because `Test-SlsaSourceMappingPolicy` rejected `$cs.uri` with a static error string and `task-2639` exited before writing the SLSA file, we cannot yet distinguish whether the live `docker.io/library/node@sha256:873f586f...` SLSA statement uses a benign equivalent Git URI format (e.g. `git+https://github.com/nodejs/docker-node`, `https://github.com/nodejs/docker-node.git`) or an unexpected/empty source URI.

## 2. Narrowly Scoped Diagnostic Mechanism (For Future Authorized `R8-E2-R1` / `R8-E3` Execution)

Create a new versioned script (`run-gate2-attestation-r8e2-r1.ps1`, preserving all 11 existing frozen scripts byte-for-byte) with a structured, sanitized diagnostic capture on `Test-SlsaSourceMappingPolicy` failure:

1. **Preserve all upstream verification gates:**
   - Keep `Assert-SafeOutputDirectory`, `Get-RegistryPullTokenBounded`, `Invoke-RegistryBlobGetBytes`, and `Invoke-AttestationByteVerification` (exact descriptor size, SHA-256, UTF-8, JSON, subject digest, `predicateType`) completely unchanged.
2. **Capture only sanitized source-identity fields on policy rejection:**
   - Before throwing in `Test-SlsaSourceMappingPolicy`, strip any `userinfo` or `?query` from `$uri` if parseable as `[System.Uri]` (never log tokens, headers, or signed redirect URLs; truncate to max 256 chars, printable ASCII only).
   - Emit a structured diagnostic record (e.g. `SLSA_SOURCE_DIAGNOSTIC: Uri=<sanitized_uri> | Scheme=<scheme> | Host=<host> | Path=<path> | Fragment=<fragment> | HasSha1=<bool> | EntryPoint=<sanitized_ep>`) to stdout/diagnostic object, then **re-throw** the strict rejection error.
3. **Never weaken or bypass policy:**
   - Preserve exact strict rejection (`throw "SLSA configSource.uri rejected by strict identity policy"`).
   - Never convert a rejected attestation into an accepted attestation.
   - Never write unvalidated/rejected attestation bytes into the accepted attestation output directory (`r5-b2a-node-slsa-provenance.json` remains unwritten on rejection).
   - Reject broad substring matching, wildcard repository acceptance, ambiguous URI normalization, and automatic fallback acceptance.

## 3. Offline Verification Requirements Before Any Future Live Run

1. Positive offline test: exact `https://github.com/nodejs/docker-node` + commit + `24/bookworm-slim` passes with zero diagnostic error.
2. Negative offline test: mismatched/empty `configSource.uri` (including `https://github.com/nodejs/docker-node?token=secret` or `https://evil.example/nodejs/docker-node`) still **throws**, writes **0** files to `$OutDir`, and prints only the sanitized URI without query/userinfo secrets.
