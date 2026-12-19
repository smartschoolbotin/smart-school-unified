// =========================================================================
// 🚀 SMART ATTENDANCE PRO (V131 - Chat History Bug Fixed!)
// Developed by Vrajesh Parmar
// =========================================================================
console.log("SMART ATTENDANCE PRO Injected into:", window.location.hostname);

let isRunning = false;
let stopRequested = false;

// ⚡ Instant Interruptible Sleep (Breaks immediately within 100ms on Stop/Reset)
function sleep(ms) {
  return new Promise((resolve, reject) => {
    if (stopRequested) return reject(new Error("BOT_STOPPED"));
    const start = Date.now();
    const interval = setInterval(() => {
      if (stopRequested) {
        clearInterval(interval);
        reject(new Error("BOT_STOPPED"));
      } else if (Date.now() - start >= ms) {
        clearInterval(interval);
        resolve();
      }
    }, 100);
  });
}

function safeClick(el) {
  if (!el) return false;
  try {
    const target = el.closest('button, [role="button"], [role="menuitem"], label, li, a, .MuiButtonBase-root, div[role="button"]') || el;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    target.dispatchEvent(new MouseEvent('mouseup',   { bubbles: true, cancelable: true, view: window }));
    target.click();
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, buttons: 1 }));
    target.dispatchEvent(new PointerEvent('pointerup',   { bubbles: true, cancelable: true }));
    return true;
  } catch (e) {
    return false;
  }
}

