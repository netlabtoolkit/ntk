define([
	'backbone',
	'rivets',
	'views/item/WidgetMulti',
	'text!./template.js',
	'utils/PropertyInputs',
	'utils/CleanHtml',
],
function(Backbone, rivets, WidgetView, Template, PropertyInputs, CleanHtml){
    'use strict';

    var HTML_INPUTS = [
        {field: 'in',  prop: 'inputProperty',  cls: 'inputElementClass'},
        {field: 'in2', prop: 'inputProperty2', cls: 'inputElementClass2'},
        {field: 'in3', prop: 'inputProperty3', cls: 'inputElementClass3'},
        {field: 'in4', prop: 'inputProperty4', cls: 'inputElementClass4'},
    ];
    var HTML_INS = [
        {title: 'in 1', to: 'in'},
        {title: 'in 2', to: 'in2'},
        {title: 'in 3', to: 'in3'},
        {title: 'in 4', to: 'in4'},
    ];

	return WidgetView.extend({
		typeID: 'HTML',
        categories: ['UI'],
        description: 'Put your own HTML and CSS on the screen, and let values change parts of it.',
		className: 'htmlWidget',
		template: _.template(Template),
		sources: [],
        widgetEvents: {
            'mouseup .detachedEl': 'imgMoved',

		},

		initialize: function(options) {
			WidgetView.prototype.initialize.call(this, options);
            // Before the defaults below: setting them runs onModelChange.
            this.lastIns = {};

			this.model.set({
				ins: HTML_INS,
				title: 'HTML',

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
				appendText: false,
                left: 250,
                top: 200,
				opacity: 100,
                userHtml: "<div>\n   <div class='elementa'>temp</div>\n   <div class='elementb'>humidity</div>\n</div>",
                userCss: ".elementa {background-color: green; color: white; width: 60px;}\n.elementb {background-color: blue; color: white; width: 60px;}",
                // Four inputs, each setting one property of the elements
                // with one class. Input 1 keeps its original field names
                // (in / inputProperty / inputElementClass) so older
                // patches load unchanged.
                in2: 0,
                in3: 0,
                in4: 0,
                inputElementClass: 'elementa',
                inputProperty: 'width',
                inputElementClass2: 'elementb',
                inputProperty2: 'width',
                inputElementClass3: 'elementa',
                inputProperty3: 'opacity',
                inputElementClass4: 'elementb',
                inputProperty4: 'opacity',

			});


            this.domReady = false;
            

		},

        onRender: function() {
			// Before the base onRender, which binds the template (CLAUDE.md).
			// The HTML box can't run code (utils/CleanHtml.js).
			rivets.formatters.cleanHtml = CleanHtml.clean;
			WidgetView.prototype.onRender.call(this);
			//var self = this;
            if(!app.server) {
                this.$( '.detachedEl' ).css( 'cursor', 'move' );
                this.$( '.detachedEl' ).css( 'position', 'fixed' );
                this.$( '.detachedEl' ).draggable({ cursor: "move" });
                // Drag an input's number in the body to try it with
                // nothing wired in (numeric properties only).
                PropertyInputs.enableScrub(this, HTML_INPUTS, null);

                this.domReady = true;
            }
		},

        onModelChange: function(model) {
            if(!app.server) {
                var changed = model.changedAttributes() || {};
                var self = this;
                _.each(HTML_INPUTS, function(inp) {
                    // Act only on a new value: onModelChange runs again
                    // with the same changedAttributes() during a nested set.
                    if (changed[inp.field] === undefined || changed[inp.field] === self.lastIns[inp.field]) { return; }
                    self.lastIns[inp.field] = changed[inp.field];
                    self.applyInput(self.model.get(inp.cls), self.model.get(inp.prop), self.model.get(inp.field));
                });
            }
        },
        
/*        rotate: function(element,degrees,axis) {
            // rotate to specific orientation
            axis = axis || "Z";
            axis = axis.toUpperCase();
            var transRotation = '';
            switch(axis) {
                case 'X': 
                    transRotation = 'rotateX(' + degrees + 'deg)';
                    break;
                case 'Y':
                    transRotation = 'rotateY(' + degrees + 'deg)';
                    break;
                case 'Z':
                    transRotation = 'rotate(' + degrees + 'deg)'; // same as rotateZ and more compatible
                    break;
            }
            element.css({'-webkit-transform' : transRotation,
                         '-moz-transform' : transRotation,
                         '-ms-transform' : transRotation,
                         '-o-transform' : transRotation, // 3D transforms (rotateX, rotateY, rotateZ) not yet support in Opera
                         'transform' : transRotation
            });
        },*/
        
        /**
         * Sets one property of every element with the class cls inside
         * the HTML box to the value input.
         */
        applyInput: function(cls, property, input) {
            if (!cls) { return; }
            var $el = this.$('.detachedEl .' + cls);
            var num = parseFloat(input);
            switch(property) {
                case "width":
                    $el.css( "width", input + "px" );
                    break;
                case "height":
                    $el.css( "height", input + "px" );
                    break;
                case "scale":
                    $el.css( "width", input + "px" );
                    $el.css( "height", input + "px" );
                    break;
                case "x":
                case "y":
                    // Moves the element from where it sits in the HTML.
                    $el.each(function() {
                        if ($(this).css('position') === 'static') { $(this).css('position', 'relative'); }
                    });
                    $el.css( property === "x" ? "left" : "top", (isNaN(num) ? 0 : num) + "px" );
                    break;
                case "opacity":
                    // 0-100, like the other widgets' opacity inlets
                    $el.css( "opacity", isNaN(num) ? 1 : Math.max(0, Math.min(100, num)) / 100 );
                    break;
                case "bgcolor":
                    $el.css( "background-color", input );
                    break;
                case "text":
                    $el.text( input );
                    break;
                case "html":
                    // Cleaned: .html() would run a <script> in the value,
                    // which can come from anywhere (CloudIn, an LLM...).
                    $el.html( CleanHtml.clean(input) );
                    break;
            }
        },

        // A saved patch puts back the inlet list it was saved with; an
        // HTML widget saved before 2026-12-09 had X / Y / opacity inlets
        // instead of in 2-4. Always use the current list.
        setFromModel: function(model) {
            WidgetView.prototype.setFromModel.call(this, model);
            this.model.set('ins', HTML_INS);
        },

        imgMoved: function(e) {
            // position:fixed box - read raw css left/top (round-trips with
            // the rv-positionx/y binders); .offset() adds page scroll and
            // drifts the box on every move. Clamp so it stays reachable.
            var $box = this.$('.detachedEl');
            var left = parseInt($box.css('left'), 10) || 0;
            var top = parseInt($box.css('top'), 10) || 0;
            left = Math.max(0, Math.min(left, (window.innerWidth || 1200) - 60));
            top = Math.max(0, Math.min(top, (window.innerHeight || 800) - 40));
            $box.css({ left: left + 'px', top: top + 'px' });
            this.model.set('left', left);
            this.model.set('top', top);
        },

	});
});


