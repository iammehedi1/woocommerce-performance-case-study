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

/** Tallest height/width ratio among the product, gallery and variation images; 1.0 when none has dimensions. */
function wcpcs_tallest_ratio( WC_Product $product ) {
	$ids = array_merge( array( $product->get_image_id() ), $product->get_gallery_image_ids() );
	if ( $product->is_type( 'variable' ) ) {
		foreach ( $product->get_children() as $child_id ) {
			$child = wc_get_product( $child_id );
			$ids[] = $child ? $child->get_image_id() : 0;
		}
	}
	$ratio = 0.0;
	foreach ( array_unique( array_filter( $ids ) ) as $id ) {
		$meta = wp_get_attachment_metadata( $id );
		if ( ! empty( $meta['width'] ) && ! empty( $meta['height'] ) ) {
			$ratio = max( $ratio, $meta['height'] / $meta['width'] );
		}
	}
	$rounded = round( $ratio, 4 );
	return $rounded > 0 ? $rounded : 1.0;
}

/**
 * Thumbnail row geometry before FlexSlider builds it: [space above the first row, height of one row],
 * as CSS lengths where % is a share of the gallery width. Filter `wcpcs_thumbnail_row` for other themes.
 */
function wcpcs_thumbnail_row( $columns ) {
	if ( 'storefront' === get_template() ) {
		// Storefront: .flex-viewport margin-bottom 1.618em; each li is N% wide (by column count) + 1.618em below.
		// shortcut: ignores Storefront's full-width page template, which uses wider thumbnails.
		$widths = array( 2 => 42.8571428571, 3 => 23.8095238, 4 => 14.2857142857, 5 => 8.5714285714 );
		$row    = array( '1.618em', ( $widths[ $columns ] ?? $widths[4] ) . '% + 1.618em' );
	} else {
		// woocommerce.css, used by block themes and classic themes that keep it: li 25% wide, square image, no gaps.
		$row = array( '0px', '25%' );
	}
	$defaults = $row;
	$row      = (array) apply_filters( 'wcpcs_thumbnail_row', $row, $columns );
	// Lengths only: the values are printed inside a <style> element.
	$clean = array_map(
		static function ( $v ) {
			return is_scalar( $v ) ? preg_replace( '/[^0-9a-z.%+*\/() -]/i', '', (string) $v ) : '';
		},
		array( $row[0] ?? $defaults[0], $row[1] ?? $defaults[1] )
	);
	return array(
		'' !== $clean[0] ? $clean[0] : $defaults[0],
		'' !== $clean[1] ? $clean[1] : $defaults[1],
	);
}

/**
 * Gallery CSS for the product page. `$rows` is 0 when the gallery has only one image.
 */
function wcpcs_gallery_css( $ratio, $rows, $row ) {
	$g   = 'body.single-product div.product .woocommerce-product-gallery';
	$css = $g . ' .woocommerce-product-gallery__image>a{display:block;aspect-ratio:1/' . $ratio . '}'
		. $g . ' .woocommerce-product-gallery__image>a>img{width:100%;height:100%;object-fit:contain}'
		// Woo hides the gallery (inline opacity:0) until jQuery + FlexSlider run, which delays the LCP image.
		// With the slots below the pre-JS layout already matches the slider, so show it at once.
		. $g . '{opacity:1!important}'
		// Price/stock block: keep its slot so Add to cart does not jump when a variation is chosen.
		. '.single_variation_wrap .woocommerce-variation.single_variation{display:block!important;min-height:3.2em}'
		. '.single_variation_wrap .woocommerce-variation.single_variation[style*="display: none"]>*{visibility:hidden}'
		// Touch targets for the attribute selects (WCAG 2.5.8).
		. '.single-product div.product table.variations select{min-height:44px}';
	// FlexSlider widens its slide container to (slides * 200)% and only sizes and floats each slide
	// 100 ms later (jquery.flexslider.js setup(), "init" timeout). In that window the slides stack
	// vertically instead of sitting side by side, so the gallery is as tall as every image and the
	// page below leaves the viewport and comes back. Give the slides the width and float FlexSlider
	// writes later, relative to the gallery's own inline size.
	$css .= $g . '{container-type:inline-size}'
		. $g . ' .flex-viewport .woocommerce-product-gallery__image{float:left;width:100cqi}';
	if ( $rows > 0 ) {
		$pre      = $g . ':not(:has(.flex-viewport))'; // before FlexSlider has built the slider
		$unfilled = $g . ':not(:has(.flex-control-thumbs))'; // until FlexSlider has inserted the thumbnail row
		// Reserve the thumbnail row with a pseudo-element: padding on it never collapses with the
		// gallery's margins, and it is not the wrapper Woo puts `transition: all` on. Keep the
		// reservation until the real row exists; a viewport without thumbnails still needs it.
		$css .= $pre . ' .woocommerce-product-gallery__image:nth-child(n+2){display:none}'
			. $unfilled . '::after{content:"";display:block;padding-bottom:calc(' . $row[0] . ' + ' . $rows . ' * (' . $row[1] . '))}'
			// Thumbnails are inserted without width/height; the default gallery thumbnail is a square crop.
			. $g . ' .flex-control-thumbs img{aspect-ratio:1/1;object-fit:cover}';
	}
	return $css;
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
				$rows   = 0;
				$row    = array( '0px', '25%' );
				if ( $images > 1 ) {
					$columns = (int) apply_filters( 'woocommerce_product_thumbnails_columns', 4 );
					$row     = wcpcs_thumbnail_row( max( 1, $columns ) );
					$rows    = (int) ceil( $images / max( 1, $columns ) );
				}
				$css = wcpcs_gallery_css( $ratio, $rows, $row );
				echo '<style id="wcpcs-mobile-variant">' . $css . "</style>\n"; // phpcs:ignore WordPress.Security.EscapeOutput -- numbers and filtered CSS lengths only.
			}
		);
	}
);
