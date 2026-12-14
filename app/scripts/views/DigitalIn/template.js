<div class="widgetAuthoring">
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="done" alt="next" title="next: pulses when the input turns on" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeIO">
        <div class="title dragHandle">
            {widget:title} <div class="remove">×</div>
        </div>
    </div>
    <div class="widgetLeft">
        <div class=leftTab><input type="checkbox" rv-checked="widget:active" /></div>
        <div class=leftTab>
            <div rv-each-source="sources" class="settings">
                <input type='text' rv-value="source.map.sourceField | capitalize">
            </div>
        </div>
    </div>

    <div class="widgetBody">
        <div class="dialwrapper" style="position:relative;">
            <div class="display invalue" rv-text="widget:in | rounded">100</div>
            <div class="display outvalue" rv-text="widget:out | rounded">1023</div>
            <div style="position:relative;"><input type="text" class="dial" rv-value="widget:in" rv-knob="widget:in"/></div>
        </div>

        <table class="rangeTable" border="0" cellspacing="3" cellpadding="0">
          <tr>
            <td><input class="range-input" type="text" pattern="[0-9]*" rv-value="widget:outputFloor"></td>
            <td><input class="range-input" type="text" pattern="[0-9]*" rv-value="widget:outputCeiling"></td>
          </tr>
        </table>

        <div class="options">
              <ul>
                <li title="invert" class='invert' rv-class-active="widget:invert">inv</li>
                <li title="smoothing" class="smoothing" rv-class-active="widget:smoothing">smo</li>
                <li title="easing" class="easing" rv-class-active="widget:easing">eas</li>
              </ul>
        </div>
    </div>
    <div class="widgetRight">
            <!-- <div class="outlet" draggable="true"></div> -->
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:bodyOuts" rv-title="outlet.title" rv-data-field="outlet.to"><div class="dot">&middot;</div></div>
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
          </div><hr>
            input range<br>
            <label class="narrowLabel wordLabel">min</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:inputFloor">
            <label class="narrowLabel">max</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:inputCeiling"><br>
            <label class="narrowLabel wordLabel">ease</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:easingAmount"><br>
            <label class="narrowLabel wordLabel">smooth</label> <input class='smoothingAmount moreParam' type="text" pattern="[0-9]*" rv-value="widget:smoothingAmount">
            <hr>
            <label title="On: for a plain button or switch wired between the pin and GND - the pin's pull-up resistor, and pressed still reads high. Off: for a sensor module that sends its own on/off signal (touch, PIR motion, Grove button...) or a button wired to 3.3V. Reads backwards (on when nothing's happening)? Untick this."><input type="checkbox" rv-checked="widget:pullup"> pull-up</label>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/digitalin/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
