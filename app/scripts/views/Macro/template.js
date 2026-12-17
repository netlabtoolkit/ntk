<div class="widgetAuthoring">
    <!-- trigger / next: from a Macro In / Out inside set as the trigger or next (Patcher.refreshMacroPorts) -->
    <div class="headerPorts headerStart" rv-show="widget:triggerField"><div class="inlet headerPort" rv-data-field="widget:triggerField" alt="trigger" title="trigger: goes to the Macro In inside that's set as the trigger">&#9656;</div></div>
    <div class="headerPorts headerDone" rv-show="widget:nextField"><div class="outlet headerPort" rv-data-field="widget:nextField" alt="next" title="next: comes from the Macro Out inside that's set as next">&#9656;</div></div>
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

    <div class="widgetBody" title="Double-click to go inside">
        <div class="macroLabels macroInLabels">
            <div rv-each-inlet="widget:bodyIns" rv-text="inlet.title"></div>
        </div>
        <div class="macroLabels macroOutLabels">
            <div rv-each-outlet="widget:bodyOuts" rv-text="outlet.title"></div>
        </div>
        <div class="macroMap" title="What's inside: its widgets and the cables between them"></div>
        <div class="macroInfo"><div class="macroKind">macro</div><span rv-text="widget:memberCount"></span> inside<br>double-click to open</div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:bodyOuts" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content">
            <div class="hint">Double-click the macro to go inside. Add a Macro In or Macro Out there for each port; tick trigger on a Macro In, or next on a Macro Out, to make it the macro's trigger or next on its title bar.</div>
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/macro/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