// =========================================================================
// 🧠 BRAIN 1: TOP FRAME (Chat + Control Bar)
// =========================================================================
if (window.self === window.top) {

  const LABELS = {
    HOME_MENU: ["Home Menu", "હોમ મેનુ"],
    STUDENT_ATTENDANCE: ["Take Student Attendance", "વિદ્યાર્થીઓની હાજરી ભરવા માટે", "Student Attendance"],
    RECORD_LINK: ["Record Student Attendance", "વિદ્યાર્થીની હાજરી નોંધો", "Record Attendance"],
    MEAL_ATTENDANCE: ["Students Meal Attendance", "Take Student Meal", "વિદ્યાર્થીઓની ભોજન હાજરી"],
    ALPAHAR: ["Alpahar", "અલ્પાહાર", "નાસ્તો"],
    MDM: ["Mid Day Meal", "મધ્યાહન ભોજન", "MDM"],
    SELECT_RESPONSE: ["Select a response", "પ્રતિસાદ પસંદ કરો", "Select response"],
    CONFIRM_WEBVIEW: ["Submit", "હા, સબમિટ કરો", "Yes, Submit", "સબમિટ કરો", "સબમિટ"],
    WARNING_YES: ["Yes", "હા"],
    TITHI_BHOJAN: ["Tithi Bhojan", "તિથિ", "Tithi"],
    REGULAR_MDM: ["Regular MDM", "નિયમિત", "Regular"],
    CHANGE_CLASS: ["Change Class", "ક્લાસ બદલો"] 
  };

  let syncQueue = [];
  let webAppUrl = "";
  let tithiBhojanDone = false;
  let startTime = null;
  let justSkippedClass = false; 

  const UI_SELECTOR = "button, .MuiButtonBase-root, [role='button'], li, div[class*='button']";
  const OMNI_SELECTOR = "p, span, div, li, button, .MuiButtonBase-root";

  // ---------- UI GENERATION ----------
  function createControlBar() {
    if (document.getElementById("swift-bot-bar")) return;

    const bar = document.createElement("div");
    bar.id = "swift-bot-bar";
    bar.style.cssText = `
      position: fixed; top: 10px; right: 10px; z-index: 999999;
      background: #0f172a; color: #fff; padding: 12px;
      border-radius: 16px; font-family: 'Segoe UI', monospace; font-size: 12px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.6); border: 2px solid #3b82f6;
      display: flex; flex-direction: column; gap: 8px; width: 360px;
    `;

    bar.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #334155; padding-bottom: 6px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span id="swift-bot-dot" style="width:10px; height:10px; border-radius:50%; background:#22c65e; display:inline-block; box-shadow: 0 0 6px #22c65e;"></span>
          <span id="swift-bot-text" style="color: #60a5fa; font-size: 13px; font-weight: bold;">PM SHRI Bot: Ready</span>
        </div>
        <button id="swift-toggle-minimize" style="background: #1e293b; border: 1px solid #475569; color: #94a3b8; border-radius: 6px; width: 24px; height: 24px; cursor: pointer; font-size: 14px;">−</button>
      </div>
      <div id="swift-bot-controls" style="display: flex; flex-direction: column; gap: 6px; margin-top: 6px;">
        <input type="text" id="swift-url-input" placeholder="Paste Web App Link..." style="width: 100%; box-sizing: border-box; padding: 6px 10px; border-radius: 8px; border: 1px solid #475569; background: #1e293b; color: #fff; font-size: 11px; outline: none;" />
        <div style="display: flex; gap: 6px;">
          <button id="swift-start-btn" style="flex: 1; background: #22c65e; color: #000; border: none; padding: 8px; border-radius: 8px; font-weight: bold; cursor: pointer;">▶ Start</button>
          <button id="swift-stop-btn"  style="flex: 1; background: #ef4444; color: #fff; border: none; padding: 8px; border-radius: 8px; font-weight: bold; cursor: pointer;">⏹ Stop</button>
          <button id="swift-reset-btn" style="flex: 1; background: #64748b; color: #fff; border: none; padding: 8px; border-radius: 8px; font-weight: bold; cursor: pointer;">🔄 Reset</button>
        </div>
        <div style="margin-top: 4px;">
          <div style="display: flex; justify-content: space-between; font-size: 10px; color: #94a3b8; font-weight: bold; margin-bottom: 2px;">
            <span>LIVE LOG CONSOLE</span>
            <span id="swift-queue-count" style="color: #f59e0b;">Queue: 0</span>
          </div>
          <div id="swift-log-box" style="height: 160px; overflow-y: auto; background: #020617; border: 1px solid #1e293b; padding: 8px; font-family: monospace; font-size: 11px; border-radius: 8px; color: #38bdf8;">
            <div style="color: #64748b;">[System] V131 Smart Bypass Ready</div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(bar);

    chrome.storage.local.get(["webAppUrl"], (res) => {
      if (res.webAppUrl) {
        document.getElementById("swift-url-input").value = res.webAppUrl;
        webAppUrl = res.webAppUrl;
      }
    });

    document.getElementById("swift-url-input").addEventListener("change", (e) => {
      webAppUrl = e.target.value.trim();
      chrome.storage.local.set({ webAppUrl });
    });

    document.getElementById("swift-start-btn").addEventListener("click", () => {
      if (isRunning) return log("Bot is already running!", "warn");
      webAppUrl = document.getElementById("swift-url-input").value.trim();
      if (!webAppUrl) return log("Paste Web App URL first!", "error");
      chrome.storage.local.set({ webAppUrl });
      stopRequested = false;
      fetchAndStartQueue();
    });

    document.getElementById("swift-stop-btn").addEventListener("click", () => {
      stopRequested = true;
      isRunning = false;
      log("⏹ Stop requested! Halting bot...", "warn");
      updateBotStatus("⏹ Stopped", "#ef4444");
    });

    document.getElementById("swift-reset-btn").addEventListener("click", () => {
      stopRequested = true;
      isRunning = false;
      syncQueue = [];
      justSkippedClass = false;
      tithiBhojanDone = false;
      startTime = null;
      updateQueueCount();
      chrome.storage.local.remove(["webviewTask"]);
      log("🔄 Bot heavily reset. Ready for fresh start.", "warn");
      updateBotStatus("Ready", "#3b82f6");
      setTimeout(() => { stopRequested = false; }, 500); 
    });

    let isMinimized = false;
    document.getElementById("swift-toggle-minimize").addEventListener("click", () => {
      const controls = document.getElementById("swift-bot-controls");
      const btn = document.getElementById("swift-toggle-minimize");
      if (isMinimized) {
        controls.style.display = "flex"; btn.innerText = "−"; isMinimized = false;
      } else {
        controls.style.display = "none"; btn.innerText = "+"; isMinimized = true;
      }
    });
  }

  function log(msg, type = "info") {
    const logBox = document.getElementById("swift-log-box");
    if (!logBox) return;
    const time = new Date().toLocaleTimeString("en-US", { hour12: false });
    let color = "#38bdf8";
    if (type === "success") color = "#4ade80";
    if (type === "warn")    color = "#facc15";
    if (type === "error")   color = "#f87171";
    if (type === "step")    color = "#c084fc";

    const line = document.createElement("div");
    line.style.cssText = `color:${color}; margin-bottom:3px; word-break:break-word; line-height:1.3;`;
    line.innerHTML = `<span style="color:#64748b;">[${time}]</span> ${msg}`;
    logBox.appendChild(line);
    logBox.scrollTop = logBox.scrollHeight;
  }

  function updateBotStatus(msg, color = "#3b82f6") {
    const text = document.getElementById("swift-bot-text");
    const dot  = document.getElementById("swift-bot-dot");
    if (text) text.innerText = msg;
    if (dot) {
      dot.style.background = color;
      dot.style.boxShadow = `0 0 8px ${color}`;
    }
  }

  function updateQueueCount() {
    const el = document.getElementById("swift-queue-count");
    if (el) el.innerText = `Queue: ${syncQueue.length}`;
  }

  function formatTime(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (minutes > 0) return `${minutes} min ${seconds} sec`;
    return `${seconds} sec`;
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.iframeLog?.newValue) {
      log(changes.iframeLog.newValue.msg, changes.iframeLog.newValue.type);
    }
  });

  chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "START_AUTOMATION") {
      webAppUrl = request.webAppUrl; syncQueue = request.queue; updateQueueCount();
      log(`Fetched ${syncQueue.length} class(es) via popup`, "success");
      isRunning = true; stopRequested = false; 
      fetchAndStartQueue(true);
    }
  });

  createControlBar();

  // ---------- DOM HELPERS ----------
  function isMatch(elText, searchStrings) {
    let txt = elText.replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!txt) return false;
    return searchStrings.some(t => {
      let tLow = String(t).replace(/\s+/g, " ").trim().toLowerCase();
      if (txt === tLow) return true;
      if (tLow.length <= 2) return txt === tLow || txt === `[ ${tLow} ]` || txt === `[${tLow}]`;
      if (txt.includes(tLow) && txt.length <= tLow.length + 10) return true;
      return false;
    });
  }

  function getLastElementByText(selector, textArray) {
    const elements = Array.from(document.querySelectorAll(selector));
    const matches = elements.filter(el => {
      if (el.offsetWidth === 0 && el.offsetHeight === 0) return false;
      if (el.textContent.trim().length > 60) return false;
      if (el.closest("#swift-bot-bar")) return false; // Ignore bot UI
      if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || el.classList.contains("MuiButtonBase-root")) {
         if (el.disabled || el.getAttribute("aria-disabled") === "true") return false;
      }
      return isMatch(el.textContent, textArray);
    });
    return matches.length ? matches[matches.length - 1] : null; 
  }

  async function waitForLastElement(selector, textArray, timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (stopRequested) throw new Error("BOT_STOPPED");
      const el = getLastElementByText(selector, textArray);
      if (el) return el;
      await sleep(500);
    }
    return null;
  }

  // 🚀 V131: SMART LEAF NODE SCANNER
  // This completely ignores old chat history from previous classes
  function isCurrentClassAlreadySubmitted() {
    const els = Array.from(document.querySelectorAll("p, span, div, b, strong"));
    
    // Filter down to ONLY the absolute deepest text elements on the screen
    const leafNodes = els.filter(el => {
        if (el.closest("#swift-bot-bar")) return false; // Ignore bot
        if (el.offsetWidth === 0 || el.offsetHeight === 0) return false; // Ignore hidden
        if (el.textContent.trim().length === 0) return false; // Ignore empty
        return el.childElementCount === 0; // MUST have no children (leaf node)
    });
    
    // Grab ONLY the bottom 12 leaf elements (the absolute latest chat message)
    const recentText = leafNodes.slice(-12).map(el => el.textContent.toLowerCase()).join(" ");
    
    // If "already been submitted" is in the NEWEST 12 elements, it's true. 
    // Old chat bubbles higher up the screen are ignored.
    return recentText.includes("already been submitted") || 
           recentText.includes("already done");
  }

  async function clickDropdownOption(targetValue, timeoutMs = 15000) {
    const start = Date.now();
    const val = String(targetValue).trim().toLowerCase();
    const isBalvatika = val === "103" || val === "balvatika" || val === "બાલવાટિકા";

    while (Date.now() - start < timeoutMs) {
      if (stopRequested) throw new Error("BOT_STOPPED");
      const options = Array.from(document.querySelectorAll('button, li, [role="option"], .MuiMenuItem-root, .no-highlights, p'));
      const visibleOptions = options.filter(el => el.offsetWidth > 0 && el.offsetHeight > 0 && !el.closest("#swift-bot-bar"));
      
      for (let i = visibleOptions.length - 1; i >= 0; i--) {
        const opt = visibleOptions[i];
        if (opt.textContent.length > 50) continue;
        const txt = opt.textContent.toLowerCase().replace(/\s+/g, " ").trim();

        if (isBalvatika) {
          if (txt === "balvatika" || txt === "બાલવાટિકા" || txt.includes("balvatika")) {
            safeClick(opt); return true;
          }
        } else {
          if (txt === val || txt === `class ${val}` || txt === `ધોરણ ${val}`) {
              safeClick(opt); return true;
          }
          const tokens = txt.split(/[\s\-\[\]\(\)]+/);
          if (tokens.includes(val)) {
            safeClick(opt); return true;
          }
        }
      }
      await sleep(500);
    }
    return false;
  }

  async function submitChatInput(value) {
    let chatInput = null;
    for(let i=0; i<15; i++) {
        if (stopRequested) throw new Error("BOT_STOPPED");
        chatInput = document.querySelector("textarea#footer, textarea, input[type='text']");
        if(chatInput && !chatInput.disabled && !chatInput.closest("#swift-bot-bar")) break;
        await sleep(600);
    }
    if (!chatInput) return;

    chatInput.focus();
    const setter = Object.getOwnPropertyDescriptor(
      chatInput.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype,
      "value"
    )?.set;

    if (setter) setter.call(chatInput, value);
    else chatInput.value = value;

    chatInput.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(700);

    let sendBtn = null;
    document.querySelectorAll("svg").forEach(s => {
      if (s.innerHTML.includes("M1.1543 2.13904") || s.innerHTML.includes('data-testid="SendIcon"')) {
        sendBtn = s.closest("button") || s;
      }
    });
    if (sendBtn && !sendBtn.disabled) safeClick(sendBtn);
    else chatInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true }));
  }

  // =========================================================================
  // 🔥 ENTRY POINT & NAVIGATION
  // =========================================================================
  async function ensureChatIsOpen() {
    const inChat = !!document.querySelector("#persistentMenu") || !!document.querySelector("#footer");
    if (inChat) return true;

    log("Locating 'SMART Attendance' entry point...", "info");
    let targetEl = null;
    for (let i = 0; i < 15; i++) {
      if (stopRequested) throw new Error("BOT_STOPPED");
      let els = document.querySelectorAll("p, span, div");
      for (let el of els) {
        if (el.closest("#swift-bot-bar")) continue;
        let txt = el.textContent.trim();
        if (txt === "SMART Attendance" || txt === "સ્માર્ટ એટેન્ડન્સ") {
           targetEl = el; 
           break;
        }
      }
      if (targetEl) break;
      await sleep(500);
    }
    
    if (!targetEl) throw new Error("Entry point 'SMART Attendance' not found. Are you on the Home page?");
    
    log("Clicking entry point...", "step");
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(500);
    
    targetEl.click();
    if(targetEl.parentElement) targetEl.parentElement.click();
    let parentBtn = targetEl.closest('div[role="button"], a');
    if (parentBtn) parentBtn.click();
    safeClick(targetEl);
    
    for (let i = 0; i < 20; i++) {
      if (stopRequested) throw new Error("BOT_STOPPED");
      if (document.querySelector("#persistentMenu") || document.querySelector("textarea")) {
        log("✅ Chat opened successfully.", "success");
        await sleep(1500);
        return true;
      }
      await sleep(500);
    }
    throw new Error("Clicked 'SMART Attendance' but chat did not open.");
  }

  async function openHomeMenuSafely() {
    log("Opening Home Menu...", "info");
    
    let menuBtn = null;
    for (let i = 0; i < 20; i++) {
      if (stopRequested) throw new Error("BOT_STOPPED");
      menuBtn = document.querySelector("#persistentMenu");
      if (menuBtn) break;
      await sleep(500);
    }
    if (!menuBtn) throw new Error("Menu icon (#persistentMenu) not found");
    safeClick(menuBtn);
    await sleep(1500);

    let homeBtn = await waitForLastElement(OMNI_SELECTOR, LABELS.HOME_MENU, 8000);
    if (!homeBtn) throw new Error("Home Menu option not found");
    safeClick(homeBtn);
    await sleep(2500);

    let confirmYes = getLastElementByText(UI_SELECTOR, LABELS.WARNING_YES);
    if (confirmYes) {
        log("Confirming menu navigation (Yes)...", "info");
        safeClick(confirmYes);
        await sleep(3000);
    }
  }

  // ---------- QUEUE ORCHESTRATOR ----------
  async function fetchAndStartQueue(fromPopup = false) {
    if (!fromPopup && isRunning) return;
    
    const todayStr = new Date().toLocaleDateString("en-GB");
    log("Connecting to Google Sheet...", "info");
    updateBotStatus("⏳ Fetching...", "#f59e0b");

    try {
      if (!fromPopup) {
        const res = await fetch(`${webAppUrl}?action=getPending&clientDate=${encodeURIComponent(todayStr)}`);
        const data = await res.json();
        if (data.success && data.data?.length > 0) {
          syncQueue = data.data;
        } else {
          log("No pending data", "success");
          updateBotStatus("🎉 All Synced", "#22c65e");
          isRunning = false;
          return;
        }
      }

      updateQueueCount();
      log(`Fetched ${syncQueue.length} class(es)`, "success");
      isRunning = true;
      tithiBhojanDone = false;
      startTime = Date.now();
      justSkippedClass = false;
      
      await runAllPhases();

    } catch (err) {
      if (err.message === "BOT_STOPPED") {
        log("⏹ Bot stopped gracefully.", "warn");
      } else {
        log(`Fetch failed: ${err.message}`, "error");
        updateBotStatus("❌ Fetch Error", "#ef4444");
      }
      isRunning = false;
    }
  }

  async function runAllPhases() {
    try {
      // ---------------------------------------------------------
      // PHASE 1: ALL STUDENT ATTENDANCE
      // ---------------------------------------------------------
      log("========================================", "step");
      log("📌 PHASE 1: ALL STUDENT ATTENDANCE", "step");
      updateBotStatus("Phase 1: Attendance...", "#f59e0b");

      const attendanceItems = syncQueue.filter(i => i.doAttendance !== false);
      for (const item of attendanceItems) {
        if (stopRequested) throw new Error("BOT_STOPPED");
        try {
          log(`→ Attendance: Std ${item.std}-${item.sec}`, "step");
          await ensureChatIsOpen();
          let status = await phaseStudentAttendance(item);
          
          if (status === "ALREADY_DONE") {
            log(`⏭️ Attendance already submitted for ${item.std}-${item.sec}. Moving to next class...`, "warn");
            await fetch(`${webAppUrl}?action=markSynced&row=${item.row}&phase=attendance`);
            await sleep(2000);
            continue; 
          }

          log("⏳ Processing Attendance on server...", "info");
          await sleep(6000); 
          await fetch(`${webAppUrl}?action=markSynced&row=${item.row}&phase=attendance`);
          log(`✅ Attendance done: ${item.std}-${item.sec}`, "success");
        } catch (err) {
          if (err.message === "BOT_STOPPED") throw err;
          log(`❌ Attendance failed ${item.std}-${item.sec}: ${err.message}`, "error");
          await sleep(3000);
        }
      }

      justSkippedClass = false; 

      // ---------------------------------------------------------
      // PHASE 2: ALL ALPAHAR
      // ---------------------------------------------------------
      log("========================================", "step");
      log("📌 PHASE 2: ALL ALPAHAR", "step");
      updateBotStatus("Phase 2: Alpahar...", "#f59e0b");

      const alpaharItems = syncQueue.filter(i => i.alpaharCount !== undefined && i.alpaharCount !== "" && i.doAlpahar !== false);
      for (const item of alpaharItems) {
        if (stopRequested) throw new Error("BOT_STOPPED");
        try {
          log(`→ Alpahar: Std ${item.std}-${item.sec}`, "step");
          await ensureChatIsOpen();
          let status = await phaseMealAttendance(item, "Alpahar", item.alpaharCount);

          if (status === "ALREADY_DONE") {
            log(`⏭️ Alpahar already submitted for ${item.std}-${item.sec}. Moving to next...`, "warn");
            await fetch(`${webAppUrl}?action=markSynced&row=${item.row}&phase=alpahar`);
            await sleep(2000);
            continue;
          }

          await sleep(3000);
          await fetch(`${webAppUrl}?action=markSynced&row=${item.row}&phase=alpahar`);
          log(`✅ Alpahar done: ${item.std}-${item.sec}`, "success");
        } catch (err) {
          if (err.message === "BOT_STOPPED") throw err;
          log(`❌ Alpahar failed ${item.std}-${item.sec}: ${err.message}`, "error");
          await sleep(3000);
        }
      }

      justSkippedClass = false;

      // ---------------------------------------------------------
      // PHASE 3: ALL MDM / BHOJAN
      // ---------------------------------------------------------
      log("========================================", "step");
      log("📌 PHASE 3: ALL MDM / BHOJAN", "step");
      updateBotStatus("Phase 3: MDM...", "#f59e0b");

      const mdmItems = syncQueue.filter(i => i.mdmCount !== undefined && i.mdmCount !== "" && i.doMdm !== false);
      for (const item of mdmItems) {
        if (stopRequested) throw new Error("BOT_STOPPED");
        
        if (tithiBhojanDone) {
          log(`⏭️ Tithi Bhojan already done → skipping remaining MDM`, "warn");
          await fetch(`${webAppUrl}?action=markSynced&row=${item.row}&phase=mdm`);
          continue;
        }

        try {
          log(`→ MDM: Std ${item.std}-${item.sec}`, "step");
          await ensureChatIsOpen();
          const mdmTypeStr = item.mdmType || item["MDM Type"] || "Regular MDM";
          let status = await phaseMealAttendance(item, "MDM", item.mdmCount, mdmTypeStr);

          if (status === "ALREADY_DONE") {
            log(`⏭️ MDM already submitted for ${item.std}-${item.sec}. Moving to next...`, "warn");
            await fetch(`${webAppUrl}?action=markSynced&row=${item.row}&phase=mdm`);
            await sleep(2000);
            continue;
          }

          await sleep(3000);
          await fetch(`${webAppUrl}?action=markSynced&row=${item.row}&phase=mdm`);
          log(`✅ MDM done: ${item.std}-${item.sec}`, "success");
        } catch (err) {
          if (err.message === "BOT_STOPPED") throw err;
          log(`❌ MDM failed ${item.std}-${item.sec}: ${err.message}`, "error");
          await sleep(3000);
        }
      }

      finish();

    } catch (e) {
       if (e.message === "BOT_STOPPED") {
          log("⏹ Automation stopped successfully.", "warn");
       } else {
          log(`CRITICAL ERROR: ${e.message}`, "error");
       }
       isRunning = false;
    }
  }

  function finish() {
    const endTime = Date.now(); 
    let timeTaken = "";
    if (startTime) { 
      timeTaken = formatTime(endTime - startTime); 
      log(`⏱️ Total Time Taken: ${timeTaken}`, "success"); 
    }
    log("🎉 ALL PHASES COMPLETED!", "success");
    updateBotStatus(timeTaken ? `Done in ${timeTaken}` : "All Synced 🎉", "#22c65e");
    isRunning = false;
  }

  // ---------- Phase 1: Student Attendance ----------
  async function phaseStudentAttendance(item) {
    if (!justSkippedClass) {
        await openHomeMenuSafely();

        let actionBtn = await waitForLastElement(UI_SELECTOR, LABELS.STUDENT_ATTENDANCE, 10000);
        if (!actionBtn) throw new Error("Take Student Attendance button not found");
        safeClick(actionBtn);
        await sleep(2500);

        const classBtn = await waitForLastElement(UI_SELECTOR, LABELS.SELECT_RESPONSE, 15000);
        if (!classBtn) throw new Error("Class dropdown not found");
        safeClick(classBtn);
        await sleep(1500);
    } else {
        log("⚡ Fast-forwarding directly to Class Dropdown...", "info");
        const classBtn = await waitForLastElement(UI_SELECTOR, LABELS.SELECT_RESPONSE, 5000);
        if (classBtn) {
            safeClick(classBtn);
            await sleep(1500);
        }
    }

    justSkippedClass = false; 

    if (!(await clickDropdownOption(String(item.std).trim(), 8000))) {
      throw new Error(`Class ${item.std} not found`);
    }
    await sleep(3500);

    let secOk = await clickDropdownOption(String(item.sec).trim(), 5000);
    if (!secOk) {
      const secBtn = await waitForLastElement(UI_SELECTOR, LABELS.SELECT_RESPONSE, 5000);
      if (secBtn) {
        safeClick(secBtn);
        await sleep(1500);
        secOk = await clickDropdownOption(String(item.sec).trim(), 5000);
      }
    }
    if (!secOk) throw new Error(`Section ${item.sec} not found`);

    await sleep(4000);

    // 🚀 V131 SMART CHECK - Only reads the absolute latest message
    if (isCurrentClassAlreadySubmitted()) {
      const changeClassBtn = getLastElementByText(UI_SELECTOR, LABELS.CHANGE_CLASS);
      if (changeClassBtn) {
          log(`⏭️ Attendance already submitted. Clicking 'Change Class'...`, "warn");
          safeClick(changeClassBtn);
          justSkippedClass = true; 
          await sleep(3000);
      } else {
          const homeBtnAfterSubmit = getLastElementByText(UI_SELECTOR, LABELS.HOME_MENU);
          if (homeBtnAfterSubmit) {
              safeClick(homeBtnAfterSubmit);
              await sleep(3000);
          }
      }
      return "ALREADY_DONE"; 
    }

    const linkBtn = await waitForLastElement(OMNI_SELECTOR, LABELS.RECORD_LINK, 15000);
    if (!linkBtn) throw new Error("Record Attendance link not found");
    
    safeClick(linkBtn);
    if(linkBtn.parentElement && linkBtn.parentElement.tagName === 'BUTTON') {
        linkBtn.parentElement.click();
    }

    log("Opening webview...", "info");
    await sleep(6500);

    log("Sending task to iframe...", "info");
    await chrome.storage.local.set({
      webviewTask: { status: "START", uids: item.absentUids || [], time: Date.now() }
    });

    for (let i = 0; i < 70; i++) {
      if (stopRequested) throw new Error("BOT_STOPPED");
      const data = await new Promise(r => chrome.storage.local.get("webviewTask", r));
      if (data.webviewTask?.status === "DONE") {
        log("✅ Student Attendance completed successfully", "success");
        return "SUCCESS";
      }
      if (data.webviewTask?.status === "ERROR") {
        throw new Error("Iframe error: " + data.webviewTask.msg);
      }
      await sleep(1000);
    }
    throw new Error("Webview timed out");
  }

  // ---------- Phase 2 & 3: Meal Attendance ----------
  async function phaseMealAttendance(item, mealName, count, mdmTypeStr = "Regular MDM") {
    if (!justSkippedClass) {
        await openHomeMenuSafely();

        let mealBtn = await waitForLastElement(UI_SELECTOR, LABELS.MEAL_ATTENDANCE, 10000);
        if (!mealBtn) throw new Error("Students Meal Attendance button not found");
        safeClick(mealBtn);
        await sleep(4000);

        const specificBtnText = mealName === "Alpahar" ? LABELS.ALPAHAR : LABELS.MDM;
        const specific = await waitForLastElement(UI_SELECTOR, specificBtnText, 10000);
        if (!specific) throw new Error(`${mealName} button not found`);
        safeClick(specific);
        await sleep(2000);

        const pageTextBeforeMeals = document.body.innerText || "";
        if (pageTextBeforeMeals.includes("You need to complete") || pageTextBeforeMeals.includes("Student Attendance") && pageTextBeforeMeals.includes("before recording")) {
            log(`⚠️ System blocked ${mealName}: Student Attendance not fully registered`, "warn");
            throw new Error(`Cannot do ${mealName} – Student Attendance incomplete on server`);
        }

        log(`Watching for 'Is meal served?' prompt OR Auto-skip...`, "info");
        
        for (let i = 0; i < 20; i++) { 
            if (stopRequested) throw new Error("BOT_STOPPED");

            if (getLastElementByText(UI_SELECTOR, LABELS.SELECT_RESPONSE)) {
                log(`⚡ ${mealName} directly skipped to Class Selection! Proceeding...`, "info");
                break; 
            }

            let servedYes = getLastElementByText(UI_SELECTOR, LABELS.WARNING_YES);
            if (servedYes) {
                log(`✅ Detected '${mealName} served?' prompt. Clicking 'Yes'...`, "step");
                safeClick(servedYes);
                await sleep(3500); 
                break;
            }
            
            await sleep(500);
        }

        if (mealName === "MDM") {
            const typeText = (mdmTypeStr || "").toString().toLowerCase();
            let typeClicked = false;
            for(let i=0; i<8; i++) {
                if (stopRequested) throw new Error("BOT_STOPPED");
                const tithiBtn = getLastElementByText(UI_SELECTOR, LABELS.TITHI_BHOJAN);
                const regularBtn = getLastElementByText(UI_SELECTOR, LABELS.REGULAR_MDM);
                if (tithiBtn || regularBtn) {
                    if (typeText.includes("tithi") && tithiBtn) {
                        safeClick(tithiBtn); log("✅ Selected Tithi Bhojan", "success"); 
                        tithiBhojanDone = true; typeClicked = true;
                    } else if (regularBtn) {
                        safeClick(regularBtn); log("✅ Selected Regular MDM", "success"); 
                        typeClicked = true;
                    }
                    break;
                }
                await sleep(500);
            }
            if(typeClicked) await sleep(3000);
        }

        const classBtn = await waitForLastElement(UI_SELECTOR, LABELS.SELECT_RESPONSE, 15000);
        if (!classBtn) throw new Error("Class dropdown not found");
        safeClick(classBtn);
        await sleep(1500);
    } else {
        log(`⚡ Fast-forwarding ${mealName} directly to Class Dropdown...`, "info");
        const classBtn = await waitForLastElement(UI_SELECTOR, LABELS.SELECT_RESPONSE, 5000);
        if (classBtn) {
            safeClick(classBtn);
            await sleep(1500);
        }
    }

    justSkippedClass = false; 

    if (!(await clickDropdownOption(String(item.std).trim(), 8000))) {
      throw new Error(`Class ${item.std} not found`);
    }
    await sleep(3500);

    let secOk = await clickDropdownOption(String(item.sec).trim(), 5000);
    if (!secOk) {
      const secBtn = await waitForLastElement(UI_SELECTOR, LABELS.SELECT_RESPONSE, 5000);
      if (secBtn) {
        safeClick(secBtn);
        await sleep(1500);
        secOk = await clickDropdownOption(String(item.sec).trim(), 5000);
      }
    }
    if (!secOk) throw new Error(`Section ${item.sec} not found`);

    await sleep(4000);

    // 🚀 V131 SMART CHECK - Only reads the absolute latest message
    if (isCurrentClassAlreadySubmitted()) {
      const changeClassBtn = getLastElementByText(UI_SELECTOR, LABELS.CHANGE_CLASS);
      if (changeClassBtn) {
          log(`⏭️ ${mealName} already submitted. Clicking 'Change Class'...`, "warn");
          safeClick(changeClassBtn);
          justSkippedClass = true; 
          await sleep(3000);
      } else {
          const homeBtnAfterSubmit = getLastElementByText(UI_SELECTOR, LABELS.HOME_MENU);
          if (homeBtnAfterSubmit) {
              safeClick(homeBtnAfterSubmit);
              await sleep(3000);
          }
      }
      return "ALREADY_DONE"; 
    }
    
    await submitChatInput(count || 0);
    log(`Sent ${count} for ${mealName}. Waiting for server confirmation prompt...`, "info");
    
    await sleep(4500); 

    const confirm = await waitForLastElement(OMNI_SELECTOR, LABELS.CONFIRM_WEBVIEW, 12000);
    
    if (confirm) {
      safeClick(confirm);
      log(`✅ Successfully clicked 'Submit' for ${mealName}`, "success");
      await sleep(3500);
      return "SUCCESS";
    } else {
      throw new Error(`Final 'Submit' button not found for ${mealName}`);
    }
  }
}

