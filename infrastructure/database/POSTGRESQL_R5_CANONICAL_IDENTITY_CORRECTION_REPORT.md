# PostgreSQL R5 Canonical Identity Correction Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A Final Baseline Closure` | **Date (UTC):** `2026-11-29`  
**Modified Scripts:**
- [`build-runtime-boundary.mjs`](file:///d:/developer-cloud/infrastructure/database/scripts/build-runtime-boundary.mjs)
- [`test-runtime-boundary.mjs`](file:///d:/developer-cloud/infrastructure/database/scripts/test-runtime-boundary.mjs)

---

## 1. Script Snapshots & Hashes

| File | Before SHA-256 | After SHA-256 | Rollback Snapshot |
| --- | --- | --- | --- |
| `build-runtime-boundary.mjs` | `D672DA2017A183144D568966CA0D7EF301E57D27FA020F62EA98ECF05EC20A54` (`15,969` B) | `2C06869442EB9D59176148B8FE9FD7A923526FFE81C73D83950B17F25F4FE9E0` (`16,286` B) | `infrastructure/security/reports/r5-a-final-baseline-script-snapshot/` |
| `test-runtime-boundary.mjs` | `A04AECE904F81F89FBCECD644C9C22977DBC46450FF8063EC24ACAAD48990781` (`28,604` B) | `3EBBD6B191D568E339BA1852C8D6083B87029B600D071190768E8669EB251742` (`35,202` B) | `infrastructure/security/reports/r5-a-final-baseline-script-snapshot/` |

---

## 2. Canonical Identity Implementation

Added shared `toCanonicalIdentity(canonicalPath, platform = process.platform)` in `build-runtime-boundary.mjs`:

```javascript
export function toCanonicalIdentity(canonicalPath, platform = process.platform) {
  if (platform === 'win32') {
    return canonicalPath.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
  }
  return canonicalPath;
}
```

- **Windows (`win32`):** Normalizes only the leading drive letter (`d:\` → `D:\`) so `resolveTrustedRoot` and `fs.realpathSync()` junction targets share identical canonical identities without blindly lowercasing path segments.
- **Linux (`linux`):** Returns `canonicalPath` unchanged, preserving case-sensitive POSIX path identities.
- **Applied to:** `visitedDirs`, `activeDirs`, `uniqueCanonicalFiles`, and `resolveTrustedRoot` comparison.
- **Preserved:** Original logical paths (`full`, `relPath`) for `REVIEWED_FALSE_POSITIVE_EXCEPTIONS` and reporting; trusted-root validation, containment, cycle detection, and fail-closed error handling remain intact.

---

## 3. Targeted Regression Tests (`11/11 PASS`, `1,738.50ms`)

| Test / Suite | Scope | Type | Result |
| --- | --- | --- | --- |
| `1`, `2 & 3`, `5`, `Test A`–`D` | 8 packaging controls | Real/Synthetic FS | ✅ `7/7 PASS` |
| `R5-A-R5-R1` | 14 containment assertions | Real Windows FS/Junctions | ✅ `PASS` |
| `R5-A-R5-R2` | `SS-01`..`SS-16` secret scanner | Real Windows FS/Junctions | ✅ `PASS` |
| `R5-A-R5-R3` | `GT-01`..`GT-12` (strengthened `GT-04` with exact `uniqueCanonicalDirs = 23`) | Real Windows FS/Junctions | ✅ `PASS` |
| `CI-01` | Windows `d:\` vs `D:\` normalized; non-drive path case preserved | Unit (`win32`) | ✅ `PASS` |
| `CI-02` | Linux differently cased paths remain distinct | Parameterized (`linux`) | ✅ `PASS` |
| `CI-03`, `CI-04`, `CI-05` | Lowercase `d:\` root + NTFS junction (`D:\`): `repeatedCompletedDirRefs=1`, `uniqueCanonicalDirs=22`, `uniqueCanonicalFiles=19`, `filesInspected=19` | Real Windows FS/Junction | ✅ `PASS` |
| `CI-06` | External junction rejected under lowercase `d:\` root | Real Windows FS/Junction | ✅ `PASS` |
| `CI-07` | Active ancestor cycle rejected under lowercase `d:\` root | Real Windows FS/Junction | ✅ `PASS` |
| `CI-08` | Path-specific `config.js` exception restricted to approved `relPath` | Real Windows FS | ✅ `PASS` |
| `CI-09` | Shared target containing synthetic secret rejected | Real Windows FS/Junction | ✅ `PASS` |
| `CI-10` | Independent scans use fresh traversal state (`17` files each) | Real Windows FS | ✅ `PASS` |
