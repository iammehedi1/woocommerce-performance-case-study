<?php
/**
 * Plugin Name: WCPCS Mobile Variant Stability
 * Description: Case-study mu-plugin. With option wcpcs_optimize=1 it stabilises the mobile
 *              variable-product page: fixed image box at the product's tallest image ratio,
 *              reserved space for the gallery thumbnails and the variation price block,
 *              layout-accurate image sizes, a prioritised main image, and no full-size
 *              zoom download on touch / narrow screens. With 0 it does nothing (baseline).
 * License: MIT
 */

defined( 'ABSPATH' ) || exit;

/** Rendered width of the gallery in Storefront: full width minus side gutters on mobile, ~440px on desktop. */
const WCPCS_IMAGE_SIZES = '(max-width: 767px) calc(100vw - 84px), 440px';

function wcpcs_enabled() {
	return '1' === (string) get_option( 'wcpcs_optimize', '0' );
}

/** Tallest height/width ratio among the product, gallery and variation images. */
function wcpcs_tallest_ratio( WC_Product $product ) {
	$ids = array_merge( array( $product->get_image_id() ), $product->get_gallery_image_ids() );
	if ( $product->is_type( 'variable' ) ) {
		foreach ( $product->get_children() as $child_id ) {
			$child = wc_get_product( $child_id );
			$ids[] = $child ? $child->get_image_id() : 0;
		}
	}
	$ratio = 1.0;
	foreach ( array_unique( array_filter( $ids ) ) as $id ) {
		$meta = wp_get_attachment_metadata( $id );
		if ( ! empty( $meta['width'] ) && ! empty( $meta['height'] ) ) {
			$ratio = max( $ratio, $meta['height'] / $meta['width'] );
		}
	}
	return round( $ratio, 4 );
}

add_action(
	'wp',
	function () {
		if ( ! wcpcs_enabled() || ! function_exists( 'is_product' ) || ! is_product() ) {
			return;
		}

		// 1. Main image: size it for the real layout and fetch it first (it is the mobile LCP element).
		add_filter(
			'woocommerce_gallery_image_html_attachment_image_params',
			function ( $params, $attachment_id, $image_size, $main_image ) {
				$params['sizes'] = WCPCS_IMAGE_SIZES;
				if ( $main_image ) {
					$params['fetchpriority'] = 'high';
					$params['loading']       = 'eager';
				}
				return $params;
			},
			10,
			4
		);
		// Variation images are swapped in by JS from this data; give them the same sizes.
		add_filter(
			'woocommerce_available_variation',
			function ( $data ) {
				if ( ! empty( $data['image']['srcset'] ) ) {
					$data['image']['sizes'] = WCPCS_IMAGE_SIZES;
				}
				return $data;
			}
		);

		// 2. Zoom preloads the full-size original on init; touch and narrow screens never hover-zoom.
		add_action(
			'wp_enqueue_scripts',
			function () {
				wp_add_inline_script(
					'wc-single-product',
					'if(window.wc_single_product_params&&!matchMedia("(hover:hover) and (pointer:fine) and (min-width:768px)").matches){wc_single_product_params.zoom_enabled=false;}',
					'before'
				);
			},
			20
		);

		// 3. Reserved space: image box, thumbnail row, variation price block.
		add_action(
			'wp_head',
			function () {
				$product = wc_get_product( get_queried_object_id() );
				if ( ! $product ) {
					return;
				}
				$ratio  = wcpcs_tallest_ratio( $product );
				$images = count( array_filter( array_merge( array( $product->get_image_id() ), $product->get_gallery_image_ids() ) ) );
				$g      = 'body.single-product div.product .woocommerce-product-gallery';
				$css    = $g . ' .woocommerce-product-gallery__image>a{display:block;aspect-ratio:1/' . $ratio . '}'
					. $g . ' .woocommerce-product-gallery__image>a>img{width:100%;height:100%;object-fit:contain}'
					// Woo hides the gallery (inline opacity:0) until jQuery + FlexSlider run, which delays the LCP image.
					// With the slots below the pre-JS layout already matches the slider, so show it at once.
					. $g . '{opacity:1!important}'
					// Price/stock block: keep its slot so Add to cart does not jump when a variation is chosen.
					. '.single_variation_wrap .woocommerce-variation.single_variation{display:block!important;min-height:3.2em}'
					. '.single_variation_wrap .woocommerce-variation.single_variation[style*="display: none"]>*{visibility:hidden}'
					// Touch targets for the attribute selects (WCAG 2.5.8).
					. '.single-product div.product table.variations select{min-height:44px}';
				if ( $images > 1 ) {
					// shortcut: matches Storefront's 4-column thumbnail row (14.2857% + 1.618em per row); other themes need their own numbers.
					$rows = (int) ceil( $images / 4 );
					$pre  = $g . ':not(:has(.flex-viewport))'; // before FlexSlider has built the slider
					$css .= $pre . ' .woocommerce-product-gallery__image:nth-child(n+2){display:none}'
						. $pre . ' .woocommerce-product-gallery__wrapper{margin-bottom:calc(1.618em + ' . $rows . ' * (14.2857142857% + 1.618em))}';
				}
				echo '<style id="wcpcs-mobile-variant">' . $css . "</style>\n"; // phpcs:ignore WordPress.Security.EscapeOutput -- built from numbers only.
			}
		);
	}
);
