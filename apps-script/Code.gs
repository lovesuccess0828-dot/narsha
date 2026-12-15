// 나르샤 통합 접수: 홈페이지 신청서가 이 시트에 한 줄씩 쌓입니다.
// 알림 메일 주소는 공개 저장소에 적지 않습니다.
// Apps Script > 프로젝트 설정 > 스크립트 속성에 NOTIFY_EMAIL 로 넣어 주세요.
const HEAD = ['접수 시각','종류','아이 이름','학년','보호자 연락처','자세한 내용','확인'];
const MAIN = ['종류','아이 이름','학년','보호자 연락처','시각','접수번호','website'];
const DETAIL_COL = 6, CHECK_COL = 7;

function safe(v, max){ v = String(v == null ? '' : v).slice(0, max || 1000); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function reply(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// 접수번호가 적힌 줄 번호. 없으면 0.
function rowOf(sh, id){
  const n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  const hit = sh.getRange(2, DETAIL_COL, n, 1).createTextFinder('접수번호: ' + id).findNext();
  return hit ? hit.getRow() : 0;
}

function doPost(e){
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return reply({result:'failed', reason:'bad_request'}); }
  if (!d || typeof d !== 'object') return reply({result:'failed', reason:'bad_request'});
  const id = String(d['접수번호'] || '');
  if (d.website) return reply({result:'failed', reason:'rejected', id: id}); // 스팸 막기
  if (!/^N[0-9a-f]{24}$/.test(id)) return legacy(d);
  if (!d['종류'] || !d['보호자 연락처']) return reply({result:'failed', reason:'invalid', id: id});

  const r = save(d, id);
  if (r.result === 'saved' && !r.duplicate) notify(d);
  return reply(r);
}

// 시트에 적고, 그 줄을 다시 찾아 확인한 다음에만 saved.
function save(d, id){
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return {result:'failed', reason:'busy', id: id};
  let tried = false;
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sh.getLastRow() === 0){ sh.appendRow(HEAD); sh.getRange(1,1,1,HEAD.length).setFontWeight('bold').setBackground('#EEF5F2'); sh.setFrozenRows(1); }
    if (rowOf(sh, id)) return {result:'saved', id: id, duplicate: true};
    tried = true;
    sh.appendRow([new Date(), safe(d['종류']), safe(d['아이 이름']), safe(d['학년']), safe(d['보호자 연락처']), safe('접수번호: ' + id + '\n' + details(d), 10000), false]);
    SpreadsheetApp.flush();
    const row = rowOf(sh, id);
    if (!row) return {result:'unknown', id: id};
    try { sh.getRange(row, CHECK_COL).insertCheckboxes(); } catch (err) { console.error(err); } // 체크 칸은 저장 여부와 상관없음
    return {result:'saved', id: id};
  } catch (err) {
    console.error(err);
    return {result: tried ? 'unknown' : 'failed', reason:'error', id: id};
  } finally { lock.releaseLock(); }
}

function details(d){ return Object.keys(d).filter(k => MAIN.indexOf(k) < 0 && d[k]).map(k => k + ': ' + d[k]).join('\n'); }

// 접수번호가 없는 옛 홈페이지 화면(브라우저에 남아 있던 것)에서 온 신청. 예전처럼 적고 'ok'라고 답합니다.
function legacy(d){
  const id = 'N' + Utilities.getUuid().replace(/-/g, '').slice(0, 24);
  const r = save(d, id);
  if (r.result !== 'saved') return reply(r);
  notify(d);
  return ContentService.createTextOutput('ok');
}

// 새 신청 알림 메일. 실패해도 접수에는 영향이 없습니다.
function notify(d){
  try {
    const to = PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL');
    if (!to) return;
    const v = k => d[k] || '';
    MailApp.sendEmail(to, '[나르샤 새 신청] ' + v('종류') + ' - ' + v('아이 이름'),
      '새 신청이 들어왔어요.\n\n종류: ' + v('종류') + '\n아이 이름: ' + v('아이 이름') + '\n학년: ' + v('학년') + '\n보호자 연락처: ' + v('보호자 연락처') +
      '\n\n' + details(d) + '\n\n접수 표 보기: ' + SpreadsheetApp.getActiveSpreadsheet().getUrl());
  } catch (err) { console.error(err); }
}

function doGet(){ return ContentService.createTextOutput('나르샤 통합 접수 받는 곳'); }
