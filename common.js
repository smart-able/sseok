// 카톡·인스타 같은 앱 안의 브라우저로 열리면 폰의 기본 브라우저로 다시 연다
// (앱 안 브라우저는 카메라·흔들기·소리가 잘 안 돼요)
(() => {
  const ua = navigator.userAgent || '';
  const url = location.href;
  const android = /Android/i.test(ua), ios = /iPhone|iPad|iPod/i.test(ua);
  // 넘기기는 한 번만: 넘긴 뒤 같은 페이지로 되돌아오면(넘길 브라우저가 없거나, 그 앱이 곧 기본 브라우저일 때)
  // 또 넘기면 열렸다 닫혔다 깜박이며 끝없이 반복돼요. 최근에 시도했으면 안내만 띄움
  const KEY = 'sseok.escape';
  let tried = /[?&]inapp=1/.test(url);
  try { tried = tried || Date.now() - (+localStorage.getItem(KEY) || 0) < 60000; } catch (e) {}
  const mark = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {} };
  if (/KAKAOTALK/i.test(ua) && tried) return guide();
  if (/KAKAOTALK/i.test(ua)) { mark(); location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url); return guide(); }
  if (/\bLine\//i.test(ua)) {
    if (!/[?&]openExternalBrowser=1/.test(url)) {
      const u = new URL(url); u.searchParams.set('openExternalBrowser', '1'); location.replace(u.toString());
    }
    return;
  }
  // 알려진 앱 안 브라우저만 (일반 웹뷰 기반 브라우저는 그대로 둠: 그게 기본 브라우저면 자기 자신으로 계속 넘겨져요)
  const inApp = /Instagram|FBAN|FBAV|NAVER\(inapp|DaumApps|BAND\/|everytimeApp|Whale\/.*inapp/i.test(ua);
  if (!inApp) return;
  if (tried) return guide();
  if (android) {
    mark();
    const u = new URL(url), back = new URL(url); back.searchParams.set('inapp', '1');
    location.href = 'intent://' + u.host + u.pathname + u.search + u.hash + '#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=' + encodeURIComponent(back.toString()) + ';end';
    return guide();
  }
  if (ios) guide();

  function guide() {
    try { if (sessionStorage.getItem('sseok.stay')) return; } catch (e) {}
    const show = () => {
      if (document.getElementById('inapp')) return;
      const d = document.createElement('div');
      d.id = 'inapp';
      d.style.cssText = 'position:fixed;inset:0;z-index:99;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(11,31,27,.94);font-family:"Noto Sans KR",sans-serif;word-break:keep-all';
      d.innerHTML = '<div style="max-width:340px;background:#F5EEDC;color:#1A1A1A;padding:24px 20px;box-shadow:6px 6px 0 #C8102E;border-radius:2px">'
        + '<b style="display:block;font-size:26px;font-weight:900;letter-spacing:-0.03em">기본 브라우저로 열어요</b>'
        + '<p style="margin:12px 0 0;font-size:15px;line-height:1.6">앱 안에서는 카메라와 흔들기가 잘 안 돼요. 화면 구석의 <b>⋯</b> 또는 <b>공유</b> 버튼을 누르고 <b>' + (ios ? 'Safari로 열기' : '다른 브라우저로 열기') + '</b>를 골라요.</p>'
        + '<button id="inappCopy" style="width:100%;height:52px;margin-top:16px;border:0;border-radius:2px;background:#1A1A1A;color:#F2C230;font:900 16px \'Noto Sans KR\',sans-serif;box-shadow:4px 4px 0 #C8102E">주소 복사하기</button>'
        + '<button id="inappClose" style="width:100%;height:42px;margin-top:8px;border:0;background:none;color:#1A1A1A;font:700 14px \'Noto Sans KR\',sans-serif;text-decoration:underline">그냥 여기서 할래요</button></div>';
      document.body.appendChild(d);
      document.getElementById('inappCopy').onclick = async () => {
        try { await navigator.clipboard.writeText(url); document.getElementById('inappCopy').textContent = '복사했어요. 브라우저에 붙여넣어요'; }
        catch (e) { prompt('이 주소를 복사해요', url); }
      };
      document.getElementById('inappClose').onclick = () => { d.remove(); try { sessionStorage.setItem('sseok.stay', '1'); } catch (e) {} };
    };
    // 바로 넘어가면 안내가 필요 없으니 잠깐 기다렸다가 띄움
    setTimeout(() => { if (document.visibilityState === 'visible') (document.body ? show() : addEventListener('DOMContentLoaded', show)); }, 1200);
  }
})();

// 여러 놀이가 같이 쓰는 것: 소리, 진동, 호통 글자, 알림, 오늘 액땜 횟수
window.S = (() => {
  let ac;
  function audio() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
    } catch (e) {}
    return ac;
  }
  // 잡음 한 번 (철퍽, 와장창, 쏴아)
  function noise(dur, freq, type, gain, delay = 0) {
    const a = audio(); if (!a) return;
    const len = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const s = a.createBufferSource(); s.buffer = buf;
    const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = a.createGain(); g.gain.value = gain;
    s.connect(f).connect(g).connect(a.destination); s.start(a.currentTime + delay);
  }
  // 맑은 음 한 번 (땡, 짤랑)
  function ping(freq, delay = 0, dur = .3, type = 'triangle', gain = .25) {
    const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, a.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(.001, a.currentTime + delay + dur);
    o.connect(g).connect(a.destination); o.start(a.currentTime + delay); o.stop(a.currentTime + delay + dur);
  }
  const vib = (ms) => { if (navigator.vibrate) navigator.vibrate(ms); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  function shout(parent, x, y, text) {
    const s = document.createElement('div');
    s.className = 'shout'; s.textContent = text;
    s.style.left = x + 'px'; s.style.top = y + 'px';
    parent.appendChild(s); setTimeout(() => s.remove(), 950);
  }
  function toast(msg, ms = 3000) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; (document.querySelector('.app') || document.body).appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
  }

  // 오늘 액땜 횟수 (날짜가 바뀌면 0부터). 폰 안에만 저장.
  const KEY = 'sseok.today';
  const dayKey = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  function read() { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.d === dayKey()) return v; } catch (e) {} return { d: dayKey(), n: 0, hung: false }; }
  function write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
  function today() { return read().n; }
  function aek() { const v = read(); v.n++; write(v); return v.n; }
  function hung(set) { const v = read(); if (set !== undefined) { v.hung = set; write(v); } return v.hung; }

  const pad = (n) => String(n).padStart(3, '0');
  return { audio, noise, ping, vib, rnd, pick, shout, toast, today, aek, hung, pad };
})();
