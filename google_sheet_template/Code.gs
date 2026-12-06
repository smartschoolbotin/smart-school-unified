/**
 * Smart School Unified Bot - Google Apps Script Web App Template
 * Paste this into Extensions -> Apps Script inside your School Google Sheet,
 * then Deploy -> New Deployment -> Web app (Execute as: Me, Who has access: Anyone).
 */

const SHEET_NAME = 'Master_Students';
const HEADERS = [
  'PEN', 'SSA_Code', 'GR_No', 'Student_Name', 'Father_Name', 'Mother_Name',
  'DOB', 'Gender', 'Class', 'Caste', 'Aadhaar_No', 'Aadhaar_Status',
  'APAAR_Status', 'Mobile', 'Bank_Account', 'IFSC', 'Bank_Holder',
  'PFMS_Status', 'Source_Portal', 'Updated_At'
];

function getOrCreateMasterSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'get_students';
  const sheet = getOrCreateMasterSheet();

  if (action === 'get_students') {
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) {
      return ContentService.createTextOutput(JSON.stringify({ success: true, data: [] }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const data = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      data.push({
        pen: String(r[0] || ''),
        ssaCode: String(r[1] || '').replace(/^'/, ''),
        grNo: String(r[2] || ''),
        name: String(r[3] || ''),
        fatherName: String(r[4] || ''),
        motherName: String(r[5] || ''),
        dob: String(r[6] || ''),
        gender: String(r[7] || ''),
        stdClass: String(r[8] || ''),
        caste: String(r[9] || ''),
        aadharNo: String(r[10] || ''),
        aadharStatus: String(r[11] || ''),
        apaarStatus: String(r[12] || ''),
        mobile: String(r[13] || ''),
        bankAcc: String(r[14] || '').replace(/^'/, ''),
        bankIfsc: String(r[15] || ''),
        bankHolder: String(r[16] || ''),
        pfmsStatus: String(r[17] || '')
      });
    }
    return ContentService.createTextOutput(JSON.stringify({ success: true, data }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService.createTextOutput(JSON.stringify({ success: true, msg: 'Unified Sheet API Active' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  const students = Array.isArray(body.data) ? body.data : [];
  const sheet = getOrCreateMasterSheet();
  const existing = sheet.getDataRange().getValues();

  const rowMap = new Map();
  for (let i = 1; i < existing.length; i++) {
    const pen = String(existing[i][0] || '').trim();
    const ssa = String(existing[i][1] || '').replace(/^'/, '').trim();
    if (pen) rowMap.set(`P:${pen}`, i + 1);
    if (ssa) rowMap.set(`S:${ssa}`, i + 1);
  }

  let inserted = 0;
  let updated = 0;

  for (const s of students) {
    const pen = String(s.pen || '').trim();
    const ssa = String(s.ssaCode || '').replace(/^'/, '').trim();
    const rowIdx = (pen && rowMap.get(`P:${pen}`)) || (ssa && rowMap.get(`S:${ssa}`));

    const rowValues = [
      pen ? `'${pen}` : '',
      ssa ? `'${ssa}` : '',
      s.grNo || '',
      s.name || '',
      s.fatherName || '',
      s.motherName || '',
      s.dob || '',
      s.gender || '',
      s.stdClass || '',
      s.caste || '',
      s.aadharNo ? `'${s.aadharNo}` : '',
      s.aadharStatus || '',
      s.apaarStatus || '',
      s.mobile || '',
      s.bankAcc ? `'${s.bankAcc}` : '',
      s.bankIfsc || '',
      s.bankHolder || '',
      s.pfmsStatus || '',
      s.sourcePortal || body.portalId || '',
      new Date().toISOString()
    ];

    if (rowIdx) {
      sheet.getRange(rowIdx, 1, 1, HEADERS.length).setValues([rowValues]);
      updated++;
    } else {
      sheet.appendRow(rowValues);
      inserted++;
    }
  }

  return ContentService.createTextOutput(JSON.stringify({ success: true, inserted, updated }))
    .setMimeType(ContentService.MimeType.JSON);
}
