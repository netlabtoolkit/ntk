<?php
/*
	Template Name: Documentation (md)
 *
 * Same as the Documentation template, but the page text comes from the
 * repo's docs/<page slug>.md when there is one (see inc/ntk-docs-md.php).
 * Without one, the page renders exactly as with Documentation.
 *
 * @package ntk
 */

require_once get_template_directory() . '/inc/ntk-docs-md.php';

// The .md for this page, if the repo has one, rendered before any output
// so the sidebar can list its sections.
$ntk_md = null;
if ( have_posts() ) {
	the_post();
	$ntk_src     = ntk_docs_md_source( get_the_ID() );
	$ntk_md_text = ntk_docs_md_fetch( $ntk_src['slug'], $ntk_src['ref'] );
	if ( $ntk_md_text !== null ) {
		$ntk_md = ntk_docs_md_render( $ntk_md_text, (string) get_field( 'documentation_excerpt' ), $ntk_src['ref'] );
	}
	rewind_posts();
}

// script.js highlights the Documentation menu item by this body class,
// which WordPress names after the template file.
add_filter( 'body_class', function ( $classes ) {
	$classes[] = 'page-template-page-documentation';
	return $classes;
} );

get_header(); ?>

<?php $image = get_field("about_header_image"); if( !empty($image) ) : ?>
	<img src="<?php echo $image['url'];?>" alt="<?php echo $image['alt']?>" class="featured-image"/>
