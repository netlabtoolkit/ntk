define([
],
function(){
	var frameCount = 0;

	var TimingController = function() {
		this.frameCallbacks = [];
		this.frameContexts = [];
		this.originalCallbacks = [];

		window.requestAnimationFrame(this.tick.bind(this));
	};

	TimingController.prototype = {
		tick: function(timeStamp) {
			var callbacks = this.frameCallbacks;

			for(var i=callbacks.length-1; i>=0; i--) {
				callbacks[i].call(this.frameContexts[i], frameCount, timeStamp);
			}

			frameCount++;

			window.requestAnimationFrame( this.tick.bind(this) );
		},
		/**
		 * Register a callback that will be called on each frame
		 *
		 * @param {function} callback
		 * @param {object} context
		 */
		// A callback is one function for one widget: (callback, context)
		// together. By the function alone, every widget registering a
		// method from its class (NeoPixel's renderPreview) replaced the
		// one before it, so only the newest NeoPixel animated on screen
		// (found 2026-12-14 pasting a NeoPixel) - and removing one widget
		// stopped another's.
		indexOfCallback: function(callback, context) {
			for(var i=0; i<this.originalCallbacks.length; i++) {
				if(this.originalCallbacks[i] === callback && this.frameContexts[i] === context) {
					return i;
				}
			}
			return -1;
		},
		registerFrameCallback: function(callback, context) {
			if(this.indexOfCallback(callback, context) < 0) {
				this.frameCallbacks.push(callback);
				this.frameContexts.push(context);
				this.originalCallbacks.push(callback);
			}
		},
		removeFrameCallback: function(callback, context) {
			var callbackIndex = this.indexOfCallback(callback, context);

			if(callbackIndex >= 0) {
				this.frameCallbacks.splice(callbackIndex, 1);
				this.originalCallbacks.splice(callbackIndex, 1);
				this.frameContexts.splice(callbackIndex, 1);
			}

		},


	};

	return TimingController;
});
