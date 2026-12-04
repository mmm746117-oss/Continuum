# Continuum · M0 reference experiment

**Version 0.0.1 — partial feasibility work, not a public library.**

This repository preserves the uploaded Astra `MASTER_PLAN.md` verbatim. The complete planning dossier was not present in the accessible attachments or Library search. This is a provisional implementation of the small raw Worker/IndexedDB reference only. It does not replace the original ROADMAP.md, ARCHITECTURE.md, BENCHMARKS.md or AGENTS.md. Restore those exact files before freezing the experiment or comparing baselines. Merge the local status and decisions into the originals rather than silently overwriting them.

## Run

Node 22, Python 3.12+ for automated browser tests. Precompiled static files are included in `dist/`.

```sh
npm install --ignore-scripts
npm run build
node --test tests/kernel.test.mjs
python -m http.server 8000 --directory dist
```

Open `http://localhost:8000/` on the same machine. For an iPad, serve the built files at a stable HTTPS origin (for example GitHub Pages). Plain LAN HTTP may lack secure-context features required by the experiment. Opening `index.html` as a file is not supported; module workers, service workers and persistent storage need a supported origin.

## Browser test harness

```sh
pip install playwright==1.57.0
python -m playwright install --with-deps chromium
python tests/browser_test.py
```

Set `CHROMIUM_PATH` only if selecting an installed, permitted browser. The runner creates a disposable profile, exercises worker termination and transaction aborts, restarts Chromium with the same profile offline, and tests stale-writer fencing, old-root visibility, corruption detection and verification. This test was authored but could not be executed locally because Chromium returned `ERR_BLOCKED_BY_ADMINISTRATOR` on the local test server. No browser results are claimed. The browser process restart in this harness is graceful; physical force termination is a separate test.

## GitHub Actions and iPad

1. Create a private or public repository you control (Pages availability depends on your GitHub plan and repo visibility).
2. Upload the contents of this directory, including `.github` (do not upload only the ZIP).
3. Open Actions → M0 provisional reference qualification and run the tests. Read the log and download `m0-browser-evidence` if produced.
4. To host the demo, select Settings → Pages → Source: GitHub Actions, then manually run the workflow with `deploy_pages` enabled. Deployment is gated on the tests passing.
5. Open the resulting HTTPS URL on the M1 iPad. Follow `docs/DEVICE_TEST.md`.

No repository has been created, no workflow executed remotely and no site deployed by this session. The workflow is configuration supplied for the user/next agent, not remotely validated.

## Scope

- 2048² signed 16-bit little-endian deterministic raster, 128² maximum tile dimensions, six fixed 2× reductions, little-endian min/max pairs.
- 256 source tiles (8 MiB), 87 output tiles (5,591,040 bytes). One edited source tile gives six affected work keys. Old output root remains visible until a single IndexedDB transaction moves the root.
- Source tile writes and staging frontier, output tile writes and computation frontier are committed together. Generation identity uses a fixed versioned fixture/operator key, and stored tiles have SHA-256 digests. This is not a general external-file identity or manifest implementation.
- One active writer is enforced at the commit frontier by monotonically incremented epochs, not by exclusive computation. Superseded workers may compute but cannot commit. Only the fixed two generations are implemented.
- Managed reservation is conservative payload arithmetic, including a factor of four for explicit working buffers, verification and storage handoff. It is not measured process memory, native allocation, or a validated browser accounting guarantee. Test oracle uses a separate execution and is not part of the processing budget. Node tests deliberately keep all tiles in memory to verify kernels only.
- Strict IndexedDB durability is requested and required; if not supported, the implementation fails instead of claiming resumability. It does not protect against origin eviction, manual clearing, filesystem failure, or all power loss.

No Durably or Icechunk adapter, production `src/`, 512 MiB trial, generalized library, SDK, publication, or confirmed performance advantage. The full experiment remains subject to Astra's existing investment gates.