<?php endif;?>

	<div id="primary" class="container content-area">
		<main id="main" class="row site-main" role="main">

			<?php // The left column stays in view while the page scrolls (wide screens only - on a phone it sits above the page). ?>
			<style>
				/* Links within the page (#How-it-works) stop a little below the
				   top of the window instead of right at its edge. */
				.post-content h2[id], .post-content h3[id], .post-content h4[id] { scroll-margin-top: 45px; }
				/* Images never wider than the text column (a Markdown image has no
				   width of its own, and a 2x screenshot ran off the page). */
				.post-content img { max-width: 100%; height: auto; }
				/* Markdown tables: the site's own table rules give the cells no
				   padding ("MenuSends"), squeeze the first column so a single
				   word wraps, and leave no gap before the next paragraph. */
				.post-content table { border-collapse: collapse; width: auto; margin: 0.5em 0 1.4em; }
				.post-content th, .post-content td { padding: 5px 18px 5px 0; vertical-align: top; text-align: left; }
				.post-content th:first-child, .post-content td:first-child { white-space: nowrap; width: auto; }
				.post-content tr + tr td { border-top: 1px solid rgba(128, 128, 128, 0.2); }
				@media (min-width: 992px) {
					.ntk-doc-sidebar {
						position: -webkit-sticky;
						position: sticky;
						top: 20px;
						max-height: calc(100vh - 40px);
						overflow-y: auto;
					}
				}
			</style>
			<div class="col-xs-12 col-md-3 ntk-doc-sidebar">
				<?php dynamic_sidebar( 'docbar-1' ); ?>

				<?php if ( $ntk_md && $ntk_md['sections'] ) : ?>
					<div class="widget-overview">
						<h4>On This Page</h4>
						<ul id="widget-sections" class="list-unstyled widget-section-nav">
							<?php foreach ( $ntk_md['sections'] as $section ) : ?>
								<li><a class="section-link" data-target="#<?php echo esc_attr( $section['id'] ); ?>"><?php echo esc_html( $section['title'] ); ?></a></li>
							<?php endforeach; ?>
						</ul>
					</div>
				<?php elseif( have_rows('documentation_sections') ): ?>
					<div class="widget-overview">
						<h4>On This Page</h4>
						<ul id="widget-sections" class="list-unstyled widget-section-nav">
							<?php while ( have_rows('documentation_sections') ) : the_row(); ?>
								<li><a class="section-link" data-target="#<?php $name = strip_all_tags_from_sub_field('section_title'); echo $name;?>"><?php the_sub_field('section_title'); ?></a></li>
							<?php endwhile;?>
						</ul>
					</div>
				<?php endif; ?>

				<?php $tutorial_items = get_field('documentation_related_pages');?>
				<?php if( $tutorial_items ): ?>
					<div class="widget-overview">
						<h4>Related Pages</h4>
						<ul class="list-unstyled">
							<?php foreach ( $tutorial_items as $post ) :?>
								<?php setup_postdata($post); ?>
								<li><a href="<?php the_permalink();?>"><?php the_title();?></a></li>
								<?php wp_reset_postdata(); ?>
							<?php endforeach; ?>
						</ul>
					</div>
				<?php endif; ?>

				<?php $project_items = get_field('documentation_related_tutorials');?>
				<?php if( $project_items ): ?>
					<div class="widget-overview">
						<h4>Related Tutorials</h4>
						<ul class="list-unstyled">
							<?php foreach ( $project_items as $post ) :?>
								<?php setup_postdata($post); ?>
								<li><a href="<?php the_permalink();?>"><?php the_title();?></a></li>
								<?php wp_reset_postdata(); ?>
							<?php endforeach; ?>
						</ul>
					</div>
				<?php endif; ?>
			</div>

			<?php while ( have_posts() ) : the_post(); ?>

				<article id="post-<?php the_ID(); ?>" <?php post_class('widget-page col-xs-12 col-md-9'); ?>>

					<div class="row">

					<h1 class="col-xs-12 page-title"><?php the_title(); ?></h1>

					<?php if (get_field('documentation_excerpt')) :?>
						<h3 class="widget-doc-excerpt"><?php the_field('documentation_excerpt')?></h3>
					<?php endif;?>

					<?php // The .md's own screenshots replace the page's image. ?>
					<?php if (get_field('documentation_image') && ! ( $ntk_md && $ntk_md['has_images'] )) :?>
						<div class="col-xs-4 col-sm-12 col-md-12">
							<p>
								<?php
								$image = get_field('documentation_image');
								$width = $image['width'];
								$height = $image['height'];
								if ( get_field('doc_image_double_resolution') ) {
									$width = $width / 2;
									$height = $height / 2;
								}
								?>
								<img src="<?php echo $image['url'];?>" alt="<?php echo $image['alt'];?>" width="<?php echo $width;?>" height="<?php echo $height;?>"/>
							</p>
						</div>
					<?php endif;?>

					<div class="col-xs-12">
						<div class="post-content">

							<?php if ( $ntk_md ) : ?>
								<?php global $ntk_docs_md_how; echo '<!-- ntk-docs: ' . esc_html( $ntk_src['slug'] . ' @ ' . $ntk_src['ref'] . ', from ' . $ntk_docs_md_how ) . ' -->'; ?>
								<?php echo $ntk_md['html']; ?>
							<?php else : ?>
							<?php the_content(); ?>

							<?php // load the documentation sections ?>
							<?php if( have_rows('documentation_sections') ): ?>
								<hr>
								<h1>Instructions</h1>
								<?php while ( have_rows('documentation_sections') ) : the_row(); ?>
									<div id="<?php $name = strip_all_tags_from_sub_field('section_title'); echo $name;?>" >
										<h2><?php the_sub_field('section_title'); ?></h2>
										<?php the_sub_field('section_description'); ?>
									</div>
								<?php endwhile; ?>
							<?php endif; ?>
							<?php endif; ?>
						</div>
					</div>

					<footer class="col-xs-12 entry-footer">
						<?php edit_post_link( __( 'Edit', 'ntk' ), '<span class="edit-link">', '</span>' ); ?>
					</footer><!-- .entry-footer -->

				</article><!-- #post-## -->

			<?php endwhile; // end of the loop. ?>

		</main><!-- #main -->
	</div><!-- #primary -->

<?php if ( $ntk_md ) : ?>
<script>
// On This Page: the theme's own handler (js/script.js) scrolls a section's
// top exactly to the window's top edge, so its heading sat just out of
// view. Replace it with one that leaves a gap, and puts the section in
// the address so it can be linked to. Run after the theme's ready
// handler has bound its own.
jQuery(function ($) {
	setTimeout(function () {
		$('.section-link').off('click').on('click', function (e) {
			e.preventDefault();
			var id = $(this).attr('data-target');
			var target = document.getElementById(id.replace(/^#/, ''));
			if (!target) { return; }
			$('html, body').stop().animate({ scrollTop: $(target).offset().top - 45 }, 600);
			if (history.replaceState) { history.replaceState(null, '', id); }
		});
	}, 0);
});
</script>
<?php endif; ?>

<?php get_footer(); ?>
