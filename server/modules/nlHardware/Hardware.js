
function testRunWithoutHardware() {
	return !!process.env.NTK_SCRATCH_PATCH && !process.env.NTK_TEST_HARDWARE;
}

// Stands in for a device model in a test launch: takes values and pin
// modes like the real one, connects to nothing.
function inertModel(type) {
	var EventEmitter = require('events').EventEmitter;
	console.log('[Hardware] test run: not connecting to', type);
	var model = new EventEmitter(), values = {};
	model.type = type;
	model.get = function(field) { return values[field]; };
	model.set = function(field, value) { values[field] = value; };
	model.connected = false;
	model.setIOMode = function() {};
	model.setPollSpeed = function() {};
	model.close = function() {};
	return model;
}

module.exports = function(options) {
	//var domain = require('domain').create();

	//domain.on('error', function(error) {
		//console.log('domain ERROR!!!', error);
	//});

	//domain.run(function() {

	if(options === undefined) {
		options = {deviceType: 'ArduinoUno'};
	}

	var deviceType = options.deviceType;
		var modelMap = {
			ArduinoUno: './ArduinoModel',
			OSC: './OSC',
			Cloud: './CloudModel',
			WiThrottle: './WiThrottleModel',
			network: './NetworkModel',
		};
		var sensors = [],
			outputs = {};

		//this.outputs = outputs;


		var deviceTypeParsed = deviceType.split(":");
		deviceTypeParsed = deviceTypeParsed[0];
		options.deviceType = deviceTypeParsed;

		//console.log('modelMap chose', deviceTypeParsed, options);

		// Test launches (NTK_SCRATCH_PATCH, see electronApp.js) never
		// reach a real board or broker: a patch copied from Phil's opened
		// his workshop board from the test window (2026-12-14). Set
		// NTK_TEST_HARDWARE=1 to test with hardware on purpose.
		var model = (testRunWithoutHardware() && deviceTypeParsed !== 'OSC') ?
			inertModel(deviceTypeParsed) :
			new require(modelMap[deviceTypeParsed])(options);
		this.model = model;
		this.model.address = deviceType;

		var Hardware = {
			model: model,
			modelType: deviceType,
			setPollSpeed: function(highLow) {
				this.model.setPollSpeed(highLow);
			},

		};
	//});


	return Hardware;
}

module.exports.testRunWithoutHardware = testRunWithoutHardware;
