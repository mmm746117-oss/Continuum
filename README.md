# Continuum

An experimental, offline-first reference for building recoverable local artifacts under a managed-memory budget.

**M0 feasibility experiment · v0.0.1 · not a released library.**

The browser lab builds a deterministic terrain min/max pyramid, commits tile data and recovery progress together, resumes interrupted work, and verifies the completed output against an independent byte-exact oracle. A single source-tile edit affects six output tiles.

## Run locally

Requires Node.js 22. Run:

```sh
npm install --ignore-scripts
npm run build
node --test tests/kernel.test.mjs
python -m http.server 8000 --directory dist
```

Open `http://localhost:8000/` on the same machine. Mobile devices require a supported, stable HTTPS origin; opening the HTML as a file is unsupported.

## Browser tests

Requires Python 3.12+ and a supported Playwright host (CI uses Ubuntu 24.04).

```sh
pip install playwright==1.57.0
python -m playwright install --with-deps chromium
python tests/browser_test.py
```

The harness uses Playwright-managed Chromium by default. `CHROMIUM_PATH` is an optional explicit executable override.

## Test on iPad

1. Check the [qualification workflow](https://github.com/mmm746117-oss/Continuum/actions/workflows/qualification.yml).
2. Under Settings → Pages, select GitHub Actions as the source.
3. Run the workflow with `deploy_pages` enabled.
4. Open the deployed HTTPS URL in Safari and follow the [device test guide](docs/DEVICE_TEST.md).

## Status and limitations

Node kernel tests and Chromium reference recovery passed; preliminary physical iPad Safari and LiveContainer WKWebView exercises demonstrated the fixed two-generation terrain fixture. Durably browser and native Icechunk terrain recovery also passed in CI. Icechunk's tested WASM custom storage integration is blocked. The exploratory paired browser benchmark favors the raw reference, but the alternatives have different durability and lease semantics. Managed memory refers to cooperative buffer reservations, not total browser memory. Strict IndexedDB durability is required and does not guarantee survival of storage eviction or every power loss. Real storage-exhaustion recovery remains unverified. Only the fixed two-generation terrain fixture is implemented.

**Investment decision: HOLD at M0.** See the [reference recipe](docs/REFERENCE_RECIPE.md) and [M0 evaluation](docs/planning/M0_EVALUATION.md). No standalone SDK or adoption claim.

See [developer notes](docs/planning/PROJECT_STATUS.md) and [test evidence](bench/results/) for the current feasibility gate. No production SDK or performance advantage is claimed.
