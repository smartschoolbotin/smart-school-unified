/**
 * =====================================================================
 * SMART SCHOOL UNIFIED - MASTER APPS SCRIPT LIBRARY (Do NOT Share)
 * Combines:
 *  - GSSP Enterprise 44-Col Class-Wise Smart Diff Engine + UDISE+ PEN & APAAR (46 Cols)
 *  - License-Locked Web App (Cloudflare Worker or Apps Script License API)
 *  - Pending Bot Queue (get_pending / mark_synced / mark_error)
 *  - Fast-Track Editor, Data Health Audit, & Gujarati WhatsApp/SMS CRM Backend
 * =====================================================================
 */

const DEFAULT_LICENSE_API = ""; // Set your Cloudflare Worker or Master License URL here
const DEFAULT_REMOTE_UI_URL = "https://raw.githubusercontent.com/smartschoolbotin/smart-school-unified/main/google_library/PortalUI.html"; // GitHub CDN URL for PortalUI.html (Zero-Touch UI Updates)

const FULL_HEADERS = [
  "SR NO", "STUDENT NAME", "SSA NO", "CLASS", "ENTRY DONE", "AADHAR NO", "AADHAR STATUS",
  "RATION NO", "NPCI STATUS", "PFMS STATUS", "PFMS REASON", "PFMS DATE", "ACC STATUS",
  "ERROR MSG", "ENTRY DATE", "CATEGORY", "CASTE", "BANK ACC", "BANK NAME", "IFSC",
  "BRANCH", "HABITATION", "DOB", "GENDER", "INCOME", "OCCUPATION", "LAST SYNC",
  "SYNC FLAG", "NEW INCOME", "NEW HOSTEL TYPE", "NEW MOBILE", "NEW EMAIL",
  "WORKING DAYS", "PRESENT DAYS", "ATTENDANCE PERC", "PREV PERC", "NEW AADHAAR NO",
  "NEW AADHAAR NAME", "NEW RATION MEMBER NO", "NEW IFSC CODE", "NEW BANK ACC",
  "NEW BANK NAME", "NEW BRANCH NAME", "NEW HOLDER NAME",
  "PEN (UDISE+)", "APAAR STATUS", "STUDENT NAME (GU)"
];

function verifyLicense(key, customApiUrl) {
  var api = customApiUrl || PropertiesService.getDocumentProperties().getProperty('SSU_LICENSE_API') || DEFAULT_LICENSE_API;
  if (!api) {
    return {
      valid: true,
      planTier: "supreme3",
      allowedPortals: ["udise", "ss_gujarat", "digital_gujarat"],
      msg: "Local / Free Mode"
    };
  }
  if (!key) return { valid: false, msg: "License key is missing!" };
  try {
    var sep = api.indexOf("?") > -1 ? "&" : "?";
    var res = UrlFetchApp.fetch(api + sep + "action=verify&key=" + encodeURIComponent(key));
    return JSON.parse(res.getContentText());
  } catch (e) {
    return { valid: false, msg: "Unable to connect to License Server." };
  }
}

function buildMenu() {
  SpreadsheetApp.getUi()
    .createMenu('🎓 Smart School Unified')
    .addItem('🚀 Open Unified Command Center', 'openPortalDialog')
    .addItem('🔑 Initialize Master Tabs', 'initLibraryTabs')
    .addItem('📅 Archive & Start New Academic Year', 'openPortalDialog')
    .addToUi();
}

function getArchiveHistory() {
  var raw = PropertiesService.getDocumentProperties().getProperty('SSU_ARCHIVE_HISTORY');
  if (!raw) return [];
  try { return JSON.parse(raw); } catch (e) { return []; }
}

/**
 * Academic Year Rollover & Archive Engine
 * 1. Saves a full backup copy of the current year's Google Sheet into Drive (`SmartSchool_Archives`).
 * 2. Promotes students to the next class (Balvatika -> 1, 1 -> 2 ... 11 -> 12) in a fresh clean sheet.
 * 3. Clears old SYNC FLAG & PFMS status so the new year stays lightning-fast.
 */
function rolloverAcademicYear(newYear) {
  var lock = LockService.getDocumentLock();
  try { lock.waitLock(15000); } catch (e) { return { success: false, msg: 'Server busy.' }; }

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var cfg = getSchoolConfig();
    var oldYear = cfg.academicYear || 'PREVIOUS';
    var nextYear = String(newYear || '').trim() || 'NEXT_YEAR';

    // 1. Archive current spreadsheet into School's Google Drive
    var root = DriveApp.getRootFolder();
    var archIter = root.getFoldersByName('SmartSchool_Archives');
    var archFolder = archIter.hasNext() ? archIter.next() : root.createFolder('SmartSchool_Archives');

    var copyName = ss.getName() + ' [ARCHIVE ' + oldYear + ']';
    var copyFile = DriveApp.getFileById(ss.getId()).makeCopy(copyName, archFolder);
    var archiveUrl = copyFile.getUrl();

    var history = getArchiveHistory();
    history.unshift({ year: oldYear, url: archiveUrl, archivedAt: new Date().toISOString() });
    PropertiesService.getDocumentProperties().setProperty('SSU_ARCHIVE_HISTORY', JSON.stringify(history.slice(0, 15)));

    // 2. Collect active students and promote class + reset yearly sync flags
    var currentStudents = JSON.parse(getLiveDashboardData()).list || [];
    var promoted = [];
    currentStudents.forEach(function (s) {
      var flag = String(s.syncFlag || '').toUpperCase();
      if (flag.indexOf('LC') > -1 || flag.indexOf('LEFT') > -1) return;
      var cls = String(s.std || '').trim();
      var nextCls = cls;
      if (cls.toLowerCase().indexOf('bal') > -1 || cls.toLowerCase() === 'bv') nextCls = '1';
      else {
        var num = parseInt(cls.replace(/\D/g, ''), 10);
        if (!isNaN(num)) {
          if (num >= 12) return; // Passed out Class 12
          nextCls = String(num + 1);
        }
      }
      promoted.push({
        srNo: '',
        name: s.name,
        ssaCode: s.ssa,
        pen: s.pen,
        apaarStatus: s.apaarStatus,
        stdClass: nextCls,
        aadharNo: s.newAadharNo || s.aadharNo,
        aadharStatus: s.aadharStatus,
        ration: s.newRation || s.ration,
        npci: s.npci,
        bankAcc: s.newBankAcc || s.bankAcc,
        bankName: s.newBankName || s.bankName,
        bankIfsc: s.newIfsc || s.ifsc,
        bankBranch: s.newBranchName || s.branch,
        dob: s.dob,
        gender: s.gender,
        category: s.category,
        caste: s.caste
      });
    });

    // 3. Clear old Class sheets & insert promoted students cleanly
    var sheets = ss.getSheets();
    sheets.forEach(function (sh) {
      var n = sh.getName();
      if ((n.indexOf('Class') > -1 || n === 'Portal_Data') && ss.getSheets().length > 1) {
        ss.deleteSheet(sh);
      }
    });
    initTabs();
    if (promoted.length > 0) upsertStudentsByClass(promoted, 'rollover');
    saveSchoolConfig({ academicYear: nextYear });

    return {
      success: true,
      archiveUrl: archiveUrl,
      promotedCount: promoted.length,
      msg: 'Archived ' + oldYear + ' & promoted ' + promoted.length + ' students to ' + nextYear + '!'
    };
  } catch (err) {
    return { success: false, msg: err.message };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

function initTabs() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Portal_Data");
  if (!sheet) {
    sheet = ss.insertSheet("Portal_Data");
    sheet.getRange(1, 1, 1, FULL_HEADERS.length).setValues([FULL_HEADERS])
      .setFontWeight("bold").setBackground("#38bdf8").setFontColor("black");
    sheet.setFrozenRows(1);
  }
  syncPortalDropdowns(getDefaultPortalDropdowns(), "all");
  return sheet;
}

function openPortalDialog() {
  var html = HtmlService.createHtmlOutputFromFile('PortalUI')
    .setWidth(1200)
    .setHeight(760)
    .setTitle('Smart School Unified Command Center');
  SpreadsheetApp.getUi().showModalDialog(html, 'Smart School Unified Command Center');
}

function getSchoolConfig() {
  var props = PropertiesService.getDocumentProperties();
  var raw = props.getProperty('SSU_SCHOOL_CONFIG');
  if (raw) {
    try { return JSON.parse(raw); } catch (e) {}
  }
  return {
    schoolName: SpreadsheetApp.getActiveSpreadsheet().getName(),
    udiseCode: "",
    village: "",
    taluka: "",
    district: "",
    payCenter: "",
    crc: "",
    academicYear: "2026-27"
  };
}

function saveSchoolConfig(cfg) {
  var current = getSchoolConfig();
  var next = Object.assign({}, current, cfg || {});
  PropertiesService.getDocumentProperties().setProperty('SSU_SCHOOL_CONFIG', JSON.stringify(next));
  return { success: true, config: next };
}

/**
 * Universal Dispatcher for 10,000+ Schools (Zero-Touch Wrapper)
 * Allows PortalUI / Remote UI to call any new Library function via `callLib(fnName, args)`
 * without ever modifying SchoolWrapper.gs on school sheets.
 */
function dispatch(fnName, args) {
  var allowed = {
    getSchoolConfig: getSchoolConfig,
    saveSchoolConfig: saveSchoolConfig,
    verifyRolePin: verifyRolePin,
    getLiveDashboardData: getLiveDashboardData,
    updateSingleStudentData: updateSingleStudentData,
    upsertStudentsByClass: upsertStudentsByClass,
    initTabs: initTabs,
    rolloverAcademicYear: rolloverAcademicYear,
    getArchiveHistory: getArchiveHistory,
    autoFillGujaratiNames: autoFillGujaratiNames,
    createCustomPatrakSheet: createCustomPatrakSheet,
    saveNipunLog: saveNipunLog,
    getNipunReport: getNipunReport,
    publishYearlyResults: publishYearlyResults,
    verifyStudentLogin: verifyStudentLogin,
    saveActivityAheval: saveActivityAheval,
    getActivityAhevals: getActivityAhevals,
    saveTeachersMaster: saveTeachersMaster,
    getTeachersMaster: getTeachersMaster,
    syncPortalDropdowns: syncPortalDropdowns,
    getPortalDropdowns: getPortalDropdowns,
    markStudentsSynced: markStudentsSynced,
    bulkUpdateStudents: bulkUpdateStudents,
    saveGsspExtras: saveGsspExtras,
    getGsspExtras: getGsspExtras
  };
  var fn = allowed[String(fnName || "").trim()];
  if (typeof fn !== "function") {
    throw new Error("Unknown or blocked library function: " + fnName);
  }
  return fn.apply(null, Array.isArray(args) ? args : []);
}

