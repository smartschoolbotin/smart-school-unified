/**
 * Canonical Student & School Data Schema
 * Normalizes records across UDISE+ (PEN), SS Gujarat (18-digit SSA), and Digital Gujarat (GSSP).
 */

export function detectStateFromUdise(udiseCode) {
  const code = String(udiseCode || '').replace(/\D/g, '');
  if (code.length < 2) return { stateCode: '', isGujarat: false, recommendedMode: 'pan_india' };
  const stateCode = code.slice(0, 2);
  const isGujarat = stateCode === '24';
  return {
    stateCode,
    isGujarat,
    recommendedMode: isGujarat ? 'gujarat_3in1' : 'pan_india'
  };
}

export function normalizeStudentRecord(raw = {}, sourcePortal = 'unknown') {
  return {
    pen: String(raw.pen || raw.studentPen || '').trim(),
    ssaCode: String(raw.ssaCode || raw.ssa || raw.uniqueCode || '').replace(/^'/, '').trim(),
    grNo: String(raw.grNo || raw.admissionNo || raw.admnNumber || '').trim(),
    name: String(raw.name || raw.studentName || '').trim(),
    nameGu: String(raw.nameGu || raw.studentNameGu || '').trim(),
    fatherName: String(raw.fatherName || '').trim(),
    motherName: String(raw.motherName || '').trim(),
    dob: String(raw.dob || '').trim(),
    gender: String(raw.gender || '').trim(),
    stdClass: String(raw.stdClass || raw.std || raw.className || '').trim(),
    section: String(raw.section || raw.sectionName || raw.division || '').trim(),
    category: String(raw.category || raw.socCatDesc || raw.socialCategory || '').trim(),
    caste: String(raw.caste || raw.category || '').trim(),
    aadharNo: String(raw.aadharNo || raw.uid || '').trim(),
    aadharName: String(raw.aadharName || raw.nameAsPerAadhaar || '').trim(),
    aadharStatus: String(raw.aadharStatus || '').trim(),
    mbuStatus: String(raw.mbuStatus || raw.mbuDesc || '').trim(),
    apaarId: String(raw.apaarId || raw.apaarNo || '').trim(),
    apaarStatus: String(raw.apaarStatus || '').trim(),
    bpl: String(raw.bpl || raw.bplYn || '').trim(),
    cwsn: String(raw.cwsn || raw.cwsnYn || '').trim(),
    parentsInfo: String(raw.parentsInfo || '').trim(),
    entryStatus: String(raw.entryStatus || raw.entryDone || '').trim(),
    mobile: String(raw.mobile || raw.primaryMobile || '').trim(),
    bankAcc: String(raw.bankAcc || '').replace(/^'/, '').trim(),
    bankIfsc: String(raw.bankIfsc || raw.ifsc || '').trim(),
    bankHolder: String(raw.bankHolder || '').trim(),
    pfmsStatus: String(raw.pfmsStatus || '').trim(),
    workDays: String(raw.workDays || '').trim(),
    presDays: String(raw.presDays || '').trim(),
    prevPerc: String(raw.prevPerc || raw.perc || '').trim(),
    attendanceStatus: String(raw.attendanceStatus || '').trim(),
    marks: raw.marks && typeof raw.marks === 'object' ? raw.marks : null,
    sourcePortal,
    updatedAt: new Date().toISOString()
  };
}

export function findCrossPortalMismatches(records = []) {
  const issues = [];
  for (const r of records) {
    if (!r.pen && !r.ssaCode) {
      issues.push({ name: r.name || 'Unknown', issue: 'Missing both PEN (UDISE+) and SSA Code (Gujarat)' });
    }
    if (r.bankAcc && !r.bankIfsc) {
      issues.push({ name: r.name || r.pen || r.ssaCode, issue: 'Bank Account present but IFSC missing' });
    }
    if (r.pfmsStatus && /reject|fail|invalid/i.test(r.pfmsStatus)) {
      issues.push({ name: r.name || r.ssaCode, issue: `PFMS Alert: ${r.pfmsStatus}` });
    }
  }
  return issues;
}
