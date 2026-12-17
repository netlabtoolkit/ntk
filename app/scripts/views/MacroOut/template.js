<div class="widgetAuthoring">
    <div class="widgetTop typeLogic">
        <div class="title dragHandle">
            {widget:title} <div class="remove">×</div>
        </div>
    </div>

    <div class="widgetLeft">
        <div class='inlets'>
            <div rv-each-inlet="widget:ins" rv-title="inlet.title" rv-data-field="inlet.to" class='inlet'>&middot;</div>
        </div>
    </div>

    <div class="widgetBody">
        <div class="macroPortName" rv-hide="widget:isNext">macro outlet <span rv-text="widget:macroPort"></span></div>
        <div class="macroPortName" rv-show="widget:isNext">macro next &#9656;</div>
        <div class="macroPortValue" rv-text="widget:in | rounded">0</div>
    </div>

    <div class="widgetRight">
        <div class='outlets'></div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <label class="checkboxLabel" title="this is the macro's next: the port on the right of its title bar - wire what's inside's next into this"><input type="checkbox" rv-checked="widget:isNext"> next</label>
            <div class="hint">One outlet of the macro this is in. Double-click the title to name the outlet; its place top to bottom sets the order.</div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/macro/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
