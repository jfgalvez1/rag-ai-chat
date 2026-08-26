# Retrieval failures log

Track patterns when Hit@K misses. Append after each eval run that has failures.

## How to use

1. Run `npm run eval:retrieval`
2. For each miss, inspect question vs retrieved pages
3. Add a short note below

---

## Template

```
### YYYY-MM-DD — Hit@K = XX%

- q00X: expected page N / got pages …
  - Cause: (annotation error | chunk split | phrasing | embedding miss)
  - Next: …
```

---

## Log

_No failures recorded yet._

### 2026-08-26 — Hit@4 = 96.0%

- q018: expected [85, 86, 87] / got p83, p84, p84, p83
  - Cause: (annotation error | chunk split | phrasing | embedding miss)
  - Next: …