function verifyRolePin(role, grade, enteredPin) {
  var props = PropertiesService.getDocumentProperties();
  var customPrincipalPin = props.getProperty('SSU_PRINCIPAL_PIN') || "9999";
  if (role === "Principal") {
    return { valid: enteredPin === customPrincipalPin };
  }
  if (role === "Teacher") {
    var gradeNum = String(grade || "").replace(/[^0-9]/g, '');
    if (String(grade || "").toLowerCase().indexOf('balvatika') > -1 && enteredPin === "0000") {
      return { valid: true };
    }
    if (gradeNum !== "") {
      var expectedPin = (gradeNum + gradeNum + gradeNum + gradeNum).substring(0, 4);
      if (enteredPin === expectedPin) return { valid: true };
    }
    if (enteredPin === "1234") return { valid: true };
  }
  return { valid: false };
}

function handleGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : null;
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  try {
    if (action === "get_portal_dropdowns") {
      return ContentService.createTextOutput(getPortalDropdowns())
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === "get_pending" || action === "mark_synced" || action === "mark_error" || action === "get_students") {
      var check = verifyLicense(e.parameter.key);
      if (!check.valid) {
        return ContentService.createTextOutput(JSON.stringify({ success: false, msg: "License Expired: " + check.msg }))
          .setMimeType(ContentService.MimeType.JSON);
      }

      if (action === "get_students") {
        return ContentService.createTextOutput(getLiveDashboardData())
          .setMimeType(ContentService.MimeType.JSON);
      }

      if (action === "get_pending") {
        var pendingStudents = [];
        var sheets = ss.getSheets();
        for (var i = 0; i < sheets.length; i++) {
          var name = sheets[i].getName();
          if (name.indexOf("Class") > -1 || name === "Portal_Data") {
            var data = sheets[i].getDataRange().getValues();
            if (data.length <= 1) continue;
            var headers = data[0].map(function (h) { return String(h).toUpperCase().trim(); });
            var syncIdx = headers.indexOf("SYNC FLAG");
            if (syncIdx === -1) continue;
            var getIdx = function (kws) {
              for (var k = 0; k < kws.length; k++) {
                var ix = headers.indexOf(kws[k]);
                if (ix !== -1) return ix;
              }
              return -1;
            };
            var uidIdx = getIdx(["NEW AADHAAR NO"]);
            var uidNameIdx = getIdx(["NEW AADHAAR NAME"]);
            var ratIdx = getIdx(["NEW RATION MEMBER NO"]);
            var incIdx = getIdx(["NEW INCOME"]);
            var mobIdx = getIdx(["NEW MOBILE"]);
            var emailIdx = getIdx(["NEW EMAIL"]);
            var wdIdx = getIdx(["WORKING DAYS"]);
            var pdIdx = getIdx(["PRESENT DAYS"]);
            var percIdx = getIdx(["PREV PERC"]);
            var ifscIdx = getIdx(["NEW IFSC CODE"]);
            var bAccIdx = getIdx(["NEW BANK ACC"]);
            var penIdx = getIdx(["PEN (UDISE+)"]);
            for (var r = 1; r < data.length; r++) {
              if (data[r][syncIdx] === "PENDING_FOR_PORTAL") {
                pendingStudents.push({
                  ssa: String(data[r][2]).replace(/\D/g, ''),
                  pen: penIdx !== -1 ? String(data[r][penIdx]).replace(/\D/g, '') : "",
                  std: data[r][3],
                  income: incIdx !== -1 ? data[r][incIdx] : "",
                  mobile: mobIdx !== -1 ? data[r][mobIdx] : "",
                  email: emailIdx !== -1 ? data[r][emailIdx] : "",
                  workDays: wdIdx !== -1 ? data[r][wdIdx] : "",
                  presDays: pdIdx !== -1 ? data[r][pdIdx] : "",
                  prevPerc: percIdx !== -1 ? data[r][percIdx] : "",
                  aadharNo: uidIdx !== -1 ? data[r][uidIdx] : "",
                  aadharName: uidNameIdx !== -1 ? data[r][uidNameIdx] : "",
                  ration: ratIdx !== -1 ? data[r][ratIdx] : "",
                  ifsc: ifscIdx !== -1 ? data[r][ifscIdx] : "",
                  bankAcc: bAccIdx !== -1 ? data[r][bAccIdx] : ""
                });
              }
            }
          }
        }
        return ContentService.createTextOutput(JSON.stringify({ success: true, count: pendingStudents.length, data: pendingStudents }))
          .setMimeType(ContentService.MimeType.JSON);
      }

      if (action === "mark_synced" || action === "mark_error") {
        var targetSsa = String(e.parameter.ssa || "").replace(/\D/g, '');
        var flagValue = action === "mark_synced" ? "SYNCED" : (e.parameter.msg || "ERROR");
        var allSheets = ss.getSheets();
        for (var s = 0; s < allSheets.length; s++) {
          var sName = allSheets[s].getName();
          if (sName.indexOf("Class") > -1 || sName === "Portal_Data") {
            var sData = allSheets[s].getDataRange().getValues();
            if (sData.length <= 1) continue;
            var sSyncIdx = sData[0].map(function (h) { return String(h).toUpperCase().trim(); }).indexOf("SYNC FLAG");
            if (sSyncIdx === -1) continue;
            for (var row = 1; row < sData.length; row++) {
              if (String(sData[row][2]).replace(/\D/g, '') === targetSsa) {
                allSheets[s].getRange(row + 1, sSyncIdx + 1).setValue(flagValue);
                return ContentService.createTextOutput(JSON.stringify({ success: true }))
                  .setMimeType(ContentService.MimeType.JSON);
              }
            }
          }
        }
        return ContentService.createTextOutput(JSON.stringify({ success: false, msg: "Not found" }))
          .setMimeType(ContentService.MimeType.JSON);
      }
    }
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  // --- SERVE SECURE LICENSE-LOCKED HTML DASHBOARD ---
  var props = PropertiesService.getDocumentProperties();
  var storedKey = props.getProperty('SSU_LICENSE_KEY') || props.getProperty('GSSP_LICENSE_KEY');
  var apiConfigured = props.getProperty('SSU_LICENSE_API') || DEFAULT_LICENSE_API;

  if (apiConfigured && !storedKey) {
    return HtmlService.createHtmlOutput(
      "<div style='font-family:sans-serif;text-align:center;padding:50px;background:#0b1120;color:white;height:100vh;'>" +
      "<h1 style='color:#fbbf24;'>⚠️ System Not Activated</h1>" +
      "<p>Please enter your License Key in the Chrome Extension and click <b>'Sync to Google Sheet'</b> once to activate your Command Center.</p></div>"
    );
  }

  var dashCheck = verifyLicense(storedKey);
  if (!dashCheck.valid) {
    return HtmlService.createHtmlOutput(
      "<div style='font-family:sans-serif;text-align:center;padding:50px;background:#0b1120;color:white;height:100vh;'>" +
      "<h1 style='color:#f43f5e;'>❌ Access Denied</h1><p style='color:#94a3b8;'>" + dashCheck.msg + "</p></div>"
    );
  }

  // 🚀 ZERO-TOUCH REMOTE UI LOADER (Cloudflare Worker / GitHub CDN with Bundled Fallback)
  var remoteUiUrl = props.getProperty('SSU_REMOTE_UI_URL') || DEFAULT_REMOTE_UI_URL;
  if (remoteUiUrl) {
    try {
      var cacheBust = remoteUiUrl + (remoteUiUrl.indexOf('?') > -1 ? '&' : '?') + 't=' + Date.now();
      var uiResp = UrlFetchApp.fetch(cacheBust, { muteHttpExceptions: true, followRedirects: true });
      if (uiResp.getResponseCode() === 200) {
        var remoteHtml = uiResp.getContentText();
        if (remoteHtml && remoteHtml.indexOf('</html>') !== -1) {
          return HtmlService.createHtmlOutput(remoteHtml)
            .setTitle('Smart School Unified Command Center')
            .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
            .addMetaTag('viewport', 'width=device-width, initial-scale=1');
        }
      }
    } catch (uiErr) {}
  }

  return HtmlService.createHtmlOutputFromFile('PortalUI')
    .setTitle('Smart School Unified Command Center')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function handlePost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var check = verifyLicense(payload.key);
    if (!check.valid) {
      return ContentService.createTextOutput(JSON.stringify({ success: false, msg: "License Expired: " + check.msg }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (payload.key) {
      PropertiesService.getDocumentProperties().setProperty('SSU_LICENSE_KEY', payload.key);
    }

    if (payload.action === "sync_students" || payload.action === "sync_unified_students") {
      var result = upsertStudentsByClass(payload.data || [], payload.className || "");
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (payload.action === "sync_portal_dropdowns") {
      var ddRes = JSON.parse(syncPortalDropdowns(payload.data || {}, payload.portalId || "all"));
      return ContentService.createTextOutput(JSON.stringify(ddRes))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (payload.action === "sync_teachers_master") {
      var tRes = JSON.parse(saveTeachersMaster(payload.data || []));
      return ContentService.createTextOutput(JSON.stringify(tRes))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ success: false, msg: "Unknown action" }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, msg: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function normalizeClassSheetName_(clsRaw, fallback) {
  var c = String(clsRaw || "").trim();
  if (!c) return fallback || "Portal_Data";
  var low = c.toLowerCase().replace(/^(std|class|grade)\s*[-.:]?\s*/i, "").trim();
  if (/^(bv|bal|balvatika|pp1|pp2|pp3|ukg|lkg|kg|kg2|pre)/i.test(low)) return "Class Balvatika";
  var roman = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10", xi: "11", xii: "12" };
  if (roman[low]) return "Class " + roman[low];
  var num = low.match(/^\d{1,2}$/);
  if (num) return "Class " + num[0];
  return c.indexOf("Class ") === 0 ? c : ("Class " + c);
}

function mergePortalSyncFlag_(oldFlag, addTags, removeTags, timestamp) {
  var base = String(oldFlag || "");
  var tags = {};
  var m = base.match(/\[[A-Z0-9_]+\]/g) || [];
  for (var i = 0; i < m.length; i++) tags[m[i]] = true;
  (removeTags || []).forEach(function (t) { delete tags[t]; });
  (addTags || []).forEach(function (t) { tags[t] = true; });
  var tagStr = Object.keys(tags).join(" ");
  return "SYNCED_" + timestamp + (tagStr ? " " + tagStr : "");
}

function upsertStudentsByClass(students, payloadClassName) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var classGroups = {};
  var srcPortal = String(payloadClassName || "").toLowerCase().trim();
  if (!srcPortal && students && students.length > 0 && students[0].sourcePortal) {
    srcPortal = String(students[0].sourcePortal || "").toLowerCase().trim();
  }
  var isFullRosterSync = (srcPortal === "ss_gujarat" || srcPortal === "udise") && students.length >= 15;
  var portalTag = srcPortal === "ss_gujarat" ? "[SSA]" : (srcPortal === "udise" ? "[UDISE]" : (srcPortal === "digital_gujarat" ? "[GSSP]" : ""));
  var clearTags = srcPortal === "ss_gujarat" ? ["[NO_SSA]", "[LEFT_SCHOOL]"] : (srcPortal === "udise" ? ["[NO_UDISE]", "[LEFT_SCHOOL]"] : []);
  var seenSsa = {};
  var seenPen = {};
  var seenNames = {};
  var normNameGlobal = function (n) { return String(n || "").toLowerCase().replace(/[^a-z0-9]/g, ""); };

  students.forEach(function (s) {
    var cs = String(s.ssa || s.ssaCode || "").replace(/\D/g, '');
    var cp = String(s.pen || "").replace(/\D/g, '');
    var cn = normNameGlobal(s.name);
    if (cs.length > 5) seenSsa[cs] = true;
    if (cp.length > 5) seenPen[cp] = true;
    if (cn.length > 3) seenNames[cn] = true;
    var cName = normalizeClassSheetName_(s.stdClass || s.std || "", payloadClassName);
    if (!classGroups[cName]) classGroups[cName] = [];
    classGroups[cName].push(s);
  });

  var totalUpdated = 0;
  var totalInserted = 0;
  var timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd-MM-yyyy HH:mm:ss");
  var keys = Object.keys(classGroups);

  for (var k = 0; k < keys.length; k++) {
    var className = keys[k];
    var classStudents = classGroups[className];
    var targetSheet = ss.getSheetByName(className);

    if (!targetSheet) {
      targetSheet = ss.insertSheet(className);
      targetSheet.getRange(1, 1, 1, FULL_HEADERS.length).setValues([FULL_HEADERS])
        .setFontWeight("bold").setBackground("#38bdf8").setFontColor("black");
      targetSheet.setFrozenRows(1);
    }

    var existingData = targetSheet.getDataRange().getValues();
    if (existingData[0].length < FULL_HEADERS.length) {
      for (var r = 0; r < existingData.length; r++) {
        while (existingData[r].length < FULL_HEADERS.length) existingData[r].push("");
      }
      existingData[0] = FULL_HEADERS;
    }

    var uidMap = {};
    var penMap = {};
    var nameMap = {};
    var normName = function (n) { return String(n || "").toLowerCase().replace(/[^a-z0-9]/g, ""); };
    if (existingData.length > 1) {
      for (var i = 1; i < existingData.length; i++) {
        var ssa = String(existingData[i][2] || "").replace(/\D/g, '');
        var pen = String(existingData[i][44] || "").replace(/\D/g, '');
        var nm = normName(existingData[i][1]);
        if (ssa.length > 5) uidMap[ssa] = i;
        if (pen.length > 5) penMap[pen] = i;
        if (nm.length > 3 && !nameMap.hasOwnProperty(nm)) nameMap[nm] = i;
      }
    }

    var newRowsToAppend = [];

    classStudents.forEach(function (s) {
      var cleanSsa = String(s.ssa || s.ssaCode || "").replace(/\D/g, '');
      var cleanPen = String(s.pen || "").replace(/\D/g, '');
      var cleanNm = normName(s.name);
      if (cleanSsa.length < 6 && cleanPen.length < 6 && !s.name) return;

      var newRow = [
        s.srNo || "", s.name || "", cleanSsa ? "'" + cleanSsa : "", s.stdClass || s.std || "",
        s.entryDone || s.entryStatus || "", s.aadharNo || "", s.aadharStatus || "", s.ration || "",
        s.npci || "", s.pfmsStatus || "", s.pfmsReason || "", s.pfmsDate || "", s.accStatus || "",
        s.errorMsg || "", s.entryDate || "", s.category || "", s.caste || "",
        s.bankAcc ? "'" + String(s.bankAcc).replace(/^'/, '') : "", s.bankName || "", s.bankIfsc || "",
        s.bankBranch || "", s.habitation || "", s.dob || "", s.gender || "", s.income || "",
        s.occupation || "", mergePortalSyncFlag_("", portalTag ? [portalTag] : [], [], timestamp), ""
      ];
      while (newRow.length < FULL_HEADERS.length) newRow.push("");
      newRow[44] = cleanPen ? "'" + cleanPen : "";
      newRow[45] = s.apaarStatus || "";
      newRow[46] = s.nameGu || s.guName || "";

      var rIdx = (cleanSsa && uidMap.hasOwnProperty(cleanSsa))
        ? uidMap[cleanSsa]
        : (cleanPen && penMap.hasOwnProperty(cleanPen)
          ? penMap[cleanPen]
          : (cleanNm && nameMap.hasOwnProperty(cleanNm) ? nameMap[cleanNm] : -1));

      if (rIdx !== -1) {
        var oldRow = existingData[rIdx];
        var oldHasGssp = String(oldRow[26] || "").indexOf("[GSSP]") > -1 || Boolean(oldRow[4]) || Boolean(oldRow[9]);
        var normCat = function (v) {
          var u = String(v || "").trim().toUpperCase();
          if (!u) return "";
          if (u === "OBC" || u === "SEBC" || u.indexOf("SOCIO") > -1 || u.indexOf("BAKSHI") > -1) return "SEBC";
          if (u === "GEN" || u === "OPEN" || u === "UR" || u.indexOf("GENERAL") > -1) return "GENERAL";
          if (u.indexOf("SC") === 0) return "SC";
          if (u.indexOf("ST") === 0) return "ST";
          return u;
        };
        var rowAddTags = portalTag ? [portalTag] : [];
        var rowRemoveTags = clearTags.slice();
        // Protect GSSP Scholarship Category (15) & Caste (16) from being overwritten by SSA/UDISE spelling differences
        if (srcPortal !== "digital_gujarat" && oldHasGssp) {
          if (oldRow[15] && newRow[15]) {
            if (normCat(oldRow[15]) !== normCat(newRow[15])) rowAddTags.push("[CAT_DIFF]");
            else rowRemoveTags.push("[CAT_DIFF]");
          }
          if (oldRow[15]) newRow[15] = oldRow[15];
          if (oldRow[16]) newRow[16] = oldRow[16];
        } else if (srcPortal === "digital_gujarat") {
          rowRemoveTags.push("[CAT_DIFF]");
        }
        // Never overwrite a clean DD/MM/YYYY DOB with a masked XX DOB
        if (newRow[22] && /x/i.test(String(newRow[22])) && oldRow[22] && !/x/i.test(String(oldRow[22]))) {
          newRow[22] = oldRow[22];
        }
        var isChanged = false;
        for (var c = 0; c < 26; c++) {
          if (newRow[c] !== "" && String(oldRow[c]) !== String(newRow[c])) { isChanged = true; break; }
        }
        if (newRow[44] && String(oldRow[44]) !== String(newRow[44])) isChanged = true;
        if (newRow[45] && String(oldRow[45]) !== String(newRow[45])) isChanged = true;

        if (isChanged) {
          for (var c2 = 0; c2 < 26; c2++) { if (newRow[c2] === "") newRow[c2] = oldRow[c2]; }
          newRow[26] = mergePortalSyncFlag_(oldRow[26], rowAddTags, rowRemoveTags, timestamp);
          newRow[27] = oldRow[27];
          for (var ex = 28; ex < 44; ex++) newRow[ex] = oldRow[ex];
          if (!newRow[44]) newRow[44] = oldRow[44];
          if (!newRow[45]) newRow[45] = oldRow[45];
          if (!newRow[46]) newRow[46] = oldRow[46];
          existingData[rIdx] = newRow;
          totalUpdated++;
        } else {
          existingData[rIdx][26] = mergePortalSyncFlag_(oldRow[26], rowAddTags, rowRemoveTags, timestamp);
        }
      } else {
        newRowsToAppend.push(newRow);
        totalInserted++;
      }
    });

    if (existingData.length > 1) targetSheet.getRange(1, 1, existingData.length, existingData[0].length).setValues(existingData);
    if (newRowsToAppend.length > 0) targetSheet.getRange(existingData.length + 1, 1, newRowsToAppend.length, FULL_HEADERS.length).setValues(newRowsToAppend);
  }

  var totalLeftMarked = 0;
  if (isFullRosterSync) {
    var missingTag = srcPortal === "ss_gujarat" ? "[NO_SSA]" : "[NO_UDISE]";
    var removeTag = srcPortal === "ss_gujarat" ? "[SSA]" : "[UDISE]";
    var allSheets = ss.getSheets();
    for (var si = 0; si < allSheets.length; si++) {
      var sName = allSheets[si].getName();
      if (sName.indexOf("Class") === -1) continue;
      var sData = allSheets[si].getDataRange().getValues();
      if (sData.length <= 1) continue;
      var sChanged = false;
      for (var ri = 1; ri < sData.length; ri++) {
        var rSsa = String(sData[ri][2] || "").replace(/\D/g, '');
        var rPen = sData[ri].length > 44 ? String(sData[ri][44] || "").replace(/\D/g, '') : "";
        var rNm = normNameGlobal(sData[ri][1]);
        if (rSsa.length < 6 && rPen.length < 6 && !rNm) continue;
        var foundInBatch = (rSsa && seenSsa[rSsa]) || (rPen && seenPen[rPen]) || (rNm && seenNames[rNm]);
        if (!foundInBatch) {
          var prevFlag = String(sData[ri][26] || "");
          var hasGssp = prevFlag.indexOf("[GSSP]") > -1 || Boolean(sData[ri][4]) || Boolean(sData[ri][9]);
          var addArr = [missingTag, "[LEFT_SCHOOL]"];
          if (hasGssp) addArr.push("[GSSP]");
          var nextFlag = mergePortalSyncFlag_(prevFlag, addArr, [removeTag], timestamp);
          if (nextFlag !== prevFlag) {
            sData[ri][26] = nextFlag;
            sChanged = true;
            totalLeftMarked++;
          }
        }
      }
      if (sChanged) {
        allSheets[si].getRange(1, 1, sData.length, sData[0].length).setValues(sData);
      }
    }
  }

  return { success: true, updated: totalUpdated, inserted: totalInserted, leftMarked: totalLeftMarked };
}

function getLiveDashboardData() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var summary = { totalStudents: 0, leftSchoolCount: 0, aadharPending: 0, npciPending: 0, bankErrors: 0 };
  var recentData = [];

  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName();
    if (name.indexOf("Class") > -1 || name === "Portal_Data") {
      var data = sheets[i].getDataRange().getValues();
      if (data.length <= 1) continue;
      var headers = data[0].map(function (h) { return String(h).toUpperCase().trim(); });
      var getIdx = function (kws) {
        for (var k = 0; k < kws.length; k++) { var ix = headers.indexOf(kws[k]); if (ix !== -1) return ix; }
        return -1;
      };

      var incIdx = getIdx(["NEW INCOME"]);
      var mobIdx = getIdx(["NEW MOBILE"]);
      var emailIdx = getIdx(["NEW EMAIL"]);
      var uidIdx = getIdx(["NEW AADHAAR NO"]);
      var uidNameIdx = getIdx(["NEW AADHAAR NAME"]);
      var ratIdx = getIdx(["NEW RATION MEMBER NO"]);
      var ifscIdx = getIdx(["NEW IFSC CODE"]);
      var bAccIdx = getIdx(["NEW BANK ACC"]);
      var bNameIdx = getIdx(["NEW BANK NAME"]);
      var brNameIdx = getIdx(["NEW BRANCH NAME"]);
      var hNameIdx = getIdx(["NEW HOLDER NAME"]);
      var hstIdx = getIdx(["NEW HOSTEL TYPE"]);
      var wdIdx = getIdx(["WORKING DAYS"]);
      var pdIdx = getIdx(["PRESENT DAYS"]);
      var attIdx = getIdx(["ATTENDANCE PERC"]);
      var percIdx = getIdx(["PREV PERC"]);
      var syncIdx = getIdx(["SYNC FLAG"]);
      var penIdx = getIdx(["PEN (UDISE+)"]);
      var apaarIdx = getIdx(["APAAR STATUS"]);
      var nameGuIdx = getIdx(["STUDENT NAME (GU)"]);

      for (var j = 1; j < data.length; j++) {
        var row = data[j];
        var ssaClean = String(row[2] || "").replace(/\D/g, '');
        var penClean = penIdx !== -1 ? String(row[penIdx] || "").replace(/\D/g, '') : "";
        if (ssaClean.length < 6 && penClean.length < 6 && !row[1]) continue;

        var rawSyncFlag = syncIdx !== -1 ? String(row[syncIdx] || "") : "";
        var syncUpper = rawSyncFlag.toUpperCase();
        var isLeftSchool = syncUpper.indexOf("LEFT_SCHOOL") > -1 || syncUpper.indexOf("[LEFT]") > -1 || /\bLC\b/.test(syncUpper);
        var isSsaUdiseDiff = !isLeftSchool && ((syncUpper.indexOf("[SSA]") > -1 && syncUpper.indexOf("[NO_UDISE]") > -1) || (syncUpper.indexOf("[UDISE]") > -1 && syncUpper.indexOf("[NO_SSA]") > -1));
        var rosterStatus = isLeftSchool ? "LEFT_SCHOOL" : (isSsaUdiseDiff ? "SSA_UDISE_MISMATCH" : "ACTIVE");

        if (isLeftSchool) {
          summary.leftSchoolCount++;
        } else {
          summary.totalStudents++;
          var aadharStat = String(row[6] || "").toLowerCase();
          var npciStat = String(row[8] || "").toLowerCase();
          var aStat = String(row[12] || "").toLowerCase();
          if (aadharStat.indexOf("no") > -1 || aadharStat === "") summary.aadharPending++;
          if (npciStat.indexOf("not") > -1 || npciStat.indexOf("no") > -1 || npciStat === "") summary.npciPending++;
          if (aStat.indexOf("error") > -1 || aStat.indexOf("fail") > -1 || aStat.indexOf("not") > -1) summary.bankErrors++;
        }

        if (recentData.length < 3000) {
          recentData.push({
            rosterStatus: rosterStatus,
            srNo: row[0],
            name: row[1],
            nameGu: nameGuIdx !== -1 ? String(row[nameGuIdx] || "") : "",
            ssa: String(row[2] || "").replace(/^'/, ''),
            pen: penClean,
            apaarStatus: apaarIdx !== -1 ? String(row[apaarIdx] || "") : "",
            std: row[3],
            entryDone: String(row[4] || ""),
            aadharNo: String(row[5] || "").replace(/'/g, ''),
            aadharStatus: row[6],
            ration: row[7],
            npci: row[8],
            pfms: row[9],
            pfmsReason: row[10],
            pfmsDate: row[11],
            accStatus: row[12],
            errorMsg: row[13],
            entryDate: String(row[14] || ""),
            category: row[15],
            caste: row[16],
            bankAcc: String(row[17] || "").replace(/'/g, ''),
            bankName: row[18],
            ifsc: row[19],
            branch: row[20],
            dob: row[22],
            gender: row[23],
            income: row[24],
            occupation: row[25],
            syncFlag: syncIdx !== -1 ? row[syncIdx] : "",
            newMobile: mobIdx !== -1 ? String(row[mobIdx]).replace(/\D/g, '') : "",
            newEmail: emailIdx !== -1 ? row[emailIdx] : "",
            newIncome: incIdx !== -1 ? row[incIdx] : "",
            newAadharNo: uidIdx !== -1 ? String(row[uidIdx]).replace(/'/g, '') : "",
            newUidName: uidNameIdx !== -1 ? row[uidNameIdx] : "",
            newRation: ratIdx !== -1 ? String(row[ratIdx]).replace(/\D/g, '') : "",
            newIfsc: ifscIdx !== -1 ? row[ifscIdx] : "",
            newBankAcc: bAccIdx !== -1 ? String(row[bAccIdx]).replace(/'/g, '') : "",
            newBankName: bNameIdx !== -1 ? row[bNameIdx] : "",
            newBranchName: brNameIdx !== -1 ? row[brNameIdx] : "",
            newHolderName: hNameIdx !== -1 ? row[hNameIdx] : "",
            newHostel: hstIdx !== -1 ? row[hstIdx] : "",
            workDays: wdIdx !== -1 ? row[wdIdx] : "",
            presDays: pdIdx !== -1 ? row[pdIdx] : "",
            attPerc: attIdx !== -1 ? row[attIdx] : "",
            newPrevPerc: percIdx !== -1 ? row[percIdx] : ""
          });
        }
      }
    }
  }
  return JSON.stringify({ summary: summary, list: recentData });
}

function updateSingleStudentData(data) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheets = ss.getSheets();
    var targetSheet = null;
    var targetRow = -1;
    var headers = [];
    var sData = [];

    if (data.clearError === true) data.pushToBot = true;
    var dataSsa = String(data.ssa || "").replace(/\D/g, '');
    var dataPen = String(data.pen || "").replace(/\D/g, '');

    for (var i = 0; i < sheets.length; i++) {
      var sName = sheets[i].getName();
      if (sName.indexOf("Class") > -1 || sName === "Portal_Data") {
        sData = sheets[i].getDataRange().getValues();
        if (sData.length <= 1) continue;
        headers = sData[0].map(function (h) { return String(h).toUpperCase().trim(); });
        var penColIdx = headers.indexOf("PEN (UDISE+)");
        for (var j = 1; j < sData.length; j++) {
          var rowSsa = String(sData[j][2] || "").replace(/\D/g, '');
          var rowPen = penColIdx !== -1 ? String(sData[j][penColIdx] || "").replace(/\D/g, '') : "";
          if ((dataSsa.length > 5 && rowSsa === dataSsa) || (dataPen.length > 5 && rowPen === dataPen)) {
            targetSheet = sheets[i];
            targetRow = j + 1;
            break;
          }
        }
        if (targetSheet) break;
      }
    }

    if (!targetSheet || targetRow === -1) {
      return JSON.stringify({ success: false, msg: "Student SSA/PEN not found in any class sheet!" });
    }

    var updates = {
      "GENDER": data.gender,
      "CATEGORY": data.category,
      "CASTE": data.caste,
      "NEW INCOME": data.income,
      "NEW HOSTEL TYPE": data.hostel,
      "NEW MOBILE": data.mobile,
      "NEW EMAIL": data.email,
      "WORKING DAYS": data.workDays,
      "PRESENT DAYS": data.presDays,
      "ATTENDANCE PERC": data.attPerc,
      "PREV PERC": data.prevPerc,
      "NEW AADHAAR NO": data.aadharNo,
      "NEW AADHAAR NAME": data.aadharName,
      "NEW RATION MEMBER NO": data.ration,
      "NEW IFSC CODE": data.ifsc,
      "NEW BANK ACC": data.bankAcc,
      "NEW BANK NAME": data.bankName,
      "NEW BRANCH NAME": data.branchName,
      "NEW HOLDER NAME": data.bankHolder,
      "STUDENT NAME (GU)": data.nameGu
    };

    if (data.pushToBot === true || data.pushToBot === "true") updates["SYNC FLAG"] = "PENDING_FOR_PORTAL";
    else if (data.unQueue === true || data.unQueue === "true") updates["SYNC FLAG"] = "";

    for (var key in updates) {
      if (updates[key] !== undefined && updates[key] !== null) {
        var colIdx = headers.indexOf(key);
        if (colIdx !== -1) {
          var incomingVal = String(updates[key]).trim();
          var existingVal = String(sData[targetRow - 1][colIdx]).trim();
          if (incomingVal === "" && existingVal !== "" && key !== "SYNC FLAG") continue;
          if (incomingVal !== existingVal) targetSheet.getRange(targetRow, colIdx + 1).setValue(updates[key]);
        }
      }
    }
    return JSON.stringify({ success: true, msg: "Data Synced to Google Sheet Successfully!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: "Backend Error: " + e.toString() });
  }
}

/**
 * Auto-translate missing STUDENT NAME (GU) cells using Google LanguageApp
 */
function autoFillGujaratiNames() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheets = ss.getSheets();
    var updated = 0;
    for (var i = 0; i < sheets.length; i++) {
      var sh = sheets[i];
      var sName = sh.getName();
      if (sName.indexOf("Class") === -1 && sName !== "Portal_Data") continue;
      var data = sh.getDataRange().getValues();
      if (data.length <= 1) continue;
      var headers = data[0].map(function(h) { return String(h).toUpperCase().trim(); });
      var guCol = headers.indexOf("STUDENT NAME (GU)");
      if (guCol === -1) {
        guCol = headers.length;
        sh.getRange(1, guCol + 1).setValue("STUDENT NAME (GU)");
      }
      for (var r = 1; r < data.length; r++) {
        var engName = String(data[r][1] || "").trim();
        var guName = String(data[r][guCol] || "").trim();
        if (engName && !guName) {
          try {
            var translated = LanguageApp.translate(engName, "en", "gu");
            sh.getRange(r + 1, guCol + 1).setValue(translated);
            updated++;
          } catch (trErr) {}
        }
      }
    }
    return JSON.stringify({ success: true, updated: updated, msg: updated + " વિદ્યાર્થીઓના નામ ગુજરાતીમાં સેવ થયા!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: "Error: " + e.toString() });
  }
}

/**
 * Dynamically creates or updates a Custom Patrak tab inside the school's Google Sheet
 */
function createCustomPatrakSheet(patrakConfig) {
  try {
    var cfg = typeof patrakConfig === "string" ? JSON.parse(patrakConfig) : (patrakConfig || {});
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var tabName = String(cfg.sheetName || "Custom_Patrak").replace(/[:\\/?*\[\]]/g, "_").substring(0, 40);
    var sh = ss.getSheetByName(tabName);
    if (sh) {
      sh.clear();
    } else {
      sh = ss.insertSheet(tabName);
    }
    var title = String(cfg.title || "Custom Student Patrak");
    var headers = Array.isArray(cfg.headers) ? cfg.headers : [];
    var rows = Array.isArray(cfg.rows) ? cfg.rows : [];
    if (headers.length === 0) return JSON.stringify({ success: false, msg: "No columns selected." });

    sh.getRange(1, 1, 1, headers.length).merge().setValue(title)
      .setFontWeight("bold").setFontSize(13).setHorizontalAlignment("center").setBackground("#e0f2fe");
    sh.getRange(2, 1, 1, headers.length).setValues([headers])
      .setFontWeight("bold").setBackground("#0f172a").setFontColor("#ffffff").setHorizontalAlignment("center");
    if (rows.length > 0) {
      sh.getRange(3, 1, rows.length, headers.length).setValues(rows).setNumberFormat("@");
      sh.getRange(2, 1, rows.length + 1, headers.length).setBorder(true, true, true, true, true, true);
    }
    for (var c = 1; c <= headers.length; c++) sh.autoResizeColumn(c);
    return JSON.stringify({ success: true, sheetName: tabName, count: rows.length, msg: "પત્રક '" + tabName + "' Google Sheet માં બની ગયું (" + rows.length + " રેકોર્ડ)!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: "Patrak Sheet Error: " + e.toString() });
  }
}

/**
 * NIPUN GUJARAT FLN: Save & Retrieve 3-Color Competency & VLG Mastery inside School's Own Sheet
 */
function saveNipunLog(payload) {
  try {
    var p = typeof payload === "string" ? JSON.parse(payload) : (payload || {});
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("NIPUN_LOG");
    if (!sh) {
      sh = ss.insertSheet("NIPUN_LOG");
      sh.appendRow(["Timestamp", "Class", "Section", "Period", "Subject", "UID", "Roll", "Name", "Achieved", "Max", "Pct", "Category", "StepDetailsJSON"]);
      sh.getRange(1, 1, 1, 13).setFontWeight("bold").setBackground("#ede9fe");
    }
    var ts = Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy HH:mm:ss");
    var rows = [];
    var dataMap = p.data || {};
    Object.keys(dataMap).forEach(function(uid) {
      var s = dataMap[uid];
      rows.push([ts, p.std, p.sec || "A", p.period || "base", p.subject || "Gujarati", uid, s.roll || "", s.name || "", s.achieved || 0, s.max || 0, s.pct || 0, s.cat || "U", JSON.stringify(s.stepDetails || [])]);
    });
    if (rows.length > 0) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 13).setValues(rows);
    return JSON.stringify({ success: true, count: rows.length, msg: "NIPUN Gujarat FLN ડેટા સેવ થઈ ગયો!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function getNipunReport(std, subject) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("NIPUN_LOG");
    if (!sh) return JSON.stringify({ success: true, data: [] });
    var vals = sh.getDataRange().getValues();
    var out = [];
    for (var i = 1; i < vals.length; i++) {
      if (std && String(vals[i][1]) !== String(std)) continue;
      if (subject && String(vals[i][4]) !== String(subject)) continue;
      out.push({ timestamp: vals[i][0], std: vals[i][1], sec: vals[i][2], period: vals[i][3], subject: vals[i][4], uid: vals[i][5], roll: vals[i][6], name: vals[i][7], achieved: vals[i][8], max: vals[i][9], pct: vals[i][10], cat: vals[i][11] });
    }
    return JSON.stringify({ success: true, data: out });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

/**
 * UNIVERSAL PORTAL DROPDOWN SCHEMA SYNC & GOOGLE SHEET DATA VALIDATION ALIGNMENT
 * Stores scraped <select> options from all bots (GSSP, SSA, UDISE+, Xamta) into PORTAL_DROPDOWNS
 * and applies matching Data Validation dropdowns directly onto Class sheets.
 */
function syncPortalDropdowns(dropdownMap, portalId) {
  try {
    var map = typeof dropdownMap === "string" ? JSON.parse(dropdownMap) : (dropdownMap || {});
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("PORTAL_DROPDOWNS");
    if (!sh) {
      sh = ss.insertSheet("PORTAL_DROPDOWNS");
      sh.appendRow(["PortalID", "FieldID", "Label", "TabName", "OptionCount", "OptionsText", "OptionsJSON", "UpdatedAt"]);
      sh.getRange(1, 1, 1, 8).setFontWeight("bold").setBackground("#ede9fe");
    }

    var existing = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues() : [];
    var rowMap = {};
    for (var i = 0; i < existing.length; i++) {
      var k = String(existing[i][0] || "") + "::" + String(existing[i][1] || "");
      if (k !== "::") rowMap[k] = existing[i];
    }

    var now = Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy HH:mm:ss");
    var targetPortals = (portalId && portalId !== "all" && map[portalId]) ? [portalId] : Object.keys(map);
    var totalFields = 0;

    targetPortals.forEach(function (pid) {
      var schema = map[pid];
      var selects = (schema && Array.isArray(schema.selects)) ? schema.selects : [];
      selects.forEach(function (sel) {
        if (!sel || !sel.fieldId) return;
        var opts = Array.isArray(sel.options) ? sel.options : [];
        var texts = opts.map(function (o) { return String(o.text || o.value || "").trim(); }).filter(Boolean);
        var key = pid + "::" + sel.fieldId;
        rowMap[key] = [
          pid,
          sel.fieldId,
          sel.label || sel.fieldId,
          sel.tabName || "Main",
          opts.length,
          texts.slice(0, 120).join(" | "),
          JSON.stringify(opts.slice(0, 250)),
          now
        ];
        totalFields++;
      });
    });

    var outRows = Object.keys(rowMap).map(function (k) { return rowMap[k]; });
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 8).clearContent();
    if (outRows.length > 0) sh.getRange(2, 1, outRows.length, 8).setValues(outRows).setNumberFormat("@");

    applyAlignedDropdownValidations(ss, outRows);
    return JSON.stringify({ success: true, totalFields: totalFields, totalStored: outRows.length, msg: totalFields + " પોર્ટલ ડ્રોપડાઉન Google Sheet સાથે Align થઈ ગયા!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function applyAlignedDropdownValidations(ss, rows) {
  var colRules = {
    "GENDER": /gender/i,
    "CATEGORY": /category|soccat/i,
    "CASTE": /caste/i,
    "NEW HOSTEL TYPE": /hostel/i,
    "NEW BANK NAME": /bankname|ddlbank/i,
    "BANK NAME": /bankname|ddlbank/i
  };

  var optionsByCol = {};
  (rows || []).forEach(function (r) {
    var fieldKey = String(r[1] || "") + " " + String(r[2] || "");
    var opts = [];
    try { opts = JSON.parse(r[6] || "[]"); } catch (e) {}
    var texts = opts.map(function (o) { return String(o.text || "").trim(); }).filter(Boolean).slice(0, 100);
    if (texts.length === 0) return;
    Object.keys(colRules).forEach(function (colName) {
      if (colRules[colName].test(fieldKey) && (!optionsByCol[colName] || texts.length > optionsByCol[colName].length)) {
        optionsByCol[colName] = texts;
      }
    });
  });

  if (Object.keys(optionsByCol).length === 0) return;
  var sheets = ss.getSheets();
  for (var s = 0; s < sheets.length; s++) {
    var sh = sheets[s];
    var sName = sh.getName();
    if (sName.indexOf("Class") === -1 && sName !== "Portal_Data") continue;
    var maxCols = sh.getLastColumn();
    var maxRows = Math.max(sh.getLastRow(), 50);
    if (maxCols < 1) continue;
    var headers = sh.getRange(1, 1, 1, maxCols).getValues()[0].map(function (h) { return String(h).toUpperCase().trim(); });
    Object.keys(optionsByCol).forEach(function (colName) {
      var colIdx = headers.indexOf(colName);
      if (colIdx !== -1) {
        var rule = SpreadsheetApp.newDataValidation()
          .requireValueInList(optionsByCol[colName], true)
          .setAllowInvalid(true)
          .build();
        sh.getRange(2, colIdx + 1, maxRows - 1, 1).setDataValidation(rule);
      }
    });
  }
}

function getDefaultPortalDropdowns() {
  return {
    digital_gujarat: {
      portalId: "digital_gujarat",
      selects: [
        { fieldId: "ddlGender", label: "Gender", tabName: "tbpnlStudentBasic", options: [{ value: "M", text: "Male" }, { value: "F", text: "Female" }, { value: "T", text: "Transgender" }] },
        { fieldId: "ddlCategory", label: "Category", tabName: "tbpnlStudentBasic", options: [{ value: "SC", text: "SC" }, { value: "ST", text: "ST" }, { value: "SEBC", text: "SEBC" }, { value: "OBC", text: "OBC" }, { value: "GEN", text: "GEN" }, { value: "EWS", text: "EWS" }] },
        { fieldId: "ddlCaste", label: "Caste", tabName: "tbpnlStudentBasic", options: [{ value: "SC", text: "SC (Scheduled Caste)" }, { value: "ST", text: "ST (Scheduled Tribe)" }, { value: "SEBC", text: "SEBC / OBC" }, { value: "GENERAL", text: "GENERAL" }] },
        { fieldId: "ddlHosteller", label: "Hostel Type", tabName: "tbpnlFamilyDetails", options: [{ value: "0", text: "Not Applicable" }, { value: "1", text: "Government Hostel" }, { value: "2", text: "Private Hostel" }, { value: "3", text: "Grant-in-Aid Hostel" }, { value: "4", text: "Ashram Shala" }] },
        { fieldId: "ddlBankName", label: "Bank Name", tabName: "tbpnlBankDetails", options: [
          { value: "SBIN", text: "STATE BANK OF INDIA" }, { value: "BARB", text: "BANK OF BARODA" }, { value: "BKID", text: "BANK OF INDIA" },
          { value: "PUNB", text: "PUNJAB NATIONAL BANK" }, { value: "CNRB", text: "CANARA BANK" }, { value: "UBIN", text: "UNION BANK OF INDIA" },
          { value: "CBIN", text: "CENTRAL BANK OF INDIA" }, { value: "HDFC", text: "HDFC BANK" }, { value: "ICIC", text: "ICICI BANK" },
          { value: "UTIB", text: "AXIS BANK" }, { value: "IPOS", text: "INDIA POST PAYMENTS BANK" },
          { value: "BARB0BGGBXX", text: "BARODA GUJARAT GRAMIN BANK" }, { value: "SBIN0RRDCGB", text: "SAURASHTRA GRAMIN BANK" }
        ] }
      ]
    },
    ss_gujarat: {
      portalId: "ss_gujarat",
      selects: [
        { fieldId: "ctl00_ContentPlaceHolder1_ddlGender", label: "Gender", tabName: "Tab1", options: [{ value: "Male", text: "Male" }, { value: "Female", text: "Female" }, { value: "Transgender", text: "Transgender" }] },
        { fieldId: "ctl00_ContentPlaceHolder1_ddlCategory", label: "Category", tabName: "Tab1", options: [{ value: "GEN", text: "GEN" }, { value: "SC", text: "SC" }, { value: "ST", text: "ST" }, { value: "OBC", text: "OBC" }, { value: "SEBC", text: "SEBC" }] }
      ]
    },
    udise: {
      portalId: "udise",
      selects: [
        { fieldId: "gender", label: "Gender", tabName: "Main", options: [{ value: "1", text: "Boy / Male" }, { value: "2", text: "Girl / Female" }, { value: "3", text: "Transgender" }] },
        { fieldId: "socialCategory", label: "Social Category", tabName: "Main", options: [{ value: "1", text: "General" }, { value: "2", text: "SC" }, { value: "3", text: "ST" }, { value: "4", text: "OBC" }] }
      ]
    }
  };
}

function getPortalDropdowns() {
  try {
    var byPortal = getDefaultPortalDropdowns();
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("PORTAL_DROPDOWNS");
    if (!sh || sh.getLastRow() < 2) {
      return JSON.stringify({ success: true, source: "preseed", data: byPortal });
    }
    var vals = sh.getDataRange().getValues();
    for (var i = 1; i < vals.length; i++) {
      var pid = String(vals[i][0] || "").trim();
      if (!pid) continue;
      if (!byPortal[pid] || vals[i][7]) {
        if (!byPortal[pid]) byPortal[pid] = { portalId: pid, selects: [] };
      }
      var opts = [];
      try { opts = JSON.parse(vals[i][6] || "[]"); } catch (e) {}
      byPortal[pid].selects.push({
        fieldId: vals[i][1],
        label: vals[i][2],
        tabName: vals[i][3],
        options: opts
      });
    }
    return JSON.stringify({ success: true, source: "sheet+preseed", data: byPortal });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function upsertGsspExtraSheet_(ss, sheetName, headers, rows, timestamp) {
  if (!rows || rows.length === 0) return { sheet: sheetName, inserted: 0, updated: 0 };
  var colCount = Math.max(headers.length, rows[0].length) + 1;
  var fullHeaders = headers.slice();
  while (fullHeaders.length < colCount - 1) fullHeaders.push("COL_" + (fullHeaders.length + 1));
  fullHeaders.push("LAST_SYNC");

  var sh = ss.getSheetByName(sheetName);
  if (!sh) {
    sh = ss.insertSheet(sheetName);
    sh.getRange(1, 1, 1, fullHeaders.length).setValues([fullHeaders])
      .setFontWeight("bold").setBackground("#1e293b").setFontColor("#ffffff");
    sh.setFrozenRows(1);
  }

  var existing = sh.getDataRange().getValues();
  if (existing[0].length < fullHeaders.length) {
    for (var r = 0; r < existing.length; r++) {
      while (existing[r].length < fullHeaders.length) existing[r].push("");
    }
    existing[0] = fullHeaders;
  }

  var keyMap = {};
  var makeKey = function (arr) {
    var k0 = String(arr[0] || "").trim();
    var k1 = String(arr[1] || "").trim();
    return (k0 + "|" + k1).toLowerCase();
  };
  for (var i = 1; i < existing.length; i++) {
    var ek = makeKey(existing[i]);
    if (ek !== "|") keyMap[ek] = i;
  }

  var updated = 0, inserted = 0, dirty = false;
  var toAppend = [];

  rows.forEach(function (row) {
    var padded = row.slice();
    while (padded.length < fullHeaders.length - 1) padded.push("");
    padded.push(timestamp);
    var k = makeKey(padded);
    if (keyMap.hasOwnProperty(k)) {
      var idx = keyMap[k];
      var changed = false;
      for (var c = 0; c < fullHeaders.length - 1; c++) {
        if (String(padded[c]) !== "" && String(existing[idx][c]) !== String(padded[c])) {
          changed = true;
          break;
        }
      }
      if (changed) {
        for (var c2 = 0; c2 < fullHeaders.length - 1; c2++) {
          if (String(padded[c2]) !== "") existing[idx][c2] = padded[c2];
        }
        existing[idx][fullHeaders.length - 1] = timestamp;
        updated++;
        dirty = true;
      }
    } else {
      toAppend.push(padded);
      inserted++;
    }
  });

  if (dirty && existing.length > 1) {
    sh.getRange(1, 1, existing.length, fullHeaders.length).setValues(existing);
  }
  if (toAppend.length > 0) {
    sh.getRange(existing.length + 1, 1, toAppend.length, fullHeaders.length).setValues(toAppend);
  }
  return { sheet: sheetName, inserted: inserted, updated: updated };
}

function saveGsspExtras(extrasObj) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd-MM-yyyy HH:mm:ss");
    var sheetMap = {
      dashboardCards: "GSSP_Dashboard",
      pfmsDetails: "GSSP_PFMS_Details",
      billUtr: "GSSP_Bill_UTR",
      invalidBank: "GSSP_Invalid_Bank",
      proposals: "GSSP_Proposals",
      schemeRegister: "GSSP_Scheme_Register",
      cycleProposals: "GSSP_Cycle_Proposals",
      ssaMasterExtra: "SSA_Master_Extra",
      ssaCwsnReport: "SSA_CWSN_Report",
      udiseMasterExtra: "UDISE_Master_Extra"
    };
    var summary = [];
    Object.keys(sheetMap).forEach(function (k) {
      var item = extrasObj && extrasObj[k];
      if (!item) return;
      var rows = item.rows || [];
      var headers = item.headers || [];
      if (k === "dashboardCards" && Array.isArray(item.cards) && item.cards.length > 0) {
        headers = ["Section", "Metric", "Value"];
        rows = [];
        item.cards.forEach(function (card) {
          (card.metrics || []).forEach(function (m) {
            rows.push([card.heading || "Summary", m.label || m.id || "", m.value || ""]);
          });
        });
      }
      if (rows.length > 0) {
        summary.push(upsertGsspExtraSheet_(ss, sheetMap[k], headers, rows, timestamp));
      }
    });
    return JSON.stringify({ success: true, summary: summary });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function getGsspExtras() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var names = ["GSSP_Dashboard", "GSSP_PFMS_Details", "GSSP_Bill_UTR", "GSSP_Invalid_Bank", "GSSP_Proposals", "GSSP_Scheme_Register", "GSSP_Cycle_Proposals", "SSA_Master_Extra", "SSA_CWSN_Report", "UDISE_Master_Extra"];
    var out = {};
    names.forEach(function (n) {
      var sh = ss.getSheetByName(n);
      if (sh && sh.getLastRow() > 1) {
        var vals = sh.getDataRange().getValues();
        out[n] = { headers: vals[0], rows: vals.slice(1) };
      }
    });
    return JSON.stringify({ success: true, data: out });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

/**
 * PUBLISH YEARLY RESULTS (BV -> Std 8): Batch-writes current year summary into YEARLY_HISTORY tab
 * Fast even for 500+ students x 9 years (~4500 compact rows = <0.3s lookup)
 */
function publishYearlyResults(yearLabel, examName) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var yr = String(yearLabel || "2026-27").trim();
    var exam = String(examName || "Annual Result").trim();
    var hist = ss.getSheetByName("YEARLY_HISTORY");
    if (!hist) {
      hist = ss.insertSheet("YEARLY_HISTORY");
      hist.appendRow(["UID_PEN", "GR_NO", "DOB", "NAME", "YEAR", "STD", "EXAM", "MARKS", "PCT", "GRADE", "PUBLISHED"]);
      hist.getRange(1, 1, 1, 11).setFontWeight("bold").setBackground("#fef3c7");
    }
    var dash = JSON.parse(getLiveDashboardData());
    var list = dash.list || [];
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var uid = String(s.pen || s.ssa || s.srNo || "").trim();
      if (!uid) continue;
      var pct = Number(s.newPrevPerc || s.attPerc || 0);
      var grade = pct >= 80 ? "A+" : pct >= 60 ? "A" : pct >= 45 ? "B" : "C";
      rows.push([uid, String(s.srNo || ""), String(s.dob || ""), String(s.nameGu || s.name || ""), yr, String(s.std || ""), exam, s.newPrevPerc || "-", pct ? pct + "%" : "-", grade, "YES"]);
    }
    if (rows.length > 0) hist.getRange(hist.getLastRow() + 1, 1, rows.length, 11).setValues(rows).setNumberFormat("@");
    return JSON.stringify({ success: true, count: rows.length, msg: rows.length + " વિદ્યાર્થીઓનું " + yr + " પરિણામ ઓનલાઇન Publish થઈ ગયું!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

/**
 * STUDENT LOGIN & LIFETIME HISTORY (BV -> Std 8): Returns ONLY this 1 student's records
 */
function verifyStudentLogin(uidOrPen, dobInput) {
  try {
    var qUid = String(uidOrPen || "").replace(/\D/g, "").trim() || String(uidOrPen || "").trim();
    var qDob = String(dobInput || "").trim();
    if (!qUid) return JSON.stringify({ success: false, msg: "PEN અથવા GR No નાખો." });
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var hist = ss.getSheetByName("YEARLY_HISTORY");
    var historyRows = [];
    var stuName = "";
    if (hist) {
      var vals = hist.getDataRange().getDisplayValues();
      for (var i = 1; i < vals.length; i++) {
        var rowUid = String(vals[i][0] || "").trim();
        var rowGr = String(vals[i][1] || "").trim();
        var rowDob = String(vals[i][2] || "").trim();
        if ((rowUid === qUid || rowGr === qUid) && (!qDob || !rowDob || rowDob.indexOf(qDob) !== -1)) {
          if (String(vals[i][10]).toUpperCase() === "YES") {
            stuName = stuName || vals[i][3];
            historyRows.push({ year: vals[i][4], std: vals[i][5], exam: vals[i][6], marks: vals[i][7], pct: vals[i][8], grade: vals[i][9] });
          }
        }
      }
    }
    return JSON.stringify({ success: true, name: stuName, uid: qUid, history: historyRows });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

/**
 * MULTI-SCHOOL AHEVAL & SQAAF ENGINE: Saves inside School's Own Sheet & Drive
 */
function saveActivityAheval(payload) {
  try {
    var p = typeof payload === "string" ? JSON.parse(payload) : (payload || {});
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("ACTIVITY_AHEVAL");
    if (!sh) {
      sh = ss.insertSheet("ACTIVITY_AHEVAL");
      sh.appendRow(["Timestamp", "Date", "SchoolName", "Activity", "Teacher", "IsSQAAF", "SQAAFCategory", "Description_GU", "Description_EN", "PhotoFolderURL"]);
      sh.getRange(1, 1, 1, 10).setFontWeight("bold").setBackground("#e0e7ff");
    }
    var descGu = String(p.description || "");
    var descEn = "";
    if (p.isSqaaf && descGu) {
      try { descEn = LanguageApp.translate(descGu, "gu", "en"); } catch (trErr) { descEn = descGu; }
    }
    var ts = Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy HH:mm:ss");
    sh.appendRow([ts, p.date || "", p.schoolName || "", p.activityName || "", p.teacher || "", p.isSqaaf ? "YES" : "NO", p.sqaafCategory || "", descGu, descEn, ""]);
    return JSON.stringify({ success: true, descEn: descEn, msg: "પ્રવૃત્તિ અહેવાલ શાળાની Google Sheet માં સેવ થઈ ગયો!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function getActivityAhevals() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("ACTIVITY_AHEVAL");
    if (!sh) return JSON.stringify({ success: true, data: [] });
    var vals = sh.getDataRange().getDisplayValues();
    var out = [];
    for (var i = vals.length - 1; i >= 1; i--) {
      out.push({ ts: vals[i][0], date: vals[i][1], school: vals[i][2], activity: vals[i][3], teacher: vals[i][4], isSqaaf: vals[i][5], sqaafCat: vals[i][6], descGu: vals[i][7], descEn: vals[i][8] });
    }
    return JSON.stringify({ success: true, data: out.slice(0, 200) });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function markStudentsSynced(idList) {
  try {
    var list = typeof idList === "string" ? JSON.parse(idList) : (idList || []);
    if (!list.length) return JSON.stringify({ success: true, updated: 0 });
    var idSet = {};
    list.forEach(function (it) {
      var ssa = String(it.ssa || "").replace(/\D/g, "");
      var pen = String(it.pen || "").replace(/\D/g, "");
      if (ssa) idSet["S:" + ssa] = true;
      if (pen) idSet["P:" + pen] = true;
    });

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheets = ss.getSheets();
    var updated = 0;
    for (var i = 0; i < sheets.length; i++) {
      var sh = sheets[i];
      var sName = sh.getName();
      if (sName.indexOf("Class") === -1 && sName !== "Portal_Data") continue;
      var data = sh.getDataRange().getValues();
      if (data.length <= 1) continue;
      var headers = data[0].map(function (h) { return String(h).toUpperCase().trim(); });
      var syncIdx = headers.indexOf("SYNC FLAG");
      var penIdx = headers.indexOf("PEN (UDISE+)");
      if (syncIdx === -1) continue;
      for (var r = 1; r < data.length; r++) {
        var rowSsa = String(data[r][2] || "").replace(/\D/g, "");
        var rowPen = penIdx !== -1 ? String(data[r][penIdx] || "").replace(/\D/g, "") : "";
        if ((rowSsa && idSet["S:" + rowSsa]) || (rowPen && idSet["P:" + rowPen])) {
          sh.getRange(r + 1, syncIdx + 1).setValue("SYNCED");
          updated++;
        }
      }
    }
    return JSON.stringify({ success: true, updated: updated, msg: updated + " વિદ્યાર્થીઓ Google Sheet માં SYNCED માર્ક થયા!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function bulkUpdateStudents(rows) {
  try {
    var list = typeof rows === "string" ? JSON.parse(rows) : (rows || []);
    var saved = 0;
    list.forEach(function (item) {
      var res = JSON.parse(updateSingleStudentData(item));
      if (res && res.success) saved++;
    });
    return JSON.stringify({ success: true, saved: saved, msg: saved + " વિદ્યાર્થીઓનો Bulk ડેટા સેવ થઈ ગયો!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

/**
 * DYNAMIC TEACHERS & SCHOOL SETTINGS (UDISE+ / SSA Teachers Sync inside School's Own Sheet)
 */
function saveTeachersMaster(teachers) {
  try {
    var list = typeof teachers === "string" ? JSON.parse(teachers) : (teachers || []);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("TEACHERS_MASTER");
    if (!sh) {
      sh = ss.insertSheet("TEACHERS_MASTER");
      sh.appendRow(["Name", "Email", "Mobile", "Designation", "Subjects", "Classes", "TeacherID"]);
      sh.getRange(1, 1, 1, 7).setFontWeight("bold").setBackground("#dcfce7");
    } else if (sh.getLastRow() > 1) {
      sh.getRange(2, 1, sh.getLastRow() - 1, 7).clearContent();
    }
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!t || !t.name) continue;
      rows.push([String(t.name).trim(), String(t.email || "").trim(), String(t.mobile || "").trim(), String(t.role || "Teacher").trim(), String(t.subjects || "").trim(), String(t.classes || "").trim(), String(t.teacherId || "").trim()]);
    }
    if (rows.length > 0) sh.getRange(2, 1, rows.length, 7).setValues(rows).setNumberFormat("@");
    return JSON.stringify({ success: true, count: rows.length, msg: rows.length + " શિક્ષકો TEACHERS_MASTER શીટમાં સેવ થયા!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function getTeachersMaster() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("TEACHERS_MASTER");
    if (!sh || sh.getLastRow() < 2) return JSON.stringify({ success: true, data: [] });
    var vals = sh.getDataRange().getDisplayValues();
    var out = [];
    for (var i = 1; i < vals.length; i++) {
      if (!vals[i][0]) continue;
      out.push({ name: vals[i][0], email: vals[i][1], mobile: vals[i][2], role: vals[i][3], subjects: vals[i][4], classes: vals[i][5], teacherId: vals[i][6] });
    }
    return JSON.stringify({ success: true, data: out });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

/**
 * UNIVERSAL PORTAL DROPDOWN SCHEMA SYNC & GOOGLE SHEET DATA VALIDATION ALIGNMENT
 * Stores scraped <select> options from all bots (GSSP, SSA, UDISE+, Xamta) into PORTAL_DROPDOWNS
 * and applies matching Data Validation dropdowns directly onto Class sheets.
 */
function syncPortalDropdowns(dropdownMap, portalId) {
  try {
    var map = typeof dropdownMap === "string" ? JSON.parse(dropdownMap) : (dropdownMap || {});
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("PORTAL_DROPDOWNS");
    if (!sh) {
      sh = ss.insertSheet("PORTAL_DROPDOWNS");
      sh.appendRow(["PortalID", "FieldID", "Label", "TabName", "OptionCount", "OptionsText", "OptionsJSON", "UpdatedAt"]);
      sh.getRange(1, 1, 1, 8).setFontWeight("bold").setBackground("#ede9fe");
    }

    var existing = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues() : [];
    var rowMap = {};
    for (var i = 0; i < existing.length; i++) {
      var k = String(existing[i][0] || "") + "::" + String(existing[i][1] || "");
      if (k !== "::") rowMap[k] = existing[i];
    }

    var now = Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy HH:mm:ss");
    var targetPortals = (portalId && portalId !== "all" && map[portalId]) ? [portalId] : Object.keys(map);
    var totalFields = 0;

    targetPortals.forEach(function (pid) {
      var schema = map[pid];
      var selects = (schema && Array.isArray(schema.selects)) ? schema.selects : [];
      selects.forEach(function (sel) {
        if (!sel || !sel.fieldId) return;
        var opts = Array.isArray(sel.options) ? sel.options : [];
        var texts = opts.map(function (o) { return String(o.text || o.value || "").trim(); }).filter(Boolean);
        var key = pid + "::" + sel.fieldId;
        rowMap[key] = [
          pid,
          sel.fieldId,
          sel.label || sel.fieldId,
          sel.tabName || "Main",
          opts.length,
          texts.slice(0, 120).join(" | "),
          JSON.stringify(opts.slice(0, 250)),
          now
        ];
        totalFields++;
      });
    });

    var outRows = Object.keys(rowMap).map(function (k) { return rowMap[k]; });
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 8).clearContent();
    if (outRows.length > 0) sh.getRange(2, 1, outRows.length, 8).setValues(outRows).setNumberFormat("@");

    applyAlignedDropdownValidations(ss, outRows);
    return JSON.stringify({ success: true, totalFields: totalFields, totalStored: outRows.length, msg: totalFields + " પોર્ટલ ડ્રોપડાઉન Google Sheet સાથે Align થઈ ગયા!" });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function applyAlignedDropdownValidations(ss, rows) {
  var colRules = {
    "GENDER": /gender/i,
    "CATEGORY": /category|soccat/i,
    "CASTE": /caste/i,
    "NEW HOSTEL TYPE": /hostel/i,
    "NEW BANK NAME": /bankname|ddlbank/i,
    "BANK NAME": /bankname|ddlbank/i
  };

  var optionsByCol = {};
  (rows || []).forEach(function (r) {
    var fieldKey = String(r[1] || "") + " " + String(r[2] || "");
    var opts = [];
    try { opts = JSON.parse(r[6] || "[]"); } catch (e) {}
    var texts = opts.map(function (o) { return String(o.text || "").trim(); }).filter(Boolean).slice(0, 100);
    if (texts.length === 0) return;
    Object.keys(colRules).forEach(function (colName) {
      if (colRules[colName].test(fieldKey) && (!optionsByCol[colName] || texts.length > optionsByCol[colName].length)) {
        optionsByCol[colName] = texts;
      }
    });
  });

  if (Object.keys(optionsByCol).length === 0) return;
  var sheets = ss.getSheets();
  for (var s = 0; s < sheets.length; s++) {
    var sh = sheets[s];
    var sName = sh.getName();
    if (sName.indexOf("Class") === -1 && sName !== "Portal_Data") continue;
    var maxCols = sh.getLastColumn();
    var maxRows = Math.max(sh.getLastRow(), 50);
    if (maxCols < 1) continue;
    var headers = sh.getRange(1, 1, 1, maxCols).getValues()[0].map(function (h) { return String(h).toUpperCase().trim(); });
    Object.keys(optionsByCol).forEach(function (colName) {
      var colIdx = headers.indexOf(colName);
      if (colIdx !== -1) {
        var rule = SpreadsheetApp.newDataValidation()
          .requireValueInList(optionsByCol[colName], true)
          .setAllowInvalid(true)
          .build();
        sh.getRange(2, colIdx + 1, maxRows - 1, 1).setDataValidation(rule);
      }
    });
  }
}

function getDefaultPortalDropdowns() {
  return {
    digital_gujarat: {
      portalId: "digital_gujarat",
      selects: [
        { fieldId: "ddlGender", label: "Gender", tabName: "tbpnlStudentBasic", options: [{ value: "M", text: "Male" }, { value: "F", text: "Female" }, { value: "T", text: "Transgender" }] },
        { fieldId: "ddlCategory", label: "Category", tabName: "tbpnlStudentBasic", options: [{ value: "SC", text: "SC" }, { value: "ST", text: "ST" }, { value: "SEBC", text: "SEBC" }, { value: "OBC", text: "OBC" }, { value: "GEN", text: "GEN" }, { value: "EWS", text: "EWS" }] },
        { fieldId: "ddlCaste", label: "Caste", tabName: "tbpnlStudentBasic", options: [{ value: "SC", text: "SC (Scheduled Caste)" }, { value: "ST", text: "ST (Scheduled Tribe)" }, { value: "SEBC", text: "SEBC / OBC" }, { value: "GENERAL", text: "GENERAL" }] },
        { fieldId: "ddlHosteller", label: "Hostel Type", tabName: "tbpnlFamilyDetails", options: [{ value: "0", text: "Not Applicable" }, { value: "1", text: "Government Hostel" }, { value: "2", text: "Private Hostel" }, { value: "3", text: "Grant-in-Aid Hostel" }, { value: "4", text: "Ashram Shala" }] },
        { fieldId: "ddlBankName", label: "Bank Name", tabName: "tbpnlBankDetails", options: [
          { value: "SBIN", text: "STATE BANK OF INDIA" }, { value: "BARB", text: "BANK OF BARODA" }, { value: "BKID", text: "BANK OF INDIA" },
          { value: "PUNB", text: "PUNJAB NATIONAL BANK" }, { value: "CNRB", text: "CANARA BANK" }, { value: "UBIN", text: "UNION BANK OF INDIA" },
          { value: "CBIN", text: "CENTRAL BANK OF INDIA" }, { value: "HDFC", text: "HDFC BANK" }, { value: "ICIC", text: "ICICI BANK" },
          { value: "UTIB", text: "AXIS BANK" }, { value: "IPOS", text: "INDIA POST PAYMENTS BANK" },
          { value: "BARB0BGGBXX", text: "BARODA GUJARAT GRAMIN BANK" }, { value: "SBIN0RRDCGB", text: "SAURASHTRA GRAMIN BANK" }
        ] }
      ]
    },
    ss_gujarat: {
      portalId: "ss_gujarat",
      selects: [
        { fieldId: "ctl00_ContentPlaceHolder1_ddlGender", label: "Gender", tabName: "Tab1", options: [{ value: "Male", text: "Male" }, { value: "Female", text: "Female" }, { value: "Transgender", text: "Transgender" }] },
        { fieldId: "ctl00_ContentPlaceHolder1_ddlCategory", label: "Category", tabName: "Tab1", options: [{ value: "GEN", text: "GEN" }, { value: "SC", text: "SC" }, { value: "ST", text: "ST" }, { value: "OBC", text: "OBC" }, { value: "SEBC", text: "SEBC" }] }
      ]
    },
    udise: {
      portalId: "udise",
      selects: [
        { fieldId: "gender", label: "Gender", tabName: "Main", options: [{ value: "1", text: "Boy / Male" }, { value: "2", text: "Girl / Female" }, { value: "3", text: "Transgender" }] },
        { fieldId: "socialCategory", label: "Social Category", tabName: "Main", options: [{ value: "1", text: "General" }, { value: "2", text: "SC" }, { value: "3", text: "ST" }, { value: "4", text: "OBC" }] }
      ]
    }
  };
}

function getPortalDropdowns() {
  try {
    var byPortal = getDefaultPortalDropdowns();
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("PORTAL_DROPDOWNS");
    if (!sh || sh.getLastRow() < 2) {
      return JSON.stringify({ success: true, source: "preseed", data: byPortal });
    }
    var vals = sh.getDataRange().getValues();
    for (var i = 1; i < vals.length; i++) {
      var pid = String(vals[i][0] || "").trim();
      if (!pid) continue;
      if (!byPortal[pid] || vals[i][7]) {
        if (!byPortal[pid]) byPortal[pid] = { portalId: pid, selects: [] };
      }
      var opts = [];
      try { opts = JSON.parse(vals[i][6] || "[]"); } catch (e) {}
      byPortal[pid].selects.push({
        fieldId: vals[i][1],
        label: vals[i][2],
        tabName: vals[i][3],
        options: opts
      });
    }
    return JSON.stringify({ success: true, source: "sheet+preseed", data: byPortal });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function upsertGsspExtraSheet_(ss, sheetName, headers, rows, timestamp) {
  if (!rows || rows.length === 0) return { sheet: sheetName, inserted: 0, updated: 0 };
  var colCount = Math.max(headers.length, rows[0].length) + 1;
  var fullHeaders = headers.slice();
  while (fullHeaders.length < colCount - 1) fullHeaders.push("COL_" + (fullHeaders.length + 1));
  fullHeaders.push("LAST_SYNC");

  var sh = ss.getSheetByName(sheetName);
  if (!sh) {
    sh = ss.insertSheet(sheetName);
    sh.getRange(1, 1, 1, fullHeaders.length).setValues([fullHeaders])
      .setFontWeight("bold").setBackground("#1e293b").setFontColor("#ffffff");
    sh.setFrozenRows(1);
  }

  var existing = sh.getDataRange().getValues();
  if (existing[0].length < fullHeaders.length) {
    for (var r = 0; r < existing.length; r++) {
      while (existing[r].length < fullHeaders.length) existing[r].push("");
    }
    existing[0] = fullHeaders;
  }

  var keyMap = {};
  var makeKey = function (arr) {
    var k0 = String(arr[0] || "").trim();
    var k1 = String(arr[1] || "").trim();
    return (k0 + "|" + k1).toLowerCase();
  };
  for (var i = 1; i < existing.length; i++) {
    var ek = makeKey(existing[i]);
    if (ek !== "|") keyMap[ek] = i;
  }

  var updated = 0, inserted = 0, dirty = false;
  var toAppend = [];

  rows.forEach(function (row) {
    var padded = row.slice();
    while (padded.length < fullHeaders.length - 1) padded.push("");
    padded.push(timestamp);
    var k = makeKey(padded);
    if (keyMap.hasOwnProperty(k)) {
      var idx = keyMap[k];
      var changed = false;
      for (var c = 0; c < fullHeaders.length - 1; c++) {
        if (String(padded[c]) !== "" && String(existing[idx][c]) !== String(padded[c])) {
          changed = true;
          break;
        }
      }
      if (changed) {
        for (var c2 = 0; c2 < fullHeaders.length - 1; c2++) {
          if (String(padded[c2]) !== "") existing[idx][c2] = padded[c2];
        }
        existing[idx][fullHeaders.length - 1] = timestamp;
        updated++;
        dirty = true;
      }
    } else {
      toAppend.push(padded);
      inserted++;
    }
  });

  if (dirty && existing.length > 1) {
    sh.getRange(1, 1, existing.length, fullHeaders.length).setValues(existing);
  }
  if (toAppend.length > 0) {
    sh.getRange(existing.length + 1, 1, toAppend.length, fullHeaders.length).setValues(toAppend);
  }
  return { sheet: sheetName, inserted: inserted, updated: updated };
}

function saveGsspExtras(extrasObj) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd-MM-yyyy HH:mm:ss");
    var sheetMap = {
      dashboardCards: "GSSP_Dashboard",
      pfmsDetails: "GSSP_PFMS_Details",
      billUtr: "GSSP_Bill_UTR",
      invalidBank: "GSSP_Invalid_Bank",
      proposals: "GSSP_Proposals",
      schemeRegister: "GSSP_Scheme_Register",
      cycleProposals: "GSSP_Cycle_Proposals",
      ssaMasterExtra: "SSA_Master_Extra",
      ssaCwsnReport: "SSA_CWSN_Report",
      udiseMasterExtra: "UDISE_Master_Extra"
    };
    var summary = [];
    Object.keys(sheetMap).forEach(function (k) {
      var item = extrasObj && extrasObj[k];
      if (!item) return;
      var rows = item.rows || [];
      var headers = item.headers || [];
      if (k === "dashboardCards" && Array.isArray(item.cards) && item.cards.length > 0) {
        headers = ["Section", "Metric", "Value"];
        rows = [];
        item.cards.forEach(function (card) {
          (card.metrics || []).forEach(function (m) {
            rows.push([card.heading || "Summary", m.label || m.id || "", m.value || ""]);
          });
        });
      }
      if (rows.length > 0) {
        summary.push(upsertGsspExtraSheet_(ss, sheetMap[k], headers, rows, timestamp));
      }
    });
    return JSON.stringify({ success: true, summary: summary });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}

function getGsspExtras() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var names = ["GSSP_Dashboard", "GSSP_PFMS_Details", "GSSP_Bill_UTR", "GSSP_Invalid_Bank", "GSSP_Proposals", "GSSP_Scheme_Register", "GSSP_Cycle_Proposals", "SSA_Master_Extra", "SSA_CWSN_Report", "UDISE_Master_Extra"];
    var out = {};
    names.forEach(function (n) {
      var sh = ss.getSheetByName(n);
      if (sh && sh.getLastRow() > 1) {
        var vals = sh.getDataRange().getValues();
        out[n] = { headers: vals[0], rows: vals.slice(1) };
      }
    });
    return JSON.stringify({ success: true, data: out });
  } catch (e) {
    return JSON.stringify({ success: false, msg: e.toString() });
  }
}
