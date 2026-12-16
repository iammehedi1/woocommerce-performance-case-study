# Release notes

## v2.1.1: audit hardening (2026-12-17)

Audit hardening pass. No benchmark numbers or committed evidence changed.

### Fixed

- `wcpcs_tallest_ratio()` ignored landscape images because it started at 1.0; it now returns the tallest height/width ratio (after rounding) and falls back to 1.0 only when no attachment has dimensions or the rounded ratio is zero.
- `wcpcs_thumbnail_row()` now falls back to the active theme geometry when filter output is empty or sanitized to empty, and ignores non-scalar filter values without a PHP warning.
- `scripts/serve-dist.mjs` returns `400` for malformed percent-encoding instead of throwing an unhandled `URIError` and stopping the server.
- `benchmarks/summarize.mjs` validates `LAB_THEME` as a slug, validates Lighthouse/interaction/CLS-trace inputs before replacing `benchmarks/results/<theme>/`, checks CLS-trace before/after run counts, and splits `versions.txt` on CRLF or LF.
- `package.json` and `package-lock.json` now carry the 2.1.0 version already in the CHANGELOG and tag (including both root lockfile version fields).
- `site/lib.mjs` `ticks()` no longer collapses tiny or large-offset narrow ranges into duplicate ticks; it rounds relative to the step's decimal order.

### Checks run

Locally (macOS, Node 24.24.0, PHP 8.6.0, no Docker):
- `npm run test:unit`: 22/22 pass (statistics, summarizer gates, page helpers, package and lockfile version, dev server)
- `php -l mu-plugins/*.php fixtures/seed.php tests/php/*.php`: no syntax errors
- `php tests/php/thumbnail-row-test.php`: 19/19 pass
- `.venv/bin/shellcheck scripts/*.sh benchmarks/*.sh`: pass
- `.venv/bin/actionlint`: pass
- `npm run build:site`: built `dist/index.html` (storefront, ipsum); README unchanged by the build
- `node scripts/verify-site.mjs http://127.0.0.1:11001/woocommerce-performance-case-study/`: desktop 1440x900 and mobile 390x844 ok (assets, no overflow, skip link, theme and before/after switches by keyboard with focus ring, alt text)

Not run locally: `docker compose config -q` (Docker is not installed), and the CI `lab` job (Playwright purchase path, CLS trace, Lighthouse CI, interaction benchmark, summarize against a real lab). `npm ci` was not rerun locally; `package-lock.json` changed only in the top-level version metadata.

## v2.1.0: load CLS under 0.1 on both themes

