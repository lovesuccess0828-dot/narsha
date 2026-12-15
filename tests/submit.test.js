// 실행: node --test tests/submit.test.js   (가짜 데이터만 씁니다. 운영 주소로 보내지 않습니다.)
const test = require('node:test'), assert = require('node:assert/strict');
const { start } = require('./fake-server');
require('../submit.js');

const data = (o) => ({ 종류: '홈페이지 상담 신청', 학년: '초등 1~2학년', '궁금한 내용': '태권도', '보호자 연락처': '010-0000-0000', 시각: '2026-12-15 12:00', 시험: Math.random().toString(36), ...o });
const applied = s => s.state.rows.slice(1);
const each = (name, fn) => test(name, async () => { const s = await start(); try { await fn(s); } finally { s.close(); } });

each('저장 성공: saved이고 시트에 한 줄', async s => {
  assert.equal(await narshaSubmit(s.api, data()), 'saved');
  assert.equal(applied(s).length, 1);
  assert.equal(applied(s)[0][1], '홈페이지 상담 신청');
  assert.equal(applied(s)[0][4], '010-0000-0000');
  assert.match(applied(s)[0][5], /^접수번호: N[0-9a-f]{24}\n궁금한 내용: 태권도/);
  assert.equal(s.state.mails.length, 1);
});
each('특강 신청은 종류가 특강으로 적힘', async s => {
  assert.equal(await narshaSubmit(s.api, data({ 종류: '겨울·봄방학 특강 신청', '아이 이름': '시험아이' })), 'saved');
  assert.equal(applied(s)[0][1], '겨울·봄방학 특강 신청');
});
each('지금 운영 중인 옛 서버와도 맞음', async s => {
  s.state.mode = 'old';
  assert.equal(await narshaSubmit(s.api, data()), 'saved');
  assert.equal(applied(s).length, 1);
});
each('옛 서버에서 시트 오류: 성공 아님, 줄 없음', async s => {
  s.state.rows.push(['머리글']); s.state.mode = 'fail';
  const r = await narshaSubmit(s.api, data());
  assert.notEqual(r, 'saved'); assert.equal(applied(s).length, 0);
});
for (const [mode, want] of [['busy', 'failed'], ['fail', 'failed'], ['vanish', 'unknown'], ['drop', 'unknown'], ['html', 'unknown'], ['hang', 'unknown']])
  each(`${mode}: ${want}, 시트에 줄 없음`, async s => {
    s.state.mode = mode;
    assert.equal(await narshaSubmit(s.api, data(), 400), want);
    assert.equal(applied(s).length, 0);
  });
each('저장 뒤 답이 끊기면 unknown, 다시 보내도 한 줄', async s => {
  const d = data(); s.state.mode = 'drop-after-save';
  assert.equal(await narshaSubmit(s.api, d), 'unknown');
  assert.equal(applied(s).length, 1);
  s.state.mode = 'ok';
  assert.equal(await narshaSubmit(s.api, { ...d, 시각: '2026-12-15 12:01' }), 'saved');
  assert.equal(applied(s).length, 1);
});
each('저장됐을 수도 있는 신청을 다시 보내다 busy가 오면 failed가 아니라 unknown', async s => {
  const d = data(); s.state.mode = 'drop-after-save'; await narshaSubmit(s.api, d);
  s.state.mode = 'busy'; assert.equal(await narshaSubmit(s.api, d), 'unknown');
});
each('머리글이 있는 시트에서 쓰기 오류: 성공 아님, 줄 없음', async s => {
  s.state.rows.push(['머리글']); s.state.mode = 'fail';
  assert.equal(await narshaSubmit(s.api, data()), 'unknown'); assert.equal(applied(s).length, 0);
});
each('옛 서버의 한계: 저장 뒤 답이 끊기고 다시 보내면 두 줄이 됨(새 Code.gs가 필요한 까닭)', async s => {
  const d = data(); s.state.mode = 'old-drop-after-save'; assert.equal(await narshaSubmit(s.api, d), 'unknown');
  s.state.mode = 'old'; assert.equal(await narshaSubmit(s.api, d), 'saved');
  assert.equal(applied(s).length, 2);
});
each('내용을 고쳐 보내면 새 줄', async s => {
  const d = data();
  await narshaSubmit(s.api, d); await narshaSubmit(s.api, { ...d, '보호자 연락처': '010-0000-0001' });
  assert.equal(applied(s).length, 2);
});
each('체크 칸·메일 오류는 접수에 영향 없음', async s => {
  for (const m of ['checkbox-fail', 'mail-fail']) { s.state.mode = m; assert.equal(await narshaSubmit(s.api, data()), 'saved'); }
  assert.equal(applied(s).length, 2);
});
each('아주 긴 내용도 잘리지 않고 저장됨', async s => {
  assert.equal(await narshaSubmit(s.api, data({ '문의 내용': '가'.repeat(3000) + '끝' })), 'saved');
  assert.match(applied(s)[0][5], /가끝/);
});
each('접수번호 없는 옛 화면(no-cors)의 신청도 저장', async s => {
  const r = await fetch(s.api, { method: 'POST', body: JSON.stringify(data()) });
  assert.equal(await r.text(), 'ok'); assert.equal(applied(s).length, 1);
});
each('망가진 내용·빈 신청은 저장하지 않음', async s => {
  const r = await fetch(s.api, { method: 'POST', body: '{' });
  assert.equal((await r.json()).result, 'failed');
  assert.equal(await narshaSubmit(s.api, { 종류: '' }), 'failed');
  assert.equal(applied(s).length, 0);
});
