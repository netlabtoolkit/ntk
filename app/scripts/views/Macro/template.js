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

    <div class="widgetBody" title="Double-click to go inside">
        <div class="macroLabels macroInLabels">
            <div rv-each-inlet="widget:ins" rv-text="inlet.title"></div>
        </div>
        <div class="macroLabels macroOutLabels">
            <div rv-each-outlet="widget:outs" rv-text="outlet.title"></div>
        </div>
        <div class="macroInfo"><span rv-text="widget:memberCount"></span> inside<br>double-click to open</div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:outs" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <div class="hint">Double-click the macro to go inside. Add a Macro In or Macro Out there for each port.</div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/macro/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
