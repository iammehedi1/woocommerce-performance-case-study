# Changelog

## 2.1.1 (2026-12-17)

### Fixed

- **`wcpcs_tallest_ratio()` ignored landscape images.** It started at 1.0, so a product whose images are all wider than tall reserved a square box instead of the tallest height/width ratio. It now returns the tallest ratio and falls back to 1.0 only when no image has dimensions or the rounded ratio is zero. PHP test covers landscape and missing-dimension cases.
- **`wcpcs_thumbnail_row()` fallback and non-scalar filter values.** Empty or fully sanitized filter output now falls back to the active theme's geometry instead of the block-theme defaults, and non-scalar filter values are ignored without a PHP warning. PHP test covers both.
- **`scripts/serve-dist.mjs` crashed on malformed percent-encoding.** An invalid UTF-8 escape raised an unhandled `URIError` and stopped the local server. It now returns `400` and keeps serving. Node test covers a malformed request followed by a valid one, including startup and exit error paths.
- **`benchmarks/summarize.mjs` path traversal and destructive cleanup.** `LAB_THEME` was used directly in the results path and `rmSync` ran before input validation, so a path-like theme or a failed equal-conditions/count gate could delete results. `LAB_THEME` is now restricted to a slug, all inputs (Lighthouse conditions and counts, interaction counts, CLS-trace counts) are validated before the results directory is replaced, and `versions.txt` handles CRLF. Node test covers traversal, every gate failing while existing results survive, trace count mismatch, and CRLF normalization.
- **Metadata version.** `package.json` and `package-lock.json` said 2.0.0 while the latest release was 2.1.0 (tag `v2.1.0`, CHANGELOG 2.1.0). Both package and both lockfile root version fields now say 2.1.0; a unit test checks them against the latest released CHANGELOG heading.
- **`site/lib.mjs` `ticks()` collapsed narrow ranges.** Fixed 10-decimal rounding turned small and large-offset narrow ranges into duplicate ticks; it now rounds relative to the step's decimal order. Unit tests cover both the tiny range and a 1e10-offset narrow range.

## 2.1.0 (2026-12-16)

### Fixed

- **Remaining load CLS on both themes.** After round 2 the trace showed the rest was FlexSlider's 100 ms init timeout: slides were sized before it but only floated inside it, so until then they stacked vertically, pushing the thumbnail row and content out of the viewport and back. The mu-plugin now floats slides (`width: 100cqi`, `float: left`) up front and keeps the thumbnail-row reservation until FlexSlider inserts `.flex-control-thumbs` instead of dropping it when `.flex-viewport` appears.
- PHP unit test covers the generated gallery CSS (slide sizing/float, reservation selector and geometry). Lab run 49858797684 measured load CLS at 0.0001 (Storefront, was 0.108) and 0 (Ipsum, was 0.277).

## 2.0.0 (2026-12-16)

### Fixed

- **Wrong theme in round 1.** The published numbers were labelled Storefront but measured on Ipsum, the WordPress default block theme: `wp theme install storefront` exited 0 without installing anything. `lab-up.sh` now installs Storefront from its wordpress.org zip, pins WordPress 7.2.0, WP-CLI 2.12.0, WooCommerce 11.3.2 and Storefront 4.6.2, and fails if the active theme is not `LAB_THEME`. Round-1 files moved to `benchmarks/results/archive/2026-12-09-round1/`.
- **Remaining load CLS.** Traced to FlexSlider's init: it widens the slide container to `(slides × 200)%` and sizes slides only after a 100 ms timeout. The mu-plugin now makes the gallery an inline-size container and sets slides to `width: 100cqi` up front.
- **Thumbnail-row reservation** used Storefront numbers on every theme and a margin that collapsed with the gallery's. It is now a `::after` padding with Storefront or `woocommerce.css` geometry chosen by template, filterable via `wcpcs_thumbnail_row` (output sanitized to CSS length characters). Thumbnail images get a 1:1 aspect ratio before they load.
- Benchmark artifacts now include the raw Lighthouse reports (`upload-artifact` skipped the hidden `.tmp/` directory).

### Added

- Lab matrix over two themes (Storefront, Ipsum), 15 interleaved Lighthouse runs per variant.
- `benchmarks/cls-trace.mjs`: layout-shift sources with previous/current rects plus an event timeline (image loads, FlexSlider viewport and thumbnails, fonts, LCP candidates).
- Statistics in `benchmarks/stats.mjs`: type-7 quantiles, seeded percentile bootstrap of the median difference, Mann-Whitney U (exact without ties, tie-corrected normal approximation otherwise), with tests against scipy/NumPy reference values.
- Summaries keep Lighthouse's layout-shift attribution, observed (unthrottled) LCP and CLS, the filmstrip and full report of the median-LCP run per variant.
- Case-study page: theme switch, statistics table with intervals and *p*, strip plots of every run, CLS attribution table and load timelines, filmstrips, method section. README results block generated from the same files and checked in CI.
- PHP unit test for the thumbnail geometry; shellcheck and a built-page check (1440×900, 390×844, keyboard) in CI.

### Changed

- CI split into `CI` (static checks on every push) and `Lab` (Docker lab, runs when lab inputs change or on demand), both with cancel-in-progress concurrency. Pages artifact named per run attempt.

## 1.0.0 (2026-12-09)

- First published case study: mu-plugin, Compose lab, Lighthouse CI and interaction benchmarks, Playwright purchase-path tests, static page.