Lab run [49858797684](https://github.com/iammehedi1/woocommerce-performance-case-study/actions/runs/49858797684) on commit d7c28fc. The committed `benchmarks/results/` are that run's artifacts, copied unchanged; README tables are generated from them.

### Root cause

- After round 2, the trace showed the remaining load CLS (Storefront 0.104, Ipsum 0.107) was still FlexSlider's init timeout: round 2 sized the slides to 100cqi before it, but FlexSlider also floats the slides inside its 100 ms timeout. Until that timeout the slides stacked vertically instead of sitting side by side, so the summary/content left the viewport and the thumbnail row and content came back about 100 ms later. The trace entries (`div.summary.entry-summary` / main column, then `ol.flex-control-thumbs`) account for nearly all of the measured CLS.
- The thumbnail-row `::after` reservation was keyed to `:not(:has(.flex-viewport))`, so it was removed as soon as FlexSlider inserted `.flex-viewport`, before the thumbnail row was in its final layout.

### Fix

- Gallery CSS now gives slides `float: left` with `width: 100cqi` up front, the layout FlexSlider writes later.
- The thumbnail-row reservation lasts until `.flex-control-thumbs` exists; theme geometry is unchanged.
- PHP unit test covers the generated gallery CSS (slide sizing/float, reservation selector and geometry).

### Honest outcome

- Measured (Lighthouse medians, same Lab method): Storefront 0.108 to 0.0001, Ipsum 0.277 to 0. Load CLS is now under 0.1 on both themes.
- The existing Ipsum interaction benchmark shift while changing a variation (0.0166 to 0.0197 shift total, add to cart moved 0 px) is a `hadRecentInput` entry outside load CLS and is not addressed here.

### Checks run

Locally (macOS, Node 24, PHP 8.6, no Docker):
- `npm run test:unit`: 14/14 pass
- `php -l mu-plugins/*.php fixtures/seed.php`: no syntax errors
- `php tests/php/thumbnail-row-test.php`: 11/11 pass
- `.venv/bin/shellcheck scripts/*.sh benchmarks/*.sh` and `.venv/bin/actionlint`: pass
- `npm run build:site`: built dist/index.html (storefront, ipsum); README results block unchanged
- `node scripts/verify-site.mjs http://127.0.0.1:11001/woocommerce-performance-case-study/`: desktop 1440x900 and mobile 390x844 ok (assets, no overflow, skip link, theme and before/after switches by keyboard with focus ring, alt text)

Not run locally: `docker compose config -q` (Docker is not installed; CI `static` runs it), and the CI `lab` job (Playwright purchase path, CLS trace, Lighthouse CI, interaction benchmark). Those run when the change is committed/enabled by CI.

## 2026-12-16: v2.0.0, two themes, traced CLS, statistics

Lab commit (code that produced the committed numbers): `cf5818c` on branch `lab-r2`, merged to `main` unchanged in plugin, fixtures, lab and benchmark scripts.
Lab run: https://github.com/iammehedi1/woocommerce-performance-case-study/actions/runs/49790536781 (success: `lab (storefront)`, `lab (ipsum)`, 15 Lighthouse / 7 interaction / 5 traced loads per variant).
Later commits change only the page, README, CI checks, CHANGELOG and version; the release commit SHA and its CI run are in the GitHub release.

### Correction to round 1

The 2026-12-09 numbers were labelled Storefront but measured on Ipsum (WordPress's default block theme). `wp theme install storefront` exited 0 without installing anything on WordPress 7.2 + WP-CLI 2.12, and nothing checked the active theme. The lab now installs Storefront 4.6.2 from its zip, pins WordPress 7.2.0, WP-CLI 2.12.0 and WooCommerce 11.3.2, and fails when the active theme is not `LAB_THEME`. Round-1 files are in `benchmarks/results/archive/2026-12-09-round1/`.

### CLS: traced, partly fixed (honest outcome)

- Trace (`benchmarks/cls-trace.mjs`, sums match Lighthouse CLS): the load shift came from FlexSlider's init. It widens the slide container to `(slides × 200)%` and sizes slides in a `setTimeout(…, 100)`; for 100 ms the image box is container-wide and the content below leaves the viewport and returns.
- Fix: gallery is an inline-size container, slides get `width: 100cqi`; thumbnail row reserved with theme-aware geometry via `::after` padding.
- Result (medians, 15 runs, Mann-Whitney p < 0.001 on both): Ipsum 0.277 to 0.107; Storefront 0.108 to 0.104. Both still just above 0.1.
- What remains: the thumbnail row FlexSlider inserts (`ol.flex-control-thumbs`) still registers as a shift (about 0.08 to 0.09 per load). Not fixed in this round.
- Storefront simulated LCP is slightly worse after (3.77 s to 3.84 s, p < 0.001); image transfer drops 894 to 268 KiB. Ipsum LCP 9.08 s to 7.96 s.
- Add to cart movement while choosing a variation: 134 px to 0 (Storefront), 144 px to 0 (Ipsum).

### Checks run

Locally (macOS, Node 23, PHP 8.6, no Docker):
- `npm run test:unit`: 14/14 (statistics vs scipy/NumPy reference values, page helpers)
- `php tests/php/thumbnail-row-test.php`: 7/7; `php -l` on the plugin
- `.venv/bin/shellcheck scripts/*.sh benchmarks/*.sh`, `.venv/bin/actionlint` (pip `shellcheck-py`, `actionlint-py`)
- `node site/build.mjs` from the committed results; `node scripts/verify-site.mjs http://127.0.0.1:11002/woocommerce-performance-case-study/`: desktop 1440x900 and mobile 390x844 ok (assets, no horizontal overflow, skip link first, theme and before/after switches by arrow keys with a 3 px focus ring, alt text with numbers, named scroll regions)

In CI only (GitHub Actions `ubuntu-latest`, Docker Compose), Lab run 49790536781:
- WordPress 7.2.0 + WooCommerce 11.3.2 + Storefront 4.6.2 or Ipsum 1.0, active theme asserted
- Playwright purchase path in before and after modes (keyboard, touch, Clear, 44 px targets)
- Markup check, CLS trace, Lighthouse CI 15 interleaved runs per variant, interaction benchmark 7 runs per variant, summarizer equal-conditions gate

Failed runs during the round (fixed): CI 49773046458 (shellcheck SC2129 in `lab-up.sh`), Lab 49773046320 storefront cell (the new active-theme assert caught the silent Storefront install failure).

### Publication and verification

- Identity checked as `iammehedi1` before every push; scrub grep run (hits are loopback, placeholders and the lab-only DB password).
- Release commit `722cfa3` (tag `v2.0.0`): CI https://github.com/iammehedi1/woocommerce-performance-case-study/actions/runs/49845670116 success; Pages https://github.com/iammehedi1/woocommerce-performance-case-study/actions/runs/49845670069 success. A confirmation Lab run on `main` (49845670000) started with the push; its numbers are not the committed ones.
- Published URL verified: `curl` 200 for the page, stylesheet, summary JSON, median-run LHR, filmstrip frame and screenshots; `node scripts/verify-site.mjs https://iammehedi1.github.io/woocommerce-performance-case-study/` ok at 1440x900 and 390x844 (both themes, keyboard path, focus ring, no overflow).
- `impeccable detect` on the live page: 4 line-length notes (wide table captions, kept) and the cream background (kept as designed).

### Next

- Remove the remaining thumbnail-row shift (reserve the row inside FlexSlider's viewport build, or render the thumbnails server-side).
- Real-device timing (WebPageTest or a throttled device) next to Lighthouse's simulation.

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
