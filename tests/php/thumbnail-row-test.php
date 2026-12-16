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
$css = wcpcs_gallery_css( 1.25, 2, array( '1.618em', '14.2857142857% + 1.618em' ) );
check( 'gallery css sizes and floats slides before the init timeout', strpos( $css, '.flex-viewport .woocommerce-product-gallery__image{float:left;width:100cqi}' ) !== false, true );
check( 'gallery css fixes the image box ratio', strpos( $css, '.woocommerce-product-gallery__image>a{display:block;aspect-ratio:1/1.25}' ) !== false, true );
check( 'thumbnail row is reserved until FlexSlider inserts it', strpos( $css, ':not(:has(.flex-control-thumbs))::after{content:"";display:block;padding-bottom:calc(1.618em + 2 * (14.2857142857% + 1.618em))}' ) !== false, true );
check( 'no thumbnail reservation for a single image', strpos( wcpcs_gallery_css( 1.0, 0, array( '0px', '25%' ) ), '::after' ), false );
exit( $fail ? 1 : 0 );
