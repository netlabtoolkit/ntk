<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="start" alt="trigger" title="trigger: counts one, like in1-in3">&#9656;</div></div>
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="done" alt="next" title="next: pulses when the count reaches max (min when counting down)" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeLogic">
        <div class="title dragHandle">
            {widget:title} <div class="remove">×</div>
        </div>
    </div>

    <div class="widgetLeft">
        <div class='inlets'>
            <div rv-each-inlet="widget:bodyIns" rv-title="inlet.title" rv-data-field="inlet.to" class='inlet'>&middot;</div>
        </div>
    </div>

    <div class="widgetBody">
        <div class="widgetBodyLeft">
            <div class="inletValue"><span rv-text="widget:in1 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:in2 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:in3 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:in4 | rounded">0</span></div>
        </div>
        <div class="widgetBodyRight">
            <div class="inletValue"><span class="outputSingle" rv-text="widget:out1 | rounded">0</span></div>
            <br>
        </div>

    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:bodyOuts" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <label>increment</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:increment"><br>
            <label title="The first value a count reaches. To pulse next every N counts, set min 1 and max N.">min</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:outputFloor" title="The first value a count reaches. To pulse next every N counts, set min 1 and max N."><br>
            <label title="next pulses when a count lands here; the next count wraps to min.">max</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:outputCeiling" title="next pulses when a count lands here; the next count wraps to min."><br>
            <label>threshold</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:threshold"><br>
            <label>count val</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:output">
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/count/" target="_blank">Widget help</a>
        </div>
    </div>
</div>