// =========================================================================
// 🧠 BRAIN 2: IFRAME (Runs inside student.attendance.gujarat.vsk.org)
// =========================================================================
else {

  function iframeLog(msg, type = "info") {
    try {
      chrome.storage.local.set({ iframeLog: { msg, type, time: Date.now() } });
    } catch (e) {}
  }

  chrome.storage.onChanged.addListener(async (changes) => {
    if (changes.webviewTask?.newValue?.status === "START") {
      const task = changes.webviewTask.newValue;
      iframeLog("Iframe brain activated", "step");

      try {
        await executeIframeAutomation(task.uids || []);
      } catch (err) {
        await chrome.storage.local.set({
          webviewTask: { status: "ERROR", msg: err.message, time: Date.now() }
        });
      }
    }
  });

  async function executeIframeAutomation(absentUids) {
    for (let i = 0; i < 30; i++) {
      if (document.querySelector("label.button-absent") ||
          document.querySelector(".table-content-row") ||
          document.querySelector(".table-content-name-id")) {
        break;
      }
      await sleep(700);
    }

    if (absentUids && absentUids.length > 0) {
      iframeLog(`Marking ${absentUids.length} absents...`, "step");

      for (const ref of absentUids) {
        const exactId = String(typeof ref === "object" ? (ref.uid || ref) : ref)
          .replace(/\D/g, "")
          .trim();
        if (!exactId) continue;

        let marked = false;
        iframeLog(`Looking for ${exactId.slice(-6)}...`);

        for (let attempt = 1; attempt <= 12; attempt++) {
          let radio = document.querySelector(`label.button-absent input[name="${exactId}"]`);
          let label = radio ? radio.closest("label") : null;

          if (!label) {
            const idDivs = Array.from(document.querySelectorAll(".table-content-name-id, .student-id, td, div"));
            const targetDiv = idDivs.find(d => d.textContent.replace(/\s+/g, "").includes(exactId));
            if (targetDiv) {
              const row = targetDiv.closest("tr") || targetDiv.closest(".table-content-row");
              if (row) {
                label = row.querySelector("label.button-absent");
                radio = label ? label.querySelector("input[type='radio']") : null;
              }
            }
          }

          if (label && radio) {
            label.scrollIntoView({ behavior: "smooth", block: "center" });
            await sleep(350);

            ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach(type => {
              label.dispatchEvent(new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                view: window
              }));
            });

            radio.checked = true;
            radio.dispatchEvent(new Event("input",  { bubbles: true }));
            radio.dispatchEvent(new Event("change", { bubbles: true }));
            radio.click();

            await sleep(600);

            if (radio.checked || label.classList.contains("active") || label.getAttribute("aria-checked") === "true") {
              const row = radio.closest("tr") || radio.closest(".table-content-row");
              if (row) row.style.backgroundColor = "#fee2e2";
              iframeLog(`✅ Absent: ${exactId.slice(-6)}`, "success");
              marked = true;
              break;
            }
          }
          await sleep(500);
        }

        if (!marked) iframeLog(`❌ Failed: ${exactId.slice(-6)}`, "error");
        await sleep(250);
      }
    } else {
      iframeLog("0 absents → all Present", "success");
    }

    await sleep(1200);

    iframeLog("Looking for main Submit button...", "info");

    let mainSubmit = 
      document.querySelector("button.submit-button") ||
      document.querySelector('button[type="submit"]') ||
      document.querySelector("button.mat-raised-button") ||
      Array.from(document.querySelectorAll("button")).find(b => 
        b.textContent.trim().toLowerCase() === "submit"
      );

    if (!mainSubmit) throw new Error("Main Submit button not found");
    
    mainSubmit.click();
    iframeLog("Main Submit clicked", "success");
    await sleep(1500);

    iframeLog("Looking for confirmation dialog...", "info");

    let confirmed = false;
    for (let i = 0; i < 15; i++) {
      const confirmBtn = Array.from(document.querySelectorAll("button")).find(b => {
        const t = (b.textContent || "").trim().toLowerCase();
        return t === "submit" || 
               t.includes("yes, submit") || 
               t.includes("હા") || 
               t.includes("confirm");
      });

      if (confirmBtn && confirmBtn.offsetParent !== null) {
        chrome.storage.local.set({ webviewTask: { status: "DONE", time: Date.now() } });
        await sleep(100);
        confirmBtn.click();
        iframeLog("✅ Confirmation Submit clicked", "success");
        confirmed = true;
        break;
      }
      await sleep(600);
    }

    if (!confirmed) {
      iframeLog("No confirmation dialog found (maybe already submitted)", "warn");
      chrome.storage.local.set({ webviewTask: { status: "DONE", time: Date.now() } });
    }
  }
}

