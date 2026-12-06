# Continuum Next — public developer preview handoff

Status: **ENGINEERING PASS / PUBLIC DISTRIBUTION HOLD**. Owner decisions are required before changing licensing, package identity or registry settings.

## Qualified baseline

- Version: 0.2.0-alpha.2; package: continuum-next-experimental.
- Exact qualified source: d8e3643e3f07f4ee6df39e62ab1fb0ef786b708b.
- [Qualification run](https://github.com/mmm746117-oss/Continuum/actions/runs/47571188583): 9/9 jobs successful.
- [Artifact](https://github.com/mmm746117-oss/Continuum/actions/runs/47571188583/artifacts/15953929006): 45 files, 56,744-byte tarball, SHA-256 ce9a2dff890a6892115769edab81e2a7d535520aff35f362d44c0f123cf046c9. Save before March 5, 2027.
- Repository is already public; default branch main remains untouched. The SDK package is private/UNLICENSED. No LICENSE, LICENSE.md or next/LICENSE was found at the checked paths. Visibility is not permission to redistribute. Do not interpret the qualified artifact as a public license grant.

## Owner approval

- [ ] Choose licensing and scope: MIT or another approved open-source license for Next, explicit proprietary evaluation terms, or dual licensing after review. Confirm ownership and any third-party contributions/notice obligations before applying a license.
- [ ] Choose distribution: GitHub-only preview, npm prerelease plus GitHub, or private/commercial distribution. Verify registry name availability and ownership before selecting any npm identity; no credentials in repository.
- [ ] Approve public developer-preview positioning, without SLA, production guarantee or universal performance claim.
- [ ] Approve supported-platform statement: Node 22 native CI on Linux/Windows/macOS; secure-context browser CI Chromium/Firefox/WebKit; optional capabilities detected at runtime. Physical iPad is not certified.
- [ ] Establish a private vulnerability reporting route before inviting public use. Never ask users to post tokens, caches or private input data publicly.

Recommended adoption-first option: MIT (Next only, subject to ownership review), GitHub prerelease first, npm prerelease optionally after name/namespace confirmation. If selling license access is a priority, do not default to MIT; choose proprietary evaluation terms instead. No decision is recorded as approved here.

## Release execution after approval

1. Create a dedicated release-preparation branch from the qualified implementation plus approved docs. Preserve main and both frozen private artifacts.
2. Apply the selected license and notices only to authorized code; update package metadata, files allowlist, README and package-consumer assertions for that scope. If public npm is chosen, remove private:true only on the approved release configuration. Do not repurpose the existing qualified tarball as licensed public distribution.
3. Run exact-byte candidate gate again on final public-config package. Require passing native/browser, asset consumer and strict TypeScript qualification with matching source and digest.
4. Review packed files, confirm rights, package identity, checksums and supported-platform claims. Create a prerelease tag and release notes for the verified commit. If npm is approved, publish the tested tarball with an explicit non-latest prerelease dist-tag and registry authorization. No automatic publication on arbitrary pushes.
5. Verify installed public artifact against the qualification digest, document issues and feedback route, preserve a rollback path. Do not claim stable 1.0 compatibility until API policy and field use justify it.

## Draft release notes (not published)

**Continuum Next 0.2.0-alpha.2 — developer preview**

Persistent content-addressed execution for deterministic binary graphs, fixed-chunk streams and indexed DAGs. Designed for recoverable incremental workloads, with atomic internal publications, verified exports, optional worker executors and bounded managed buffers.

Highlights: TypeScript declarations for core/native/browser entry points; SQLite WAL storage with schema checks and capacity-failure recovery; IndexedDB and optional OPFS; local trusted-worker execution; no-clobber native exports; independently verified asset bundling example.

Evidence: six native/browser environments, strict TypeScript resolution, exact-package verification, native storage/network/CLI regression and real/mixed asset consumer tests. Prior workload-specific tests reached 2 GiB native input and one million indexed nodes. These results do not imply whole-process RAM limits, fastest performance, physical-device certification or tolerance of hostile caches, arbitrary internet clients, storage eviction or sudden power loss.

Experimental API; back up caches before upgrading; do not mix client versions. Public distribution terms and final public package identity are pending owner approval.

## Competitive improvements after alpha.2
The alpha.2 baseline above remains the last frozen qualified package until the new [alpha.3 exact candidate gate](https://github.com/mmm746117-oss/Continuum/actions/runs/47589344087) succeeds. Alpha.3 adds guarded output retrieval, full resident action-record validation, opt-in native metadata hashing, one-call graph delivery and native atomic graph-to-file export. Comparative evidence and limitations are in NEXT_RELEASE_GATE.md. Do not publish or advertise alpha.3 as qualified while the gate is pending. No licensing or public distribution approval has been recorded.
