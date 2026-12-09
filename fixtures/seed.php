<?php
/**
 * Seed the synthetic catalog. Run with: wp eval-file /fixtures/seed.php
 * Writes /out/seeded.json (product URL, variation ids, expected prices/images)
 * for the Playwright tests and benchmarks.
 */
require_once ABSPATH . 'wp-admin/includes/media.php';
require_once ABSPATH . 'wp-admin/includes/file.php';
require_once ABSPATH . 'wp-admin/includes/image.php';

$catalog = json_decode( file_get_contents( '/fixtures/catalog.json' ), true );

function wcpcs_import( $file ) {
	$tmp = wp_tempnam( $file );
	copy( '/fixtures/images/' . $file, $tmp );
	$id = media_handle_sideload( array( 'name' => $file, 'tmp_name' => $tmp ), 0 );
	if ( is_wp_error( $id ) ) {
		WP_CLI::error( $file . ': ' . $id->get_error_message() );
	}
	update_post_meta( $id, '_wp_attachment_image_alt', 'Synthetic placeholder photo: ' . preg_replace( '/[-_]/', ' ', pathinfo( $file, PATHINFO_FILENAME ) ) );
	return $id;
}

$v = $catalog['variable_product'];

// Attributes as global taxonomies (pa_size, pa_color), the common store setup.
$attrs = array( 'size' => array_keys( $v['sizes'] ), 'color' => array_keys( $v['colors'] ) );
foreach ( $attrs as $slug => $terms ) {
	if ( ! wc_attribute_taxonomy_id_by_name( $slug ) ) {
		wc_create_attribute( array( 'name' => ucfirst( $slug ), 'slug' => $slug ) );
	}
	register_taxonomy( 'pa_' . $slug, array( 'product' ) ); // make it usable in this request
	foreach ( $terms as $t ) {
		if ( ! term_exists( $t, 'pa_' . $slug ) ) {
			wp_insert_term( $t, 'pa_' . $slug, array( 'slug' => strtolower( $t ) ) );
		}
	}
}

$main    = wcpcs_import( 'tee-main.jpg' );
$gallery = array( wcpcs_import( 'tee-detail.jpg' ), wcpcs_import( 'tee-back.jpg' ) );

$product = new WC_Product_Variable();
$product->set_name( $v['name'] );
$product->set_slug( $v['slug'] );
$product->set_sku( $v['sku'] );
$product->set_status( 'publish' );
$product->set_short_description( 'Synthetic fixture product for a performance lab. Lightweight tee in three colors and four sizes.' );
$product->set_description( 'This product, its images and prices are generated test data. No real store or customer data is used.' );
$product->set_image_id( $main );
$product->set_gallery_image_ids( $gallery );

$wc_attrs = array();
foreach ( $attrs as $slug => $terms ) {
	$a = new WC_Product_Attribute();
	$a->set_id( wc_attribute_taxonomy_id_by_name( $slug ) );
	$a->set_name( 'pa_' . $slug );
	$a->set_options( array_map( fn( $t ) => get_term_by( 'slug', strtolower( $t ), 'pa_' . $slug )->term_id, $terms ) );
	$a->set_visible( true );
	$a->set_variation( true );
	$wc_attrs[] = $a;
}
$product->set_attributes( $wc_attrs );
$pid = $product->save();

$out = array( 'product_id' => $pid, 'variations' => array() );
foreach ( $v['colors'] as $color => $spec ) {
	$img = wcpcs_import( 'tee-' . strtolower( $color ) . '-portrait.jpg' );
	foreach ( $v['sizes'] as $size => $price ) {
		$var = new WC_Product_Variation();
		$var->set_parent_id( $pid );
		$var->set_attributes( array( 'pa_size' => strtolower( $size ), 'pa_color' => strtolower( $color ) ) );
		$var->set_regular_price( $price );
		$var->set_sku( $v['sku'] . '-' . strtoupper( $color ) . '-' . $size );
		$var->set_manage_stock( false );
		$var->set_stock_status( 'instock' );
		$var->set_image_id( $img );
		$vid = $var->save();
		$out['variations'][] = array(
			'id'    => $vid,
			'size'  => strtolower( $size ),
			'color' => strtolower( $color ),
			'price' => $price,
			'image' => basename( wp_get_attachment_image_url( $img, 'woocommerce_single' ) ),
		);
	}
}
WC_Product_Variable::sync( $pid );

foreach ( $catalog['simple_products'] as $p ) {
	$s = new WC_Product_Simple();
	$s->set_name( $p['name'] . ' (synthetic)' );
	$s->set_slug( $p['slug'] );
	$s->set_regular_price( $p['price'] );
	$s->set_status( 'publish' );
	$s->set_image_id( wcpcs_import( $p['slug'] . '.jpg' ) );
	$s->save();
}

$out['product_url'] = get_permalink( $pid );
file_put_contents( '/out/seeded.json', wp_json_encode( $out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) );
WP_CLI::success( 'Seeded product ' . $pid . ' with ' . count( $out['variations'] ) . ' variations: ' . $out['product_url'] );
