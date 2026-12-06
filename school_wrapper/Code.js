function onOpen() { SmartSchoolLib.buildMenu(); }
function initLibraryTabs() { SmartSchoolLib.initTabs(); }
function openPortalDialog() { SmartSchoolLib.openPortalDialog(); }

function doGet(e) { return SmartSchoolLib.handleGet(e); }
function doPost(e) { return SmartSchoolLib.handlePost(e); }

function callLib(fnName, args) { return SmartSchoolLib.dispatch(fnName, args || []); }

function getSchoolConfig() { return SmartSchoolLib.getSchoolConfig(); }
function saveSchoolConfig(cfg) { return SmartSchoolLib.saveSchoolConfig(cfg); }
function verifyRolePin(role, grade, pin) { return SmartSchoolLib.verifyRolePin(role, grade, pin); }
function getLiveDashboardData() { return SmartSchoolLib.getLiveDashboardData(); }
function updateSingleStudentData(data) { return SmartSchoolLib.updateSingleStudentData(data); }
function saveFromPortal(students, portalId) { return SmartSchoolLib.upsertStudentsByClass(students, portalId); }
