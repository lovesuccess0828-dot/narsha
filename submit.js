// 신청서를 보내고, 시트에 저장됐다는 서버의 답을 받았을 때만 'saved'를 돌려줍니다.
//  saved   : 서버가 저장했다고 답함
//  failed  : 서버가 저장하지 못했다고 답함
//  unknown : 연결 끊김·시간 초과·알 수 없는 답 (저장됐을 수도, 아닐 수도 있음)
(function (root) {
  let lastKey = '', lastId = '', unsure = false; // unsure: 같은 접수번호로 보낸 것 중 결과를 모르는 것이 있음

  function newId() {
    const b = crypto.getRandomValues(new Uint8Array(12));
    return 'N' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  }

  // 같은 내용을 다시 보내면 같은 접수번호를 씁니다. 서버가 두 번 적지 않게 하려는 것입니다.
  function idFor(data) {
    const key = JSON.stringify(Object.assign({}, data, { 시각: '' }));
    if (key !== lastKey) { lastKey = key; lastId = newId(); unsure = false; }
    return lastId;
  }

  function judge(text, id) {
    // 'ok' = 지금 운영 중인 Apps Script의 답. 시트에 줄을 추가한 다음에만 나옵니다.
    if (text.trim() === 'ok') return 'saved';
    let r;
    try { r = JSON.parse(text); } catch (e) { return 'unknown'; }
    if (!r || typeof r !== 'object') return 'unknown';
    if (r.result === 'saved' && r.id === id) return 'saved';
    if (r.result === 'failed') return 'failed';
    return 'unknown';
  }

  async function narshaSubmit(url, data, timeoutMs) {
    const id = idFor(data);
    const r = await send(url, data, id, timeoutMs);
    if (r === 'unknown') unsure = true;
    // 앞서 보낸 것이 저장됐을 수도 있으면 '저장 안 됨'이라고 단정하지 않습니다.
    return r === 'failed' && unsure ? 'unknown' : r;
  }

  async function send(url, data, id, timeoutMs) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs || 30000);
    try {
      // no-cors를 쓰지 않아야 서버의 답을 읽을 수 있습니다. 글자 그대로 보내므로 사전 요청(OPTIONS)은 없습니다.
      const res = await fetch(url, { method: 'POST', body: JSON.stringify(Object.assign({}, data, { 접수번호: id })), signal: ctl.signal });
      if (!res.ok) return 'unknown';
      return judge(await res.text(), id);
    } catch (e) {
      return 'unknown';
    } finally {
      clearTimeout(timer);
    }
  }

  root.narshaSubmit = narshaSubmit;
})(typeof window === 'undefined' ? globalThis : window);
