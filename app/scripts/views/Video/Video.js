define([
		'backbone',
		'rivets',
		'views/item/WidgetMulti',
		'text!./template.js',
		'utils/PropertyInputs',
	],
	function(Backbone, rivets, WidgetView, Template, PropertyInputs) {
		'use strict';

		// The three inputs under Play are property inputs
		// (plans/property-inputs.md, 2026-12-12): each one's menu in the
		// more panel says what it sets. They start as speed, time and
		// opacity, the old fixed inputs.
		var PROPERTY_INPUTS = [
			{field: 'prop1', prop: 'videoProperty1', shown: 'prop1Shown', label: 'prop1Label'},
			{field: 'prop2', prop: 'videoProperty2', shown: 'prop2Shown', label: 'prop2Label'},
			{field: 'prop3', prop: 'videoProperty3', shown: 'prop3Shown', label: 'prop3Label'},
		];
		// Which of Video's own fields each property sets.
		var FIELD_MAP = {speed: 'speed', time: 'time', opacity: 'opacity', volume: 'volume',
			x: 'left', y: 'top', scale: 'displayWidth', rotation: 'rotation'};

		// done stays at 1023 this long - long enough to see, like SpeechOut's.
		var DONE_MS = 200;

		return WidgetView.extend({
			// start / done are header ports (plans/control-flow.md). start
			// plays the clip from the beginning when it rises past the
			// threshold and keeps playing when it falls, so a done pulse
			// from another widget can start it; Play stays in the body and
			// still plays only while held high. done pulses 1023 for
			// DONE_MS when the clip plays to its end (never with loop on).
			ins: [
				{title: 'trigger', to: 'start', header: true},
				{title: 'Play', to: 'play'},
				{title: 'speed', to: 'prop1'},
				{title: 'time', to: 'prop2'},
				{title: 'opacity', to: 'prop3'},
			],
			// A patch saved before the property inputs has its cables on
			// the old fixed inputs' fields (PatchLoader moves them).
			renamedInlets: {speed: 'prop1', time: 'prop2', opacity: 'prop3'},
			outs: [
				{title: 'next', from: 'done', to: 'out1', header: true},
			],
			typeID: 'Video',
			categories: ['media'],
			description: 'Play a video, started by a sensor, a button or another widget.',
			className: 'video',
			template: _.template(Template),
			sources: [],
			widgetEvents: {
				'change .loop': 'loopChange',
				'change .continuous': 'continuousChange',
				'change .displayWidth': 'setVideoDimensions',
				'mouseup .detachedEl': 'imgMoved',
        'change .srcFile': 'srcFileChange',
        'click .browseVideo': 'browseVideo',
        'click .playToggle': 'togglePlay',
			},

			initialize: function(options) {
				WidgetView.prototype.initialize.call(this, options);

				// Read by onModelChange, which the set below already fires.
				this.lastStart = 0;
				this.doneTimer = null;
				this.lastPropIns = {};

				this.model.set({
					src: 'assets/video/nyc_people.mp4',
          srcFile: 'nyc_people.mp4',
          localVideoPath: null,
					title: 'Video',

					start: 0,
					done: 0,
					play: 0,
					playText: "Pause",
					// Whether the video element is actually playing right
					// now - drives the play/pause button's look. Kept in
					// step by the element's own events (see onRender), so
					// it's right however playback started or stopped.
					isPlaying: false,
					toggle: 0,
					volume: 100.0,
					speed: 100.0,
					time: 0,
					loop: false,
					continuous: false,
					threshold: 512,

					activeControlParameter: 'left',
					controlParameters: [{
						name: 'X',
						parameter: 'left',
					}, {
						name: 'Y',
						parameter: 'top',
					}, {
						name: 'opacity',
						parameter: 'opacity',
					}, ],
					displayWidth: 500,
					left: 100,
					top: 200,
					opacity: 100,
					rotation: 0,
					prop1: '',
					prop2: '',
					prop3: '',
					videoProperty1: 'speed',
					videoProperty2: 'time',
					videoProperty3: 'opacity',
				});

				this.playing = false;

				this.domReady = false;

			},

			onRender: function() {
				WidgetView.prototype.onRender.call(this);
				var self = this;
				if (!app.server) {
					this.$('.detachedEl').css('cursor', 'move');
					this.$('.detachedEl').css('position', 'fixed');
					this.$('.detachedEl').draggable({
						cursor: "move"
					});

					// The play/pause button (and this.playing, which the
					// Play inlet's threshold logic reads) follow what the
					// element is really doing. Without the 'ended' case a
					// clip that ran out with loop off still counted as
					// playing: nothing showed that it had stopped, and
					// the Play inlet couldn't start it again until its
					// input had dropped below the threshold and come back.
					var videoEl = this.$(".video")[0];
					if (videoEl) {
						videoEl.addEventListener('play', function() { self.setPlayingState(true); });
						videoEl.addEventListener('pause', function() { self.setPlayingState(false); });
						videoEl.addEventListener('ended', function() {
							self.setPlayingState(false);
							self.pulseDone();
						});
					}

					// Every render builds a new <video width="500"> - apply
					// the saved width to it (wiring anything into the
					// widget re-renders it, which used to snap it back
					// to 500).
					this.applyDisplayWidth();
					PropertyInputs.enableScrub(this, PROPERTY_INPUTS, FIELD_MAP);

					//console.log("vid: " + this.$(".video")[0].currentSrc);
					this.domReady = true;
					this.init = false;

					$(document).ready(function() {
						//console.log('ready')
            self.setSrc();
					});

				}

				//console.log($(".video")[0].duration);
				PropertyInputs.update(this, PROPERTY_INPUTS, FIELD_MAP, {});
			},

			// A patch's saved last input values aren't applied again on
			// load (the video may have been moved since).
			setFromModel: function(model) {
				PropertyInputs.remember(this, PROPERTY_INPUTS, model);
				return WidgetView.prototype.setFromModel.call(this, model);
			},

			onModelChange: function(model, options) {
				PropertyInputs.update(this, PROPERTY_INPUTS, FIELD_MAP, model.changedAttributes() || {});
				// Off the model, not only the width field's own DOM event
				// (setVideoDimensions) - so a width that arrives any other
				// way is applied too, in particular a loaded patch's saved
				// width, which is set on the model after the widget has
				// already rendered at the default.
				if (this.domReady && (model.changedAttributes().displayWidth !== undefined || model.changedAttributes().rotation !== undefined)) {
					this.applyDisplayWidth();
				}

				// start rising past the threshold plays from the beginning.
				// Compared with the last value handled, not just "listed as
				// changed": Backbone fires this again with the same changes
				// after a nested set (CLAUDE.md). Only a value arriving
				// through a cable counts (syncWithSource marks those with
				// updateNoTrigger), as in Scene - not one a patch loads.
				if (this.domReady && !app.server && options && options.updateNoTrigger &&
					model.changedAttributes().start !== undefined) {
					var start = parseFloat(this.model.get('start')) || 0,
						startThreshold = parseFloat(this.model.get('threshold'));
					if (isNaN(startThreshold)) { startThreshold = 512; }
					var rose = this.lastStart < startThreshold && start >= startThreshold;
					this.lastStart = start;
					if (rose) { this.playFromStart(); }
				}

				if (this.domReady) {

					if (!app.server && model.changedAttributes().volume !== undefined) {
						var vol = parseFloat(this.model.get('volume'));
						this.$(".video")[0].volume = isNaN(vol) ? 1 : Math.max(0, Math.min(100, vol)) / 100;
					}

					if (!app.server && (model.changedAttributes().play != undefined || model.changedAttributes().speed != undefined || model.changedAttributes().time != undefined)) {
						var play = parseInt(this.model.get('play'), 10);
						var volume = Math.min(parseFloat(this.model.get('volume')) / 100, 1.0);
						var speed = parseFloat(this.model.get('speed')) / 100;
						var time = parseFloat(this.model.get('time'));
						var threshold = parseInt(this.model.get('threshold'));
						var videoEl = this.$(".video")[0];

						if (model.changedAttributes().speed != undefined) {
							videoEl.playbackRate = speed;
						}

						if (model.changedAttributes().time != undefined) {
							// 'time' arrives in NTK's standard 0-1023 control range (see
							// Knob.js), not in seconds - scale it onto the video's actual
							// duration so the full range of an incoming knob/slider maps
							// across the whole video, instead of almost every value
							// clamping to the very end of a short clip.
							var duration = videoEl.duration || 0;
							var timeLimited = (time / 1023) * duration;
							timeLimited = Math.min(timeLimited, duration);
							timeLimited = Math.max(timeLimited, 0);
							videoEl.currentTime = timeLimited;
						}
						if (model.changedAttributes().play != undefined) {

							if (!this.model.get('continuous')) {
								if (play >= threshold && !this.playing) {
									videoEl.play();
									this.playing = true;
									this.model.set('playText', "Play");
								} else if (play < threshold && this.playing) {
									videoEl.pause();
									this.playing = false;
									this.model.set('playText', "Pause");
								}
							}
						}
					}
				}

			},

			loopChange: function(e) {
				if (!app.server) {
          //this.$(".video")[0].load();
					this.$(".video")[0].loop = this.model.get('loop');
				}
			},

			onRemove: function() {
				clearTimeout(this.doneTimer);
			},

			/**
			 * playFromStart - what start does: play the clip from the
			 * beginning, unless it's already playing.
			 *
			 * @return {void}
			 */
			playFromStart: function() {
				var videoEl = this.$(".video")[0];
				if (!videoEl || !videoEl.paused) { return; }
				videoEl.loop = this.model.get('loop');
				videoEl.currentTime = 0;
				videoEl.play();
			},

			/**
			 * pulseDone - done goes to 1023 and back to 0 after DONE_MS.
			 *
			 * @return {void}
			 */
			pulseDone: function() {
				var self = this;
				clearTimeout(this.doneTimer);
				this.model.set('done', 1023);
				this.doneTimer = setTimeout(function() { self.model.set('done', 0); }, DONE_MS);
			},

			setPlayingState: function(playing) {
				this.playing = playing;
				this.model.set({isPlaying: playing, playText: playing ? "Play" : "Pause"});
			},

			// The button next to the Play inlet's label - plays or pauses
			// directly, so the widget can be tried without wiring anything
			// into Play. A clip that has ended starts again from the top.
			togglePlay: function(e) {
				if (app.server) { return; }
				var videoEl = this.$(".video")[0];
				if (!videoEl) { return; }
				if (videoEl.paused || videoEl.ended) {
					videoEl.loop = this.model.get('loop');
					videoEl.play();
				}
				else {
					videoEl.pause();
				}
			},

			// Width in pixels; height follows the video's own proportions.
			applyDisplayWidth: function() {
				if (app.server) { return; }
				var width = parseInt(this.model.get('displayWidth'), 10);
				if (!(width > 0)) { return; }
				var degrees = parseFloat(this.model.get('rotation')) || 0;
				this.$('.detachedEl').css({width: width + 'px', height: 'auto',
					transform: degrees ? 'rotate(' + degrees + 'deg)' : ''});
			},

			setVideoDimensions: function() {
				if (!app.server) {
					this.applyDisplayWidth();
          this.$(".video")[0].loop = this.model.get('loop');

          if (this.model.get('continuous')) {
            this.playing = true;
            this.$(".video")[0].play();
            this.model.set('playText', "Play");
          }
				}
			},

			continuousChange: function(e) {
				if (!app.server) {
					if (this.model.get('continuous')) {
						this.$(".video")[0].loop = this.model.get('loop');
						this.$(".video")[0].play();
						this.playing = true;
						this.model.set('playText', "Play");
					}
				}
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

			srcFileChange: function() {
				// Typing a bundled asset filename should take back over from a
				// previously browsed-to local file, not be silently ignored.
				this.model.set('localVideoPath', null);
				this.setSrc();
			},

			setSrc: function() {
				var localVideoPath = this.model.get('localVideoPath');

				if (localVideoPath) {
					// Served through /localVideo (see routes.js) rather than as a direct
					// file:// src - Chromium blocks file:// media loads from a page loaded
					// over http, which is how this app's renderer is loaded.
					this.model.set('src', '/localVideo?path=' + encodeURIComponent(localVideoPath));
				}
				else {
					this.model.set('src', 'assets/video/' + this.model.get('srcFile'));
				}

        this.$(".video")[0].load();
        this.setVideoDimensions();
        this.loopChange();
			},

			browseVideo: function() {
				if (!window.ntkElectron) {
					// Not running inside the Electron app (e.g. a remote browser client) -
					// no local file picker available, fall back to the assets/video field.
					return;
				}

				var self = this;
				window.ntkElectron.pickVideoFile().then(function(filePath) {
					if (filePath) {
						self.model.set('localVideoPath', filePath);
						self.setSrc();
					}
				});
			},

		});
	});
