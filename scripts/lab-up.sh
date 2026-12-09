#!/usr/bin/env bash
# Build the disposable WooCommerce lab: containers, WordPress, WooCommerce,
# Storefront, synthetic catalog. Needs Docker (used in GitHub Actions).
set -euo pipefail
cd "$(dirname "$0")/.."

BASE_URL="http://127.0.0.1:11000"
wp() { docker compose run --rm -T wpcli wp "$@"; }

mkdir -p .tmp && chmod 777 .tmp
python3 fixtures/make_images.py fixtures/images

docker compose up -d db wordpress
for i in $(seq 1 60); do
  curl -fsS -o /dev/null "$BASE_URL/wp-admin/install.php" && break
  sleep 2
done

# Throwaway admin for a lab that lives for one CI job; never exposed beyond loopback.
wp core install --url="$BASE_URL" --title="Synthetic Outfitters (lab)" \
  --admin_user=labadmin --admin_password="$(openssl rand -hex 16)" \
  --admin_email=lab@example.test --skip-email
wp rewrite structure '/%postname%/' --hard
wp plugin install woocommerce --activate
wp theme install storefront --activate
wp option update woocommerce_coming_soon no
wp option update woocommerce_store_pages_only no
wp option update woocommerce_currency USD
wp option update woocommerce_onboarding_profile '{"skipped":true}' --format=json
wp option update woocommerce_show_marketplace_suggestions no
wp option update wcpcs_optimize 0

wp eval-file /fixtures/seed.php

wp core version --extra > .tmp/versions.txt
wp plugin list --fields=name,version,status >> .tmp/versions.txt
wp theme list --status=active --fields=name,version >> .tmp/versions.txt
cat .tmp/versions.txt
cat .tmp/seeded.json
curl -fsS -o /dev/null -w 'product page HTTP %{http_code}\n' "$(python3 -c 'import json;print(json.load(open(".tmp/seeded.json"))["product_url"])')"
