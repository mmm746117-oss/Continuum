# Local experimental alpha.2 acceptance checklist

This is a bounded deliverable under the revised experimental roadmap, not the original M0 investment clearance or a public SDK release.

- Required: current Chromium Core API, ZIP oracle, Studio UI, 128 MiB scale and actual packed browser consumer regression.
- Required: independently checked 512 MiB synthetic scale result with an 8 MiB declared buffer budget, or explicitly record why the size is unsupported and limit the release claim to tested scale.
- Compatibility: Firefox and Playwright WebKit reports. Fail closed if strict IDB or required platform capabilities are absent; document failures, not fallback to relaxed durability. Desktop WebKit is not iPad Safari.
- Required for iPad claim: one actual Safari Core Studio self-test report, not the earlier M0-only physical reports. This five-case smoke demonstrates local Core only; no need to rerun original guided/batch tests or do a manual large-file run.
- Deliver: versioned private tarball, SHA-256, build commit metadata, integration guide, tested-host table and explicit limitations. No registry publish, license grant, production support or independent adoption claim.
- Stop adding speculative features once these checks are resolved and document the local alpha as complete for its tested scope. External application integration, full metadata scaling, original terrain flagship, standalone signing, OS power-loss durability and public licensing remain separate decisions.

Current prior results: Core/Studio/128 MiB workflow 47461638923, Pages 47461638768 and original reference 47461638780 succeeded. 512 MiB run 47462186389 in progress at review. Alpha.2 package and compatibility checks pending.