// =========================================================================
// 🔗 SMART SCHOOL UNIFIED BRIDGE (SSU_SCRAPE + SSU_STATUS_PILL)
// =========================================================================
if (window.self === window.top && typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.action === 'SSU_STATUS_PILL' && window.SSUSelectorEngine?.showStatusPill) {
      window.SSUSelectorEngine.showStatusPill(msg.text || '', msg.tone || 'info');
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.action === 'SSU_SCRAPE') {
      const hasChat = Boolean(document.querySelector('#swift-bot-bar, [class*="chat"], main'));
      if (!hasChat) {
        sendResponse({ ok: false, portalId: 'swiftchat_attendance', error: 'Open SwiftChat Home/Chat first.' });
        return false;
      }
      const statusText = document.getElementById('swift-bot-text')?.innerText || 'SwiftChat Ready';
      const kpis = { status: statusText, attendancePct: 100, updatedAt: new Date().toISOString() };
      chrome.runtime.sendMessage(
        { type: 'SSU_STORE_PORTAL_DATA', portalId: 'swiftchat_attendance', students: [], kpis },
        (res) => sendResponse({ ok: Boolean(res?.ok), portalId: 'swiftchat_attendance', count: 0, mode: 'Attendance KPI', kpis })
      );
      return true;
    }
  });
}