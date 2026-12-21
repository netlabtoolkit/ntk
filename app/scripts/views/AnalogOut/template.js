<div class="widgetAuthoring">
    <div class="widgetTop typeIO">
        <div class="title dragHandle">
        { widget:title } <div class="remove">×</div>
        </div>
    </div>

    <div class="widgetLeft">
        <div class='inlets'>
            <div rv-each-inlet="widget:ins" rv-title="inlet.title" rv-data-field="inlet.to" class='inlet'>&middot;</div>
        </div>
    </div>

    <div class="widgetBody">
        <div class="dialwrapper" style="position:relative;">
            <div class="display invalue" rv-text="widget:in | rounded">100</div>
            <div class="display outvalue" rv-text="widget:out | rounded">1023</div>
            <div style="position:relative;"><input type="text" class="dial" rv-value="widget:in" rv-knob="widget:in"/></div>
            <div class="simLED" rv-style-opacity="widget:ledOpacity" title="Simulated LED brightness"></div>
            <div class="onOffTag" rv-show="widget:onOffPin" title="This pin can only switch on and off: it comes on from the middle of the range">on/off</div>
        </div>
    </div>

    <div class="widgetRight">
        <div class=rightTab><input type="checkbox" rv-checked="widget:activeOut" /></div>
        <div class=rightTab>
            <div rv-each-source="sources" class="settings">
                <input type='text' rv-value="source.map.destinationField | capitalize" rv-show="source.model.attributes.type | exists">
            </div>
        </div>
    </div>
    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
        <label class="narrowLabel wordLabel">Device</label> <select type="text" rv-value="widget:deviceType">
          <option selected value="ArduinoUno">Serial</option>
          <option selected value="network">Network</option>
        </select><br>
            <div class="deviceIp" rv-class-networkmode="widget:deviceType | isNetworkDeviceType">
              <label class="narrowLabel wordLabel">ip</label> <input class="address" type="text" pattern="[0-9]*" rv-value="widget:server">
            </div>
            <div class="devicePort" rv-class-networkmode="widget:deviceType | isNetworkDeviceType">
              <label class="narrowLabel wordLabel">port</label> <input class="port" type="text" pattern="[0-9]*" rv-value="widget:port">
            </div>
            <div class="serialPortPicker" rv-class-networkmode="widget:deviceType | isNetworkDeviceType">
              <label class="narrowLabel wordLabel">port</label> <select class="serialPortSelect" rv-value="widget:server">
                <option value="auto">Auto-detect</option>
              </select>
            </div>
            <hr>
            <!-- An on/off-only pin (AnalogOut.js refreshOnOff): gamma does
                 nothing there, so the note takes its place; the setting is
                 kept for when the widget goes to a pin that can dim. -->
            <div rv-hide="widget:onOffPin">
            <label class="narrowLabel wordLabel">gamma</label> <input type="checkbox" rv-checked="widget:gammaCorrect" /> LED gamma curve<br>
            <div rv-show="widget:gammaCorrect">
              <label class="narrowLabel wordLabel">value</label> <input class="moreParam" type="text" pattern="[0-9.]*" rv-value="widget:gammaValue">
            </div>
            </div>
            <div class="onOffNote" rv-show="widget:onOffPin">This pin can only switch on and off: it comes on from the middle of the range. No gamma curve.</div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/analogout/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
