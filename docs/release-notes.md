# Release notes

## 2026-12-09: first published case study

Benchmark commit (lab run that produced the committed numbers): `3484ff3c67a6e086eeeb78e687cc05bba72decf8`
CI run: https://github.com/iammehedi1/woocommerce-performance-case-study/actions/runs/48342804802 (success: `static` and `lab` jobs)
Case study: https://iammehedi1.github.io/woocommerce-performance-case-study/

The release commit adds the downloaded `benchmark-evidence` artifact under `benchmarks/results/`, the README results, a limits line about the remaining CLS, and a text-measure fix on the static page. It does not change the plugin, fixtures, tests or benchmark scripts, so the numbers above still describe the code in this repo. The CI run on the release commit re-runs the whole lab; the committed numbers come from run 48342804802.

### Result (lab, synthetic fixture)

- Add to cart moved 144 px during variant selection before, 0 px after (median of 5 interaction runs).
- Lighthouse medians (7 runs per variant): CLS 0.232 to 0.162, LCP 9.23 s to 8.04 s, image transfer 944 KiB to 276 KiB, score 60 to 65.
- Total Blocking Time 6 ms to 10 ms: within noise for simulated throttling.
- Partial win: load CLS is still above 0.1 and the remaining shift was not traced.

### Checks run

Locally (macOS, Node 23, PHP 8.6, no Docker):
- `php -l` on `mu-plugins/wcpcs-mobile-variant.php` and `fixtures/seed.php`
- `npm run test:unit` (stats helpers): 3/3 pass
- `node site/build.mjs` from the committed results
- `node scripts/verify-site.mjs` against the build served under `/woocommerce-performance-case-study/` on 127.0.0.1: desktop 1440x900 and mobile 390x844 ok (assets, no horizontal overflow, skip link, before/after switch operated by keyboard with visible focus, alt text with numbers)
- `impeccable detect` on the rendered page: only the cream-background note remains (kept as designed)

In CI only (GitHub Actions `ubuntu-latest`, Docker Compose):
- `static` job: PHP lint, unit tests, site build, `docker compose config`
- `lab` job: WordPress 7.2 + WooCommerce 11.3.1 + Storefront seeded with the synthetic catalog; Playwright variant tests in before and after modes (keyboard path, touch path, Clear path, 44 px targets in after mode); markup check; Lighthouse CI interleaved 7 runs per variant; interaction benchmark 5 runs per variant; summarizer refuses unequal conditions

Fixed during release:
- Run 48341442485 failed: the add-to-cart assertion looked for `.woocommerce-message`, but WooCommerce 11 renders the notice as a `role="alert"` banner. The page snapshot showed the item was added. The test now asserts the alert by role (commit `3484ff3`); the next run passed.

### Publication and verification

- Publication: public repo `iammehedi1/woocommerce-performance-case-study`; identity checked as `iammehedi1` before every push. Pages deploys from Actions.
- Verification of the published URL is recorded in the lead's final report after the release commit deploys.

### Not verified

- Field data from real shoppers; any theme other than Storefront.
- WooCommerce was never run locally (no Docker on the build machine).
