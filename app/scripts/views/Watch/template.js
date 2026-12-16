<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="inTrigger" alt="trigger" title="trigger: adds an entry for the current value when this rises past 512, even if the value hasn't changed - wire Decide's next here to see every decision">&#9656;</div></div>
    <div class="widgetTop typeUI">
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
        <div class="watchLog" rv-hide="widget:graph" title="The values arriving, newest at the top. Text is in quotes, numbers aren't."></div>
        <canvas class="watchGraph" rv-show="widget:graph" width="180" height="176" title="The numbers arriving over the last few seconds, newest at the right. Text isn't drawn."></canvas>
        <div class="watchFoot">
            <span class="watchCount" rv-text="widget:count" title="How many values have arrived since the last clear"></span>
            <button type="button" class="watchPause" rv-class-on="widget:paused" title="Freeze the list to read it - values still pass through and are counted"><span rv-hide="widget:paused">pause</span><span rv-show="widget:paused">resume</span></button>
            <button type="button" class="watchClear" title="Empty the list">clear</button>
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
            <input type="checkbox" rv-checked="widget:quoteText" title="Show text in quotes, so text that looks like a number (&quot;23&quot;) stands out from a real number (23)"> text in quotes<br>
            <input type="checkbox" rv-checked="widget:showTime" title="Show how many milliseconds passed since the value before"> time between values<br>
            <input type="checkbox" rv-checked="widget:graph" title="Draw the numbers arriving as a graph instead of listing them"> show as graph<br>
            <label class="watchSecondsLabel" title="How many seconds the graph shows, from the left edge to now">graph secs</label> <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:graphSeconds" title="How many seconds the graph shows, from the left edge to now">
            <hr>
            <a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/watch/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
