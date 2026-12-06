/**
 * =====================================================================
 * SMART SCHOOL UNIFIED - ZERO-TOUCH THIN SCHOOL WRAPPER
 * Put ONLY this file in each School's Google Sheet (Extensions -> Apps Script).
 * `callLib` routes all future Library functions without ever editing this file again!
 * =====================================================================
 */

function onOpen() { SmartSchoolLib.buildMenu(); }
function initLibraryTabs() { SmartSchoolLib.initTabs(); }
function openPortalDialog() { SmartSchoolLib.openPortalDialog(); }

function doGet(e) { return SmartSchoolLib.handleGet(e); }
function doPost(e) { return SmartSchoolLib.handlePost(e); }

// Universal Zero-Touch Proxy (never needs updating for new modules!)
function callLib(fnName, args) { return SmartSchoolLib.dispatch(fnName, args || []); }

// Legacy direct bindings (kept for 100% backward compatibility)
function getSchoolConfig() { return SmartSchoolLib.getSchoolConfig(); }
function saveSchoolConfig(cfg) { return SmartSchoolLib.saveSchoolConfig(cfg); }
function verifyRolePin(role, grade, pin) { return SmartSchoolLib.verifyRolePin(role, grade, pin); }
function getLiveDashboardData() { return SmartSchoolLib.getLiveDashboardData(); }
function updateSingleStudentData(data) { return SmartSchoolLib.updateSingleStudentData(data); }
function saveFromPortal(students, portalId) { return SmartSchoolLib.upsertStudentsByClass(students, portalId); }
