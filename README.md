# WooCommerce performance case study

One mobile workflow on a WooCommerce variable product (pick a size and a color, then add to cart), measured before and after a small mu-plugin. The store, catalog and photos are synthetic. All numbers are lab measurements from GitHub Actions.

- Case study: https://iammehedi1.github.io/woocommerce-performance-case-study/
- Plugin: [`mu-plugins/wcpcs-mobile-variant.php`](mu-plugins/wcpcs-mobile-variant.php)
- Committed evidence: [`benchmarks/results/`](benchmarks/results/)
- Release notes and checks: [`docs/release-notes.md`](docs/release-notes.md)

## Result

<!-- results:start -->
Lab measurements on a synthetic WooCommerce fixture (CI run [48342804802](https://github.com/iammehedi1/woocommerce-performance-case-study/actions/runs/48342804802), commit `3484ff3`). Medians, before vs after the mu-plugin.

Lighthouse 13.6.0, mobile 412x823 @1.75x, simulated throttling (150 ms RTT, 1.6 Mbps, 4x CPU), 7 interleaved runs per variant:

| Metric | Before | After | Change |
| --- | --- | --- | --- |
| Performance score | 60 | 65 | +5 |
| Largest Contentful Paint | 9.23 s | 8.04 s | -13% |
| Cumulative Layout Shift | 0.232 | 0.162 | -30% |
| Image transfer | 944 KiB | 276 KiB | -71% |
| Total transfer | 1946 KiB | 1278 KiB | -34% |
| Total Blocking Time | 6 ms | 10 ms | +4 ms (noise level) |

Interaction run (Playwright, tap size M then color Teal, CPU 4x, 5 runs per variant):

| Measure | Before | After |
| --- | --- | --- |
| Add to cart button moved | 144 px | 0 px |
| Main image box height change | 91 px | 0 px |
| Layout shift during selection | 0.024 | 0.017 |

The win is real but partial: load CLS is still above the 0.1 "good" threshold and LCP stays slow under this throttle profile. The remaining shift was not traced.
<!-- results:end -->

## What is in here

| Path | What it does |
| --- | --- |
| `compose.yaml` | WordPress (Apache, PHP 8.3) + MariaDB + wp-cli, bound to `127.0.0.1:11000` |
| `scripts/lab-up.sh` | Generates the fixture photos, installs WordPress, WooCommerce and Storefront from wordpress.org, seeds the catalog |
| `fixtures/` | `catalog.json` (fictional products), `make_images.py` (draws placeholder photos), `seed.php` (WooCommerce CRUD seeding) |
| `mu-plugins/wcpcs-mobile-variant.php` | The change. Does nothing unless the option `wcpcs_optimize` is `1` |
| `scripts/set-variant.sh` | Flips that option: `before` or `after` |
| `benchmarks/` | Lighthouse CI config and interleaved runner, interaction benchmark, summarizer with an equal-conditions gate |
| `tests/` | Playwright: keyboard path, touch path, Clear path |
| `site/` | Static case study built from the committed results |

## The fixture

- One variable product, "Ridgeline Merino Tee": sizes S/M/L/XL priced $32/$34/$36/$38, colors Slate/Teal/Rust, 12 variations.
- Parent photo and two gallery photos are 2000 x 2000. Each color has a 1600 x 2000 portrait photo. Mixed ratios are deliberate: they are what makes the gallery jump on a real store.
- Four simple products fill the related-products row.
- Every photo is drawn by `fixtures/make_images.py` and stamped "SYNTHETIC FIXTURE". No client imagery, code or data.

## The change

Baseline is stock WooCommerce + Storefront. With the flag on, the mu-plugin:

1. Fixes the gallery image box at the product's tallest image ratio, so swapping to a taller variation photo does not resize the gallery.
2. Shows the gallery before jQuery/FlexSlider run (Woo hides it with inline `opacity:0`), with the thumbnail row's space reserved so nothing moves when the slider builds.
3. Keeps a slot for the variation price block, so Add to cart does not slide down when a variation is chosen. The Clear path hides the stale price inside that slot.
4. Sets `sizes` to the real rendered width, adds `fetchpriority="high"` to the main image.
5. Skips the zoom script on touch or narrow screens, which otherwise downloads the full-size original on page load.
6. Gives the attribute selects a 44 px touch target.

## Run it

Needs Docker, Node 22+, Python 3 with Pillow. The CI workflow is the reference run; locally:

```sh
npm ci
npx playwright install chromium
pip install pillow
bash scripts/lab-up.sh                     # lab on http://127.0.0.1:11000
bash scripts/set-variant.sh after          # or: before
WCPCS_VARIANT=after npx playwright test    # keyboard + touch variant tests
bash benchmarks/run-lighthouse.sh 7        # Lighthouse CI, 7 interleaved runs per variant
node benchmarks/interaction.mjs 5          # layout movement while choosing a variation
node benchmarks/summarize.mjs              # writes benchmarks/results/, fails on unequal conditions
node site/build.mjs                        # builds dist/ for Pages
docker compose --profile tools down -v     # throw the lab away
```

Unit tests for the stats and the equal-conditions key run without Docker: `npm run test:unit`.

## Measurement method

- Lighthouse CI (`lhci collect`), performance category only, mobile form factor, 412 x 823 at 1.75x, simulated throttling (150 ms RTT, 1.6 Mbps, 4x CPU). Config: [`benchmarks/lighthouserc.json`](benchmarks/lighthouserc.json).
- Interleaved rounds: before and after back to back, order flipped every round, a warm-up request before each run. Medians are reported; every run is committed.
- The summarizer refuses to write results if any run differs in Lighthouse version, emulation, throttling, user agent or URL, or if run counts differ or are below 5.
- Interaction benchmark: Playwright Chromium with the same viewport, touch, 4x CPU throttle via CDP. It taps the selects, then records every `layout-shift` entry for two seconds, including entries that CLS ignores because they follow input, plus how far Add to cart and the image box moved.

## Architecture decisions

- **mu-plugin + option flag** rather than two builds: the same container, database and URL serve both variants, so the only difference between runs is the flag.
- **CI-only lab**: no local Docker was available, and a disposable Compose stack on `ubuntu-latest` is reproducible for anyone who forks the repo.
- **CSS reservation over JS**: the fixes are a few CSS rules computed server-side from attachment metadata, plus one inline guard before `wc-single-product`. No template overrides, so Woo updates keep working.
- **Static page built from JSON**: the case study reads `benchmarks/results/` at build time, so its numbers and code excerpts cannot drift from the committed evidence and plugin.

## Known limits

- Lab data on a synthetic catalog, not field data. Simulated throttling estimates timings; small millisecond differences are noise.
- The thumbnail-row reservation is tuned to Storefront's four-column gallery.
- The fixed image box letterboxes shorter photos instead of cropping them.
- The native select's option list is OS UI; the touch test taps the control and then chooses the option the way the picker would.
- WordPress, WooCommerce and Storefront install at their current wordpress.org versions; the exact versions of each run are recorded in `summary.json`.

## License

MIT for the code. Fonts (Newsreader, IBM Plex) are under the SIL Open Font License; texts in `site/fonts/`.
