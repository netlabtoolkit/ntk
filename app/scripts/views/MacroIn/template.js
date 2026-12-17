<div class="widgetAuthoring">
    <div class="widgetTop typeLogic">
        <div class="title dragHandle">
            {widget:title} <div class="remove">×</div>
        </div>
    </div>

    <div class="widgetLeft">
        <div class='inlets'></div>
    </div>

    <div class="widgetBody">
        <div class="macroPortName" rv-hide="widget:isTrigger">macro inlet <span rv-text="widget:macroPort"></span></div>
        <div class="macroPortName" rv-show="widget:isTrigger">macro trigger &#9656;</div>
        <div class="dialwrapper" style="position:relative;">
            <div class="display outvalue" rv-text="widget:out | rounded">0</div>
            <div style="position:relative;"><input type="text" class="dial" rv-value="widget:in" rv-knob="widget:in"/></div>
        </div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:outs" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <label class="checkboxLabel" title="this is the macro's trigger: the port on the left of its title bar, for another widget's next to start what's inside"><input type="checkbox" rv-checked="widget:isTrigger"> trigger</label>
            <div class="hint">One inlet of the macro this is in. Double-click the title to name the inlet; its place top to bottom sets the order.</div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/macro/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
