// 시험용 서버. 저장소의 apps-script/Code.gs를 가짜 시트로 그대로 실행합니다.
// 운영 주소로는 아무것도 보내지 않습니다: 화면의 SEND_URL을 이 서버 주소로 바꿔서 내보냅니다.
// 실행: node tests/fake-server.js  →  http://localhost:8770/  (시트 보기 /sheet, 상황 바꾸기 /mode?m=...)
//  상황: ok | old(운영 중인 옛 서버) | fail(시트 쓰기 오류) | busy(잠금 실패) | vanish(적었는데 안 보임)
//        drop(받기 전에 끊김) | drop-after-save(저장 뒤 답이 끊김) | html(구글 오류 화면) | hang(답 없음)
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');

function makeScript(file, state) {
  const sh = {
    getLastRow: () => state.rows.length,
    setFrozenRows() {},
    appendRow(r) {
      if (state.mode === 'fail') throw new Error('가짜 시트 쓰기 오류');
      if (state.mode !== 'vanish') state.rows.push(r.slice());
    },
    getRange(row, col, n) {
      const self = {
        setFontWeight: () => self, setBackground: () => self,
        insertCheckboxes() { if (state.mode === 'checkbox-fail') throw new Error('가짜 체크 칸 오류'); },
        createTextFinder: text => ({ findNext() {
          for (let i = row; i < row + n; i++) if (String(state.rows[i - 1][col - 1]).includes(text)) return { getRow: () => i };
          return null;
        } }),
      };
      return self;
    },
  };
  const ctx = {
    console: { error() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => state.mode !== 'busy', waitLock() { if (state.mode === 'busy') throw new Error('잠금'); }, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheets: () => [sh], getUrl: () => 'test-sheet' }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => state.notify || null }) },
    MailApp: { sendEmail(...a) { if (state.mode === 'mail-fail') throw new Error('가짜 메일 오류'); state.mails.push(a); } },
    Utilities: { getUuid: () => require('crypto').randomUUID() },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx);
  return body => ctx.doPost({ postData: { contents: body } }).text;
}

function start(port) {
  const state = { mode: 'ok', rows: [], mails: [], posts: 0, notify: 'test@example.com' };
  const now = makeScript('apps-script/Code.gs', state), old = makeScript('tests/old-Code.gs', state);
  const cors = { 'Access-Control-Allow-Origin': '*' };
  const replies = new Map();
  let api;
  // 신청 받는 곳: 화면과 다른 주소(포트). 구글처럼 302로 답이 있는 곳에 보냅니다.
  const apiServer = http.createServer((q, s) => {
    if (q.method === 'GET') { const t = replies.get(q.url); s.writeHead(t == null ? 404 : 200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8' }); return s.end(t || ''); }
    if (q.method !== 'POST') { s.writeHead(405); return s.end(); }
    let body = '';
    q.on('data', c => body += c).on('end', () => {
      state.posts++;
      const m = state.mode;
      if (m === 'drop') return q.socket.destroy();
      if (m === 'hang') return;
      if (m === 'html') { s.writeHead(200, { 'Content-Type': 'text/html' }); return s.end('<html>오류</html>'); } // CORS 허용 없음
      let text;
      try { text = (m.startsWith('old') ? old : now)(body); } catch (e) { s.writeHead(200, { 'Content-Type': 'text/html' }); return s.end('<html>오류</html>'); }
      if (m.endsWith('drop-after-save')) return q.socket.destroy();
      const key = '/echo' + state.posts; replies.set(key, text);
      s.writeHead(302, { ...cors, Location: api + key }); s.end();
    });
  });
  const web = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x');
    const send = (t, b) => { s.writeHead(200, { 'Content-Type': t + '; charset=utf-8', 'Cache-Control': 'no-store' }); s.end(b); };
    if (u.pathname === '/mode') { state.mode = u.searchParams.get('m'); return send('text/plain', state.mode); }
    if (u.pathname === '/reset') { state.rows.length = 0; state.mails.length = 0; state.posts = 0; return send('text/plain', 'ok'); }
    if (u.pathname === '/sheet') return send('application/json', JSON.stringify({ posts: state.posts, mails: state.mails.length, rows: state.rows }));
    const file = path.join(ROOT, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { s.writeHead(404); return s.end(); }
    if (!file.endsWith('.html')) { s.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream' }); return s.end(fs.readFileSync(file)); }
    const html = fs.readFileSync(file, 'utf8').replace(/https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/g, api + '/exec');
    if (html.includes('script.google.com')) { s.writeHead(500); return s.end('운영 주소가 남아 있어 시험을 멈춥니다.'); }
    send('text/html', html);
  });
  return new Promise(done => apiServer.listen(port ? port + 1 : 0, () => {
    api = 'http://localhost:' + apiServer.address().port;
    web.listen(port || 0, () => done({ state, api: api + '/exec', web: 'http://localhost:' + web.address().port, close() { for (const x of [web, apiServer]) { x.closeAllConnections(); x.close(); } } }));
  }));
}

module.exports = { start };
if (require.main === module) start(8770).then(x => console.log('시험 화면 ' + x.web));
