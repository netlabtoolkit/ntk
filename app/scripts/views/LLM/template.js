<div class="widgetAuthoring">
    <div class="headerPorts headerStart"><div class="inlet headerPort" data-field="inStart" alt="trigger" title="trigger: send the prompt when this rises past the threshold">&#9656;</div></div>
    <div class="headerPorts headerDone"><div class="outlet headerPort" data-field="out2" alt="next" title="next: pulses when a reply arrives" rv-class-ctlflash="widget:done">&#9656;</div></div>
    <div class="widgetTop typeAI" rv-class-ctlrunning="widget:calling">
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
        <select class="modeSelect" rv-value="widget:mode">
            <option value="answer">Answer</option>
            <option value="rewrite">Rewrite</option>
            <option value="summarize">Summarize</option>
            <option value="argue">Argue with</option>
        </select>
        <div class="llmPrompt" rv-text="widget:in"></div>
        <div class="sendButton" rv-class-calling="widget:calling"><span rv-hide="widget:calling">send</span><span rv-show="widget:calling">stop</span></div>
        <div class="llmStatus"><span rv-text="widget:status"></span> <span class="llmElapsed" title="Time from send to response" rv-text="widget:elapsed"></span></div>
        <div class="llmPreview" rv-text="widget:preview"></div>
        <div class="llmError" rv-show="widget:statusText" rv-text="widget:statusText"></div>
    </div>

    <div class="widgetRight">
        <div class='outlets'>
            <div class="outlet" rv-each-outlet="widget:bodyOuts" rv-title="outlet.title" rv-data-field="outlet.to">&middot;</div>
        </div>
    </div>

    <div class="widgetBottom">
        <div class="tab"><p>more</p></div>
        <div class="content llmMore">

            <div class="f wide">
                <label class="moreSectionLabel">prompt / text</label>
                <textarea class="promptInput database" data-field="in" rv-value="widget:in" rows="3" placeholder="Type a question or text, or wire something into the 'prompt' inlet."></textarea>
            </div>
            <div class="f wide autoSendRow">
                <label class="checkRow" title="with something wired to trigger, trigger alone sends"><input type="checkbox" rv-checked="widget:autoSend" /> auto-send prompts from the inlet</label>
                <span class="inlineMini" rv-show="widget:autoSend">
                    <label>settle (ms)</label>
                    <input class="moreParam autoSendDelay" type="text" pattern="[0-9]*" rv-value="widget:autoSendDelay">
                </span>
            </div>
            <div class="f wide autoSendRow">
                <span class="inlineMini" title="the trigger port sends when its value rises past this">
                    <label class="llmRowLabel">trigger threshold</label>
                    <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:threshold">
                </span>
            </div>

            <div class="f wide responseRow">
                <span class="inlineMini">
                    <label class="llmRowLabel">length</label>
                    <input class="moreParam lengthInput" type="text" pattern="[0-9]*" rv-value="widget:length">
                </span>
                <label class="checkRow"><input type="checkbox" rv-checked="widget:markdown" /> Markdown</label>
                <span class="inlineMini">
                    <label>Temp&nbsp;<span class="tempVal" rv-text="widget:temperature"></span></label>
                    <input class="tempSlider" type="range" min="0" max="2" step="0.1">
                </span>
            </div>
            <div class="f wide">
                <span class="hint">length: words, or % for rewrite</span>
            </div>

            <div class="f wide moreSectionLabel">model</div>

            <div class="f">
                <label>provider</label>
                <select class="providerSelect" rv-value="widget:provider">
                    <option value="ollama">Ollama (local)</option>
                    <option value="greenpt">GreenPT</option>
                    <option value="anthropic">Anthropic</option>
                </select>
            </div>
            <div class="f">
                <label>model</label>
                <select class="modelSelect"></select>
            </div>
            <div class="f wide">
                <label class="checkRow" title="Ollama only. Thinking models (gemma4, qwen3, deepseek-r1) reason before they answer when this is on - often 10-40 s longer per reply, and rarely better for short answers. Off answers straight away."><input type="checkbox" rv-checked="widget:think" /> think before answering (slower)</label>
            </div>
            <div class="f wide">
                <label class="checkRow" title="Adds the model and how long the reply took after the reply, e.g. '— gemma4:12b, 0.8s'. It's part of the outlet's text, so untick it when another widget compares the reply to a word."><input type="checkbox" rv-checked="widget:tagReply" /> add model and time to the reply</label>
            </div>
            <div class="f wide">
                <label class="checkRow" title="Adds the whole prompt that was sent - the system prompt your settings build, and the user prompt - after the reply, with word counts. For seeing what the model is told; leave it off when the reply goes on to another widget."><input type="checkbox" rv-checked="widget:showPrompt" /> add the full prompt sent to the reply</label>
            </div>
            <div class="f wide">
                <div class="tempNote" rv-show="widget:tempNote" rv-text="widget:tempNote"></div>
            </div>
            <div class="f wide">
                <div class="llmKey">
                    <span rv-text="widget:keyText"></span>
                    <button class="setupKey" type="button">set up key</button>
                </div>
            </div>

            <hr>

            <div class="f wide moreDisclosureToggle" data-field="personalityOpen" rv-class-open="widget:personalityOpen">
                <span class="disclosureArrow">▸</span> personality <span class="disclosureHint">(traits, purpose, audience)</span>
            </div>

            <div class="personalityDetails" rv-show="widget:personalityOpen">
                <div class="f wide personalityButtons">
                    <label>personality</label>
                    <button class="randomPersonality" type="button">random</button>
                    <button class="resetPersonality" type="button">reset</button>
                </div>

                <div class="traitRow">
                    <select class="traitCategory" data-slot="1" title="category"></select>
                    <select class="traitSelect" data-slot="1"></select>
                    <input class="traitCustom" data-slot="1" type="text" placeholder="your own" rv-value="widget:trait1Custom">
                </div>
                <div class="traitRow">
                    <select class="traitCategory" data-slot="2" title="category"></select>
                    <select class="traitSelect" data-slot="2"></select>
                    <input class="traitCustom" data-slot="2" type="text" placeholder="your own" rv-value="widget:trait2Custom">
                </div>
                <div class="traitRow">
                    <select class="traitCategory" data-slot="3" title="category"></select>
                    <select class="traitSelect" data-slot="3"></select>
                    <input class="traitCustom" data-slot="3" type="text" placeholder="your own" rv-value="widget:trait3Custom">
                </div>
                <div class="traitRow">
                    <select class="traitCategory" data-slot="4" title="category"></select>
                    <select class="traitSelect" data-slot="4"></select>
                    <input class="traitCustom" data-slot="4" type="text" placeholder="your own" rv-value="widget:trait4Custom">
                </div>

                <div class="f">
                    <label>purpose</label>
                    <div class="choiceRow">
                        <select class="choiceSelect formatSelect" data-field="format"></select>
                        <input class="formatCustom" type="text" placeholder="your own" rv-value="widget:formatCustom">
                    </div>
                </div>
                <div class="f">
                    <label>audience</label>
                    <div class="choiceRow">
                        <select class="choiceSelect audienceSelect" data-field="audience"></select>
                        <input class="audienceCustom" type="text" placeholder="your own" rv-value="widget:audienceCustom">
                    </div>
                </div>
            </div>

            <hr>

            <div class="f wide moreDisclosureToggle" data-field="documentOpen" rv-class-open="widget:documentOpen">
                <span class="disclosureArrow">▸</span> document attachment <span class="disclosureHint">(a file or typed text, voice/personality, grounded)</span>
            </div>

            <div class="documentDetails" rv-show="widget:documentOpen">
                <div class="f wide documentMore">
                    <div class="documentHeaderRow">
                        <label>attached document</label>
                        <span class="documentNameInline" rv-show="widget:documentName">
                            <span rv-text="widget:documentName"></span>
                            <span rv-show="widget:documentWordCount" class="documentWordCount">(<span rv-text="widget:documentWordCount"></span> words<span rv-show="widget:documentTruncated">, truncated</span>)</span>
                        </span>
                        <span class="documentNameInline" rv-hide="widget:documentName">none</span>
                    </div>
                    <div class="documentSourceRow">
                        <label>source</label>
                        <select class="documentSource" rv-value="widget:documentSource">
                            <option value="file">file</option>
                            <option value="typed">typed text</option>
                        </select>
                    </div>
                    <textarea class="database documentTypedInput" data-field="documentTyped" rv-value="widget:documentTyped" rv-show="widget:documentIsTyped" rows="5" placeholder="Type or paste the document here"></textarea>
                    <div class="documentStatus" rv-hide="widget:documentIsTyped">
                        <button class="removeDocument" rv-show="widget:documentName" type="button">remove</button>
                        <button class="showDocumentInFolder" rv-show="widget:documentName" type="button">Show in Finder</button>
                        <button class="attachDocument" rv-hide="widget:documentName" type="button">📎 browse</button>
                    </div>
                    <div class="documentError" rv-show="widget:documentError" rv-text="widget:documentError"></div>
                </div>
                <div class="f wide">
                    <label class="checkRow"><input type="checkbox" rv-checked="widget:documentMatchStyle" /> match its voice &amp; personality</label>
                </div>
                <div class="f wide">
                    <label class="checkRow"><input type="checkbox" rv-checked="widget:documentGrounded" /> answer only from it (grounded)</label>
                </div>
            </div>

            <hr>

            <div class="f wide moreDisclosureToggle" data-field="advancedOpen" rv-class-open="widget:advancedOpen">
                <span class="disclosureArrow">▸</span> advanced <span class="disclosureHint">(tokens, base URL, raw prompt)</span>
            </div>

            <div class="advancedDetails" rv-show="widget:advancedOpen">
                <div class="f">
                    <label>max tokens</label>
                    <input class="moreParam" type="text" pattern="[0-9]*" rv-value="widget:maxTokens">
                </div>
                <div class="f">
                    <label>base URL</label>
                    <input type="text" rv-value="widget:baseURL" placeholder="provider default">
                </div>

                <div class="f wide">
                    <label>extra instructions</label>
                    <textarea class="database" data-field="systemAppend" rv-value="widget:systemAppend" rows="2"></textarea>
                </div>
                <div class="f wide">
                    <label>system prompt (assembled)</label>
                    <div class="assembledSystem" rv-text="widget:assembledSystem"></div>
                </div>
            </div>

            <hr>
            <a class="widgetHelpLink wide" href="https://www.netlabtoolkit.org/documentation/widgets/llm/" target="_blank">Widget help</a>
        </div>
    </div>
</div>
