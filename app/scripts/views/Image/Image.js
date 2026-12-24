define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
	'utils/PropertyInputs',
],
function(Backbone, rivets, WidgetView, Template, PropertyInputs){
    'use strict';

    // All four inputs are property inputs (plans/property-inputs.md,
    // 2026-12-12): each one's menu in the more panel says what it sets.
    // They start as x, y, opacity and scale, the old fixed inputs.
    var PROPERTY_INPUTS = [
        {field: 'prop1', prop: 'imageProperty1', shown: 'prop1Shown', label: 'prop1Label'},
        {field: 'prop2', prop: 'imageProperty2', shown: 'prop2Shown', label: 'prop2Label'},
        {field: 'prop3', prop: 'imageProperty3', shown: 'prop3Shown', label: 'prop3Label'},
        {field: 'prop4', prop: 'imageProperty4', shown: 'prop4Shown', label: 'prop4Label'},
    ];
    var IMAGE_INS = [
        {title: 'x', to: 'prop1'},
        {title: 'y', to: 'prop2'},
        {title: 'opacity', to: 'prop3'},
        {title: 'scale', to: 'prop4'},
    ];
    // Which of Image's own fields each property sets.
    // Height of the minimized bar above the image's sliver.
    var BAR_H = 20;
    var FIELD_MAP = {x: 'left', y: 'top', opacity: 'opacity', scale: 'displayWidth', rotation: 'rotation'};

	return WidgetView.extend({
		typeID: 'Image',
		categories: ['media'],
		description: 'Show a picture, and move, fade, scale or rotate it.',
		className: 'image',
		template: _.template(Template),
		sources: [],
		// A patch saved before the property inputs has its cables on the
		// old fixed inputs' fields (PatchLoader moves them).
		renamedInlets: {left: 'prop1', top: 'prop2', opacity: 'prop3', displayWidth: 'prop4'},

		// The hover name tag gets a minimize triangle (WidgetMulti's
		// linkDisplayBox); minimized, a bar stands in for the image.
		collapsibleBox: true,

        widgetEvents: {
			'mouseup .detachedEl': 'imgMoved',
      'change .displayWidth': 'setImageDimensions',
      'change .rotation': 'setImageDimensions',
      'change .srcFile': 'srcFileChange',
      'click .browseImage': 'browseImage',
		},
		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);
			// Before the defaults below: setting them runs onModelChange.
			this.lastPropIns = {};

			this.model.set({
				src: 'assets/images/ntk_logo.jpg',
        srcFile: 'ntk_logo.jpg',
        localImagePath: null,
				ins: IMAGE_INS,
				title: 'Image',
				activeControlParameter: 'left',
				controlParameters: [
					{
						name: 'X',
						parameter: 'left',
					},
					{
						name: 'Y',
						parameter: 'top',
					},
					{
						name: 'opacity',
						parameter: 'opacity',
					},
				],
        displayWidth: 500,
        left: 100,
        top: 200,
				opacity: 100,
				rotation: 0,
				prop1: '',
				prop2: '',
				prop3: '',
				prop4: '',
				imageProperty1: 'x',
				imageProperty2: 'y',
				imageProperty3: 'opacity',
				imageProperty4: 'scale',
				displayCollapsed: false,
			});
		},

		// A saved patch puts back the inlet list it was saved with; one
		// saved before the property inputs had X / Y / opacity / Scale.
		// Always use the current list, and don't apply the inputs' saved
		// last values again (the image may have been dragged since).
		setFromModel: function(model) {
			PropertyInputs.remember(this, PROPERTY_INPUTS, model);
			WidgetView.prototype.setFromModel.call(this, model);
			this.model.set('ins', IMAGE_INS);
			PropertyInputs.update(this, PROPERTY_INPUTS, FIELD_MAP, {});
			return this;
		},

        onRender: function() {
    		  WidgetView.prototype.onRender.call(this);

    			var self = this;
          if(!app.server) {
            this.$( '.detachedEl' ).css( 'cursor', 'move' );
            this.$( '.detachedEl' ).css( 'position', 'fixed' );
            this.$( '.detachedEl' ).draggable({
              cursor: 'move',
              // Minimized, its bar keeps on top of the sliver while the
              // sliver itself is dragged (it lagged until the drop).
              drag: function(e, ui) {
                if(self.$bar && self.model.get('displayCollapsed')) {
                  self.$bar.css({left: ui.position.left + 'px', top: (ui.position.top - BAR_H) + 'px'});
                }
              },
            });
            this.setImageDimensions();
            this.updateCollapsed();
          }
          PropertyInputs.update(this, PROPERTY_INPUTS, FIELD_MAP, {});
          PropertyInputs.enableScrub(this, PROPERTY_INPUTS, FIELD_MAP);
    		},

        onModelChange: function(model) {
            var changed = model.changedAttributes() || {};
            PropertyInputs.update(this, PROPERTY_INPUTS, FIELD_MAP, changed);
            if(changed.displayWidth !== undefined || changed.rotation !== undefined) {
              this.setImageDimensions();
            }
            if(changed.displayCollapsed !== undefined || changed.title !== undefined ||
               (this.model.get('displayCollapsed') && (changed.left !== undefined || changed.top !== undefined))) {
              this.updateCollapsed();
            }
          },

        imgMoved: function(e) {
            // position:fixed box - read the raw css left/top (round-trips
            // with the rv-positionx/y binders); .offset() adds page scroll
            // and drifts the box on every move. Clamp so it stays reachable.
            var $box = this.$('.detachedEl');
            var left = parseInt($box.css('left'), 10) || 0;
            var top = parseInt($box.css('top'), 10) || 0;
            left = Math.max(0, Math.min(left, (window.innerWidth || 1200) - 60));
            top = Math.max(0, Math.min(top, (window.innerHeight || 800) - 40));
            $box.css({ left: left + 'px', top: top + 'px' });
            this.model.set('left', left);
            this.model.set('top', top);
            this.sendToFront();
            // jQuery UI's drag pins an explicit height on the <img> during
            // the drag; clear it so the Scale inlet keeps resizing the
            // whole image proportionally (width, height:auto) afterwards.
            this.setImageDimensions();
        },

        /**
         * updateCollapsed - minimized (the triangle on the image's name
         * tag), the image is cut to a 150x24 sliver of its top-left and
         * a bar - triangle and name - sits just above it, as Text's box
         * minimizes. Drag the bar to move the image; its triangle brings
         * it back.
         */
        updateCollapsed: function() {
            if(app.server) { return; }
            var self = this,
                collapsed = !!this.model.get('displayCollapsed'),
                $img = this.displayBox();
            $img.toggleClass('boxCollapsed', collapsed);
            if(!collapsed) {
                if(this.$bar) { this.$bar.hide(); }
                return;
            }
            var patcher = window.app.Patcher && window.app.Patcher.Controller,
                $stage = patcher && patcher.stageLayer ? patcher.stageLayer() : $(document.body);
            if(!this.$bar) {
                this.$bar = $('<div class="collapsedBoxBar"><span class="displayCollapse" title="expand">&#9656;</span><span class="barName"></span></div>');
                this.$bar.find('.displayCollapse').on('click', function(e) {
                    e.stopPropagation();
                    self.model.set('displayCollapsed', false);
                });
                this.$bar.on('dblclick', function(e) {
                    if($(e.target).closest('.displayCollapse').length) { return; }
                    e.stopPropagation();
                    self.revealWidget();
                });
                this.$bar.draggable({
                    cancel: '.displayCollapse',
                    // The sliver follows the bar while it's dragged.
                    drag: function(e, ui) {
                        self.displayBox().css({left: ui.position.left + 'px', top: (ui.position.top + BAR_H) + 'px'});
                    },
                    stop: function() {
                        // Both read before either is set: setting left
                        // moved the bar back to the old top first.
                        self.model.set({
                            left: parseInt(self.$bar.css('left'), 10) || 0,
                            top: (parseInt(self.$bar.css('top'), 10) || 0) + BAR_H,
                        });
                    },
                });
            }
            if(!$.contains($stage[0], this.$bar[0])) { this.$bar.appendTo($stage); }
            // jQuery UI made it position:relative (draggable before it
            // was on the page), which put it far off its spot.
            this.$bar.css('position', 'fixed');
            var name = this.model.get('title') || 'Image';
            this.$bar.find('.barName').text(name).attr('title', name + ' - double-click to find the widget');
            this.$bar.css({left: (parseInt(this.model.get('left'), 10) || 0) + 'px', top: ((parseInt(this.model.get('top'), 10) || 0) - BAR_H) + 'px'}).show();
        },

        remove: function() {
            if(this.$bar) { this.$bar.remove(); this.$bar = null; }
            return WidgetView.prototype.remove.apply(this, arguments);
        },

        sendToFront: function() {
            var index_highest = 0;
            $(".widget").each(function () {
                index_highest = Math.max(parseInt($(this).zIndex()), index_highest);
            });

            this.$el.zIndex(index_highest + 1);
        },

        setImageDimensions: function() {
            if(!app.server) {
                // height:auto (never a fixed height) so setting the width
                // always scales the whole image proportionally.
                var degrees = parseFloat(this.model.get('rotation')) || 0;
                this.$( '.detachedEl' ).css({
                    width: this.model.get('displayWidth'),
                    height: 'auto',
                    transform: degrees ? 'rotate(' + degrees + 'deg)' : '',
                });
            }
        },

        srcFileChange: function() {
          // Typing a bundled asset filename should take back over from a
          // previously browsed-to local file, not be silently ignored.
          this.model.set('localImagePath', null);
          this.setSrc();
        },

        setSrc: function() {
          var localImagePath = this.model.get('localImagePath');

          if (localImagePath) {
            // Served through /localImage (see routes.js) rather than as a direct
            // file:// src - Chromium blocks file:// loads from a page loaded
            // over http, which is how this app's renderer is loaded.
            this.model.set('src', '/localImage?path=' + encodeURIComponent(localImagePath));
          }
          else {
            this.model.set('src','assets/images/' + this.model.get('srcFile'));
          }
        },

        browseImage: function() {
          if (!window.ntkElectron) {
            // Not running inside the Electron app (e.g. a remote browser client) -
            // no local file picker available, fall back to the assets/images field.
            return;
          }

          var self = this;
          window.ntkElectron.pickImageFile().then(function(filePath) {
            if (filePath) {
              self.model.set('localImagePath', filePath);
              self.setSrc();
            }
          });
        },

	});
});
