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

    <div class="widgetBody" rv-class-codepaused="widget:codePaused">
        <div class="codePausedNote" title="This code came from another patch. Use Run code at the top of the window to run it.">paused</div>
        <div class="widgetBodyLeft">
            <div class="inletValue"><span rv-text="widget:in1 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:in2 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:in3 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:in4 | rounded">0</span></div>
        </div>
        <div class="widgetBodyRight">
            <div class="inletValue"><span rv-text="widget:out1 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:out2 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:out3 | rounded">0</span></div>
            <div class="inletValue"><span rv-text="widget:out4 | rounded">0</span></div>
        </div>

    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:outs" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content"><textarea class="filterFunction" rv-value="widget:filter"/><hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/code/" target="_blank">Widget help</a>
        </div>
    </div>
</div>