define([],
function () {
	// A range field (input/output floor/ceiling) as a number, or its
	// default when it's blank or not a number.
	function rangeValue(value, defaultValue) {
		var n = parseInt(value, 10);
		return isNaN(n) ? defaultValue : n;
	}

	// Static signal chain functions
	return {
		RANGE_DEFAULTS: { inputFloor: 0, inputCeiling: 1023, outputFloor: 0, outputCeiling: 1023 },
		/**
		 * Scales a signal
		 * Requires that the configuration options are present on the Widget's model
		 *
		 * A plain linear transform - an input outside [inputFloor,
		 * inputCeiling] extrapolates straight through to an output outside
		 * [outputFloor, outputCeiling] by default (matches the common
		 * "map"-style convention, e.g. Arduino's own map()), which several
		 * widgets (Process, OSCIn, CloudIn) may already rely on for
		 * deliberate signal gain/extrapolation on values they don't fully
		 * control the range of. Pass clampOutput=true to instead pin the
		 * result to the output range - added for GroveSensor, where a raw
		 * hardware sensor reading landing outside its expected range (e.g.
		 * a ToF sensor's "no target" sentinel, or an accelerometer spike)
		 * is a hazard, not a technique - see GroveSensor.js's call site.
		 * Every other caller invokes this with just (input, model) via
		 * WidgetMulti's generic signalChainFunctions loop, so clampOutput
		 * is always undefined/false for them - no behavior change.
		 *
		 * @param {number} input
		 * @param {object} model
		 * @param {boolean} [clampOutput] pin the result to [outputFloor, outputCeiling]
		 * @return {number}
		 */
		scale: function(input, model, clampOutput) {
			// A blank or non-numeric range field counts as its default
			// (0 / 1023) - parseInt('') made every value NaN (#136).
			var output,
				inputCeiling = rangeValue(model.inputCeiling, 1023),
				outputCeiling = rangeValue(model.outputCeiling, 1023),
				inputFloor = rangeValue(model.inputFloor, 0),
				outputFloor = rangeValue(model.outputFloor, 0);

			// process data here
			var inputRange = inputCeiling - inputFloor,
				outputRange = outputCeiling - outputFloor;

			// Equal input min and max would divide by zero (NaN/Infinity).
			if(inputRange === 0) return outputFloor;

			var scalingFactor = outputRange / inputRange;

			output = ((parseFloat( input, 10) - inputFloor) * scalingFactor) + outputFloor;

			if(clampOutput) {
				// min/max rather than assuming outputFloor < outputCeiling -
				// a widget could configure an inverted output range (floor
				// above ceiling) to flip a signal via the range fields alone.
				var lowerBound = Math.min(outputFloor, outputCeiling),
					upperBound = Math.max(outputFloor, outputCeiling);
				output = Math.min(upperBound, Math.max(lowerBound, output));
			}

			return output;
		},
		/**
		 * Inverts a signal
		 *
		 * @param {number} input
		 * @return {number}
		 */
		invert: function(input, model) {
			var output = parseFloat(input, 10);

			if(model.invert) {

				output = (output - (output * 2)) + rangeValue(model.outputCeiling, 1023);
			}

			return output;
		},
		/**
		 * Applies a single arithmetic operation (+, -, *, /) with a fixed
		 * operand to a signal. Requires model.mathOperator/mathOperand.
		 * mathOperator: 'none' (or any other unrecognized value) passes
		 * the input through unchanged. Division by zero also returns the
		 * input unchanged rather than NaN/Infinity.
		 *
		 * @param {number} input
		 * @return {number}
		 */
		math: function(input, model) {
			var output = parseFloat(input, 10);
			var operand = parseFloat(model.mathOperand, 10);

			switch(model.mathOperator) {
				case '+':
					return output + operand;
				case '-':
					return output - operand;
				case '*':
					return output * operand;
				case '/':
					return operand === 0 ? output : output / operand;
				case 'none':
				default:
					return output;
			}
		},
		/**
		 * Rounds a signal to a whole number when the widget is in int mode
		 * Requires model.valueType to be present on the Widget's model
		 *
		 * @param {number} input
		 * @return {number}
		 */
		roundToInt: function(input, model) {
			if(model.valueType === 'int' && input !== '' && !isNaN(input)) {
				return Math.round(parseFloat(input, 10));
			}

			return input;
		},
	};
});
