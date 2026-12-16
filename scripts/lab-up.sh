#!/usr/bin/env bash
# Build the disposable WooCommerce lab: containers, WordPress, WooCommerce,
# a theme, synthetic catalog. Needs Docker (used in GitHub Actions).
# LAB_THEME=storefront (classic theme, default) or ipsum (the block theme
# WordPress ships as its default). The script fails if that theme is not the
# active one at the end: round 1 silently measured Ipsum while labelled Storefront.
set -euo pipefail
cd "$(dirname "$0")/.."
LAB_THEME="${LAB_THEME:-storefront}"
# Pinned so a rerun measures the same code. Bump deliberately and say so in the release notes.
WC_VERSION="${WC_VERSION:-11.3.2}"
STOREFRONT_VERSION="${STOREFRONT_VERSION:-4.6.2}"

BASE_URL="http://127.0.0.1:11000"
wp() { docker compose run --rm -T wpcli wp "$@"; }

mkdir -p .tmp && chmod 777 .tmp
python3 fixtures/make_images.py fixtures/images

docker compose up -d db wordpress
for _ in $(seq 1 60); do
  curl -fsS -o /dev/null "$BASE_URL/wp-admin/install.php" && break
  sleep 2
done

# Throwaway admin for a lab that lives for one CI job; never exposed beyond loopback.
wp core install --url="$BASE_URL" --title="Synthetic Outfitters (lab)" \
  --admin_user=labadmin --admin_password="$(openssl rand -hex 16)" \
  --admin_email=lab@example.test --skip-email
wp rewrite structure '/%postname%/' --hard
wp plugin install woocommerce --version="$WC_VERSION" --activate
# By slug, `wp theme install storefront` exits 0 without installing anything on this
# WordPress/WP-CLI pair, so install from the wordpress.org zip URL instead.
if [[ "$LAB_THEME" == storefront ]]; then
  wp theme install "https://downloads.wordpress.org/theme/storefront.$STOREFRONT_VERSION.zip"
fi
wp theme activate "$LAB_THEME"
wp theme list --fields=name,status,version
wp option update woocommerce_coming_soon no
wp option update woocommerce_store_pages_only no
wp option update woocommerce_currency USD
wp option update woocommerce_onboarding_profile '{"skipped":true}' --format=json
wp option update woocommerce_show_marketplace_suggestions no
wp option update wcpcs_optimize 0

wp eval-file /fixtures/seed.php

{
  wp core version --extra
  wp plugin list --fields=name,version,status
  wp theme list --status=active --fields=name,version
  echo "lab theme: $LAB_THEME"
} > .tmp/versions.txt
cat .tmp/versions.txt
active="$(wp theme list --status=active --field=name | tr -d '\r')"
if [[ "$active" != "$LAB_THEME" ]]; then
  echo "::error::active theme is '$active', expected '$LAB_THEME'" >&2
  exit 1
fi
cat .tmp/seeded.json
curl -fsS -o /dev/null -w 'product page HTTP %{http_code}\n' "$(python3 -c 'import json;print(json.load(open(".tmp/seeded.json"))["product_url"])')"
