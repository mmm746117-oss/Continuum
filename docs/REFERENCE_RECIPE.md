# Using the corrected reference as a recovery recipe

This is a benchmark/reference, not a production API or package. The workload is fixed seeded 2048 × 2048 uint16, not arbitrary file processing.

- `bench/protocol-terrain.ts`: deterministic source, dependencies, tile reduction and byte layout.
- `bench/protocol-store.ts`: transactional frontier and immutable tile records, epoch fencing and atomic logical root.
- `bench/protocol-worker.ts`: one worker, bounded declared reservation, source identity and independent golden verification.
- `bench/protocol_oracle.py`: independent scalar output oracle.
- `demo/protocol/`: manual, guided and one-tap batch laboratory.
- `tests/protocol-browser-test.py`, `tests/protocol-fault-matrix.py`, `tests/protocol-batch-test.py`: regression harnesses; see their corresponding Actions runs.

## Transferable invariants

1. Bind identity to inputs, encoding, operator and version. Reject unknown identities rather than reusing data.
2. Admit memory before allocating declared work buffers. Release reservations on errors and success; distinguish reservations from real process footprint.
3. Commit payload and recovery frontier together. Fence stale writers with a transactional ownership epoch.
4. Keep the previous published root readable until the new generation is complete and verified. Keep committed records immutable.
5. Verify persisted source and output bytes before trusting them; a self-consistent modified checksum is not sufficient for the fixed oracle.
6. Reuse unchanged dependencies; replay only the uncommitted unit. Separate real OS process loss, explicit transaction abort and simulated cutpoints.
7. Export a canonical stream in deterministic order and verify off-device. Report physical export memory/time separately.

## Reproduce locally

Use the repository's build commands and generate the independent golden JSON:

```sh
npm install --ignore-scripts
npm run build
python bench/protocol_oracle.py
cp bench/results/protocol-oracle.json dist/protocol/oracle.json
python -m http.server 8000 --directory dist
```

Open http://localhost:8000/protocol/ in a supported browser. The corrected lab can run Full batch tests in isolated databases; the native host's report export is through its Share trace bridge. Do not delete website data to resume existing work. For CI use the pinned browser installation and workflow commands. See [M0 closeout](planning/M0_CLOSEOUT.md) for limitations.

Adapting this recipe requires a workload-specific identity, real dependency map, independent oracle, admission accounting including ingress/export, storage/eviction policy and host capability checks. No promise of general-purpose correctness or supported production platforms.
