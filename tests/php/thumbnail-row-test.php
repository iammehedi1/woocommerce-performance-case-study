<?php
// Unit test for wcpcs_thumbnail_row() without WordPress: stubs the few core functions the
// plugin file touches at load time. Run: php tests/php/thumbnail-row-test.php
define( 'ABSPATH', __DIR__ );
$GLOBALS['template'] = 'storefront';
$GLOBALS['filters']  = array();
function get_template() { return $GLOBALS['template']; }
function add_action( ...$args ) {}
function add_filter( $tag, $cb ) { $GLOBALS['filters'][ $tag ] = $cb; }
function apply_filters( $tag, $value, ...$args ) {
	return isset( $GLOBALS['filters'][ $tag ] ) ? $GLOBALS['filters'][ $tag ]( $value, ...$args ) : $value;
}
class WC_Product {
	public $image_id = 0;
	public $gallery  = array();
	public $children = array();
	public function get_image_id() { return $this->image_id; }
	public function get_gallery_image_ids() { return $this->gallery; }
	public function is_type( $type ) { return false; }
	public function get_children() { return $this->children; }
}
$GLOBALS['attachment_meta'] = array();
function wp_get_attachment_metadata( $id ) {
	return $GLOBALS['attachment_meta'][ $id ] ?? false;
}
function wc_get_product( $id ) {
	return $GLOBALS['products'][ $id ] ?? false;
}
require dirname( __DIR__, 2 ) . '/mu-plugins/wcpcs-mobile-variant.php';

$fail = 0;
function check( $name, $got, $want ) {
	global $fail;
	if ( $got !== $want ) {
		$fail++;
		fwrite( STDERR, "FAIL $name\n  got:  " . var_export( $got, true ) . "\n  want: " . var_export( $want, true ) . "\n" );
	} else {
		echo "ok   $name\n";
	}
}

check( 'storefront, 4 columns', wcpcs_thumbnail_row( 4 ), array( '1.618em', '14.2857142857% + 1.618em' ) );
check( 'storefront, 3 columns', wcpcs_thumbnail_row( 3 ), array( '1.618em', '23.8095238% + 1.618em' ) );
check( 'storefront, unknown column count falls back to 4', wcpcs_thumbnail_row( 7 ), array( '1.618em', '14.2857142857% + 1.618em' ) );
$GLOBALS['template'] = 'ipsum';
check( 'block theme uses woocommerce.css geometry', wcpcs_thumbnail_row( 4 ), array( '0px', '25%' ) );
add_filter( 'wcpcs_thumbnail_row', fn() => array( '8px', '20% + 8px' ) );
check( 'filter overrides', wcpcs_thumbnail_row( 4 ), array( '8px', '20% + 8px' ) );
add_filter( 'wcpcs_thumbnail_row', fn() => array( '1em}</style><script>x()</script>', '25%;color:red' ) );
check( 'filter output cannot leave the style element', preg_match( '/[<>{};:"\']/', implode( '', wcpcs_thumbnail_row( 4 ) ) ), 0 );
add_filter( 'wcpcs_thumbnail_row', fn() => array() );
check( 'empty filter output falls back to defaults', wcpcs_thumbnail_row( 4 ), array( '0px', '25%' ) );
$GLOBALS['template'] = 'storefront';
add_filter( 'wcpcs_thumbnail_row', fn() => array() );
check( 'empty filter output keeps the theme geometry', wcpcs_thumbnail_row( 4 ), array( '1.618em', '14.2857142857% + 1.618em' ) );
add_filter( 'wcpcs_thumbnail_row', fn() => array( ';:{}<>', ';:{}<>' ) );
check( 'sanitized-empty filter output keeps the theme geometry', wcpcs_thumbnail_row( 4 ), array( '1.618em', '14.2857142857% + 1.618em' ) );
$warned = false;
set_error_handler( function () use ( &$warned ) { $warned = true; return true; } );
add_filter( 'wcpcs_thumbnail_row', fn() => array( array( '1em' ), '25%' ) );
check( 'non-scalar filter values are ignored', wcpcs_thumbnail_row( 4 ), array( '1.618em', '25%' ) );
check( 'non-scalar filter values do not warn', $warned, false );
restore_error_handler();
$product               = new WC_Product();
$product->image_id     = 10;
$GLOBALS['attachment_meta'][10] = array( 'width' => 1920, 'height' => 1080 );
check( 'tallest ratio includes landscape images', wcpcs_tallest_ratio( $product ), 0.5625 );
$product->gallery       = array( 11 );
$GLOBALS['attachment_meta'][11] = array( 'width' => 1200, 'height' => 800 );
check( 'tallest ratio takes the max height/width', wcpcs_tallest_ratio( $product ), 0.6667 );
check( 'tallest ratio falls back to 1.0 without dimensions', wcpcs_tallest_ratio( new WC_Product() ), 1.0 );
$tiny = new WC_Product();
$tiny->image_id = 12;
$GLOBALS['attachment_meta'][12] = array( 'width' => 1000000, 'height' => 10 );
check( 'tallest ratio falls back to 1.0 when it rounds to zero', wcpcs_tallest_ratio( $tiny ), 1.0 );
$css = wcpcs_gallery_css( 1.25, 2, array( '1.618em', '14.2857142857% + 1.618em' ) );
check( 'gallery css sizes and floats slides before the init timeout', strpos( $css, '.flex-viewport .woocommerce-product-gallery__image{float:left;width:100cqi}' ) !== false, true );
check( 'gallery css fixes the image box ratio', strpos( $css, '.woocommerce-product-gallery__image>a{display:block;aspect-ratio:1/1.25}' ) !== false, true );
check( 'thumbnail row is reserved until FlexSlider inserts it', strpos( $css, ':not(:has(.flex-control-thumbs))::after{content:"";display:block;padding-bottom:calc(1.618em + 2 * (14.2857142857% + 1.618em))}' ) !== false, true );
check( 'no thumbnail reservation for a single image', strpos( wcpcs_gallery_css( 1.0, 0, array( '0px', '25%' ) ), '::after' ), false );
exit( $fail ? 1 : 0 );
