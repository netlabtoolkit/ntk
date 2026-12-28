<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="trigger" alt="trigger" title="trigger: presses the button when this rises past 512, lets go when it falls below">&#9656;</div></div>
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="done" alt="next" title="next: pulses on each press" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeUI">
        <div class="title dragHandle">
        { widget:title } <div class="remove">×</div>
        </div>
    </div>
        
    <div class="widgetLeft">
        <div class='inlets'>
            <div rv-each-inlet="widget:bodyIns" rv-title="inlet.title" rv-data-field="inlet.to" class='inlet'>&middot;</div>
        </div>
    </div>

    <div class="widgetBody">
        <div class="widgetBodyLeft">
            <div class="inletValue"></div>
        </div>
        <div class="widgetBodyRight">
            <div class="outletValue">
                <input class="buttonOff" class="outputParam" type="text" pattern="[0-9]*" rv-value="widget:outputFloor | rounded">
                <input class="buttonOn" class="outputParam" type="text" pattern="[0-9]*" rv-value="widget:outputCeiling | rounded" rv-hide="widget:onText">
                <input class="buttonOn buttonOnText" type="text" readonly rv-show="widget:onText" rv-value="widget:onText" rv-title="widget:onText" title="sent while the button is held: set in the more panel">
            </div>
        </div>
        <br><br>

        <input class="buttonLabel" class="fullWidthInput" type="text" rv-value="widget:buttonLabel">
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:bodyOuts" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <label class="narrowLabel wordLabel">width</label> <input class="buttonWidth" class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:buttonWidth"><br>
            <label class="narrowLabel wordLabel">height</label> <input class="buttonHeight" class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:buttonHeight"><br>
            <label class="narrowLabel wordLabel">size</label> <input class="buttonFontSize" class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:buttonFontSize"><br>
            <label class="narrowLabel wordLabel" title="text to send in place of the on value while the button is held; empty sends the on number">on text</label> <input class="buttonOnTextField" type="text" placeholder="the on number" rv-value="widget:onText"><br>
            <label class="narrowLabel wordLabel" title="unchecked, letting go of the button sends nothing, so out keeps the on value">send off</label> <input class="buttonSendOff" type="checkbox" rv-checked="widget:sendOff"><br>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/button/" target="_blank">Widget help</a>
        </div>
    </div>
</div>

<% if(!server) { %>
    <div class="detachedEl" 
        rv-style-opacity="widget:opacity"
        rv-positionx="widget:left"
        rv-positiony="widget:top">
        <button class="theButton"></button>
        <div class="dragKnob widgetAuthoring">Drag</div>
    </div>
<% } %>
