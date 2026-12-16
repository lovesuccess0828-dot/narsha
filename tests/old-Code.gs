// 2026-12-15 현재 운영 중인 버전 2의 저장 흐름(알림 메일 주소만 뺌). 새 화면이 옛 서버와도 맞는지 시험할 때만 씁니다.
const HEAD = ['접수 시각','종류','아이 이름','학년','보호자 연락처','자세한 내용','확인'];
const MAIN = ['종류','아이 이름','학년','보호자 연락처','시각'];
function safe(v){ v = String(v == null ? '' : v).slice(0, 1000); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function doPost(e){
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try{
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sh.getLastRow() === 0){ sh.appendRow(HEAD); sh.getRange(1,1,1,HEAD.length).setFontWeight('bold').setBackground('#EEF5F2'); sh.setFrozenRows(1); }
    const d = JSON.parse(e.postData.contents || '{}');
    if (d.website) return ContentService.createTextOutput('ok');
    const extra = Object.keys(d).filter(k => MAIN.indexOf(k) < 0 && k !== 'website' && d[k]).map(k => k + ': ' + d[k]).join('\n');
    sh.appendRow([new Date(), safe(d['종류']), safe(d['아이 이름']), safe(d['학년']), safe(d['보호자 연락처']), safe(extra), false]);
    sh.getRange(sh.getLastRow(), 7).insertCheckboxes();
    return ContentService.createTextOutput('ok');
  } finally { lock.releaseLock(); }
}
