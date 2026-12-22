// arXiv HTML 논문 위에서 동작하는 문장 단위 리더 (북마클릿)
// 원문 DOM은 바꾸지 않는다: 문장 = Range, 칠하기 = CSS Custom Highlight API, 컨트롤러 = Shadow DOM
(() => {
  if (window.__pr) { window.__pr.toggle(); return; }
  const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';
  const art = document.querySelector('article.ltx_document');
  if (!art) { alert('arXiv HTML 논문 페이지(arxiv.org/html/…)에서 실행하세요.'); return; }
  if (!(window.CSS && CSS.highlights && window.Highlight && Intl.Segmenter)) {
    alert('이 브라우저는 문장 하이라이트를 지원하지 않습니다. Chrome을 최신 버전으로 업데이트하세요.'); return;
  }

  /* ---------- 저장 ---------- */
  const pid = (() => {
    const m = location.pathname.match(/\/html\/(\d{4}\.\d{4,5})(v\d+)?/);
    if (!m) return location.pathname;
    if (m[2]) return m[1] + m[2];
    const w = (document.getElementById('watermark-tr') || {}).textContent || '';
    const v = w.match(/(\d{4}\.\d{4,5}v\d+)/);
    return v ? v[1] : m[1];
  })();
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('pr:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('pr:' + k, JSON.stringify(v)); } catch {} },
  };
  // scroll: 'edge' = 현재 문장이 읽기 영역을 벗어날 때만 스크롤(종이는 두고 자가 내려가는 방식), 'each' = 매 문장 같은 높이로
  // mode: 'bar' = 하단 컨트롤러, 'gesture' = 화면 제스처 / hand: 컨트롤러 버튼 배치 기준 손
  // cur/lvl: 현재 문장 표시 색과 진하기(0 연하게, 1 보통, 2 진하게)
  const cfg = Object.assign({ dim: false, ruler: false, color: 'y', scroll: 'edge', mode: 'bar', hand: 'left', cur: 'b', lvl: 1, links: 'off', fit: true, autoFull: true }, LS.get('cfg', {}));
  // fit: 화면보다 넓은 수식·표·그림이 페이지 폭을 넓히지 않게 한다(조금 넓으면 축소, 많이 넓으면 그 요소만 가로 스크롤)
  // links: 본문 안 링크(인용·그림·수식·절 번호) — off 글자처럼(기본), preview 미리보기 창, nav 원래대로 이동
  // v2: 자 선 기본값을 끔으로 바꿈. 이전 버전에서 저장된 설정(ruler:true 기본값)도 끔으로 맞춘다.
  if (!(cfg.v >= 2)) { cfg.ruler = false; cfg.v = 2; LS.set('cfg', cfg); }
  const data = Object.assign({ pos: null, hl: {} }, LS.get('doc:' + pid, {}));
  const save = () => LS.set('doc:' + pid, data);
  const saveCfg = () => LS.set('cfg', cfg);
  const title = ((art.querySelector('.ltx_title_document') || {}).textContent || document.title).replace(/\s+/g, ' ').trim();

  /* ---------- 문장 분리 (DOM 변경 없음) ---------- */
  const ATOM = 'math,cite,.ltx_note,img,svg,sup,sub,a,br,.ltx_ref,.ltx_ERROR';
  const ABBR = /\b(?:e\.g|i\.e|et al|etc|cf|vs|resp|approx|incl|viz|Fig|Figs|Eq|Eqs|Eqn|Sec|Secs|Sect|Tab|Tbl|Ref|Refs|App|Appx|Alg|Thm|Lem|Def|Prop|Cor|Ex|No|Nos|Vol|pp|Ch|Dr|Prof|w\.r\.t|i\.i\.d|a\.k\.a)\.$/i;
  const seg = new Intl.Segmenter('en', { granularity: 'sentence' });
  function starts(s) {
    const out = [];
    for (const x of seg.segment(s)) {
      const last = out[out.length - 1], tt = x.segment.trim(), lt = last && last.t.trim();
      if (last && (!tt || ABBR.test(lt) || /\b[A-Z]\.$/.test(lt) || /^[a-z0-9,;:)\]]/.test(tt) || !/[A-Za-z]/.test(tt))) last.t += x.segment;
      else out.push({ a: x.index, t: x.segment });
    }
    return out.filter(p => p.t.trim()).map(p => p.a);
  }
  function splitP(p) {
    const parts = []; let s = '';
    const walk = n => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) { parts.push({ n: c, a: s.length }); s += c.data.replace(/[\r\n\u2028\u2029\u0085]/g, ' '); }
        else if (c.nodeType === 1) {
          if (c.matches(ATOM)) {
            const t = c.matches('math,svg,img') ? 'M0' : c.matches('.ltx_note,br') ? '' : c.textContent.replace(/\s+/g, ' ');
            parts.push({ n: c, a: s.length, atom: 1, len: t.length }); s += t;
          } else walk(c);
        }
      }
    };
    walk(p);
    const st = starts(s);
    if (!st.length) return [];
    st[0] = 0;
    const which = pos => { let k = 0; while (k + 1 < st.length && st[k + 1] <= pos) k++; return k; };
    const sent = st.map(() => ({ b: null, e: null }));
    const put = (k, b, e) => { if (!sent[k].b) sent[k].b = b; sent[k].e = e; };
    for (const pt of parts) {
      if (pt.atom) {
        const n = pt.n;
        put(which(pt.len ? pt.a : Math.max(0, pt.a - 1)), r => r.setStartBefore(n), r => r.setEndAfter(n));
        continue;
      }
      const n = pt.n, d = n.data; let i = 0;
      while (i < d.length) {
        const k = which(pt.a + i);
        const next = k + 1 < st.length ? Math.min(d.length, st[k + 1] - pt.a) : d.length;
        let a = i, b = next;
        while (a < b && /\s/.test(d[a])) a++;
        while (b > a && /\s/.test(d[b - 1])) b--;
        if (b > a) { const A = a, B = b; put(k, r => r.setStart(n, A), r => r.setEnd(n, B)); }
        i = next;
      }
    }
    return sent.filter(x => x.b).map(x => { const r = document.createRange(); x.b(r); x.e(r); return r; });
  }

  const BLOCK = 'figure,.ltx_float,.ltx_table,table.ltx_equation,table.ltx_equationgroup,.ltx_listing';
  const SKIP = '.ltx_bibliography,.ltx_authors,.ltx_note,.ltx_TOC,.ltx_title,nav,.ltx_page_footer';
  const units = [];
  art.querySelectorAll('p.ltx_p,' + BLOCK).forEach((el, n) => {
    if (el.closest(SKIP) || el.parentElement.closest(BLOCK)) return;
    if (el.matches(BLOCK)) { units.push({ el, key: el.id || 'b' + n }); return; }
    splitP(el).forEach((r, k) => units.push({ r, key: (el.id || 'p' + n) + '#' + k }));
  });
  if (!units.length) { alert('이 페이지에서 문장을 찾지 못했습니다.'); return; }
  const nodeOf = u => u.el || u.r.startContainer;
  const heads = [...art.querySelectorAll('h2,h3,h4')].filter(h => !h.closest(SKIP + ',figure') || h.matches('.ltx_title_section,.ltx_title_subsection,.ltx_title_appendix,.ltx_title_subsubsection'));
  units.forEach(u => {
    let h = null;
    for (const x of heads) { if (x.compareDocumentPosition(nodeOf(u)) & Node.DOCUMENT_POSITION_FOLLOWING) h = x; else break; }
    u.h = h ? h.textContent.replace(/\s+/g, ' ').trim() : '';
  });
  const textOf = u => {
    let src;
    if (u.el) { src = u.el.querySelector('figcaption') || null; if (!src) return '[수식·표]'; src = src.cloneNode(true); }
    else { src = document.createElement('div'); src.append(u.r.cloneContents()); }
    src.querySelectorAll('math').forEach(m => m.replaceWith('$' + (m.getAttribute('alttext') || m.textContent) + '$'));
    src.querySelectorAll('.ltx_note_outer,annotation').forEach(x => x.remove());
    return src.textContent.replace(/\s+/g, ' ').replace(/\s+([.,;:])/g, '$1').trim();
  };

  /* ---------- 스타일 ---------- */
  const COLORS = { y: ['노랑', 'rgba(255,212,0,.5)'], g: ['초록', 'rgba(60,210,110,.42)'], p: ['분홍', 'rgba(255,92,170,.38)'] };
  const css = document.createElement('style');
  css.id = 'pr-style';
  css.textContent = `
${Object.entries(COLORS).map(([c, [, v]]) => `::highlight(pr-${c}){background-color:${v}}`).join('\n')}
html.pr-dim article.ltx_document{color:#a3a8b0}
html.pr-dark.pr-dim article.ltx_document{color:#6f6b66}
html.pr-dim *::highlight(pr-cur){color:var(--pr-ink,#111)}
html.pr-dim article.ltx_document :is(${BLOCK}):not(.pr-cur){opacity:.4}
article.ltx_document .pr-cur{outline-offset:4px;border-radius:4px}
${Object.entries(COLORS).map(([c, [, v]]) => `article.ltx_document .pr-h${c}{box-shadow:-6px 0 0 ${v}}`).join('\n')}
html.pr-on body{padding-bottom:110px!important}
html.pr-fit article.ltx_document img,html.pr-fit article.ltx_document svg{max-width:100%!important;height:auto!important}
html.pr-fit article.ltx_document .pr-wide{display:block!important;max-width:100%!important;overflow-x:auto!important;overflow-y:hidden;overscroll-behavior-x:contain}
html.pr-fit article.ltx_document .pr-zoom{zoom:var(--pr-z)}
html.pr-gesture,html.pr-gesture body{overscroll-behavior-x:none}
html.pr-gesture{touch-action:pan-y pinch-zoom}
html.pr-gesture article.ltx_document{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
#pr-ruler{position:absolute;height:0;pointer-events:none;z-index:2147483000;transition:top .15s ease}
@media(prefers-reduced-motion:reduce){#pr-ruler{transition:none}}`;
  document.head.append(css);
  // 현재 문장 표시: 색·진하기·테마에 따라 다시 만든다
  const CUR = {
    b: ['파랑', '66,133,244', '138,180,248'], s: ['회색', '95,99,104', '189,193,198'],
    v: ['보라', '142,68,173', '197,138,249'], t: ['청록', '0,137,123', '77,208,192'],
  };
  const LVL = ['연하게', '보통', '진하게'], ALPHA = { light: [.09, .16, .26], dark: [.16, .26, .38] };
  const curCss = document.createElement('style'); curCss.id = 'pr-style-cur'; document.head.append(curCss);
  // arXiv는 테마를 <html data-theme>에 둔다(자동·라이트·다크 버튼). 없으면 시스템 설정을 따른다.
  const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  function applyTheme() {
    const dark = isDark(), H = document.documentElement;
    H.classList.toggle('pr-dark', dark);
    const hostEl = document.getElementById('pr-host'); if (hostEl) hostEl.classList.toggle('dark', dark);
    // 흐리게 모드에서 현재 문장에 줄 원래 글자색
    const dim = H.classList.contains('pr-dim'); H.classList.remove('pr-dim');
    H.style.setProperty('--pr-ink', getComputedStyle(art).color); H.classList.toggle('pr-dim', dim);
    const c = (CUR[cfg.cur] || CUR.b)[dark ? 2 : 1], a = ALPHA[dark ? 'dark' : 'light'][cfg.lvl] ?? .16;
    curCss.textContent = `::highlight(pr-cur){background-color:rgba(${c},${a})}
::highlight(pr-curu){text-decoration:underline 2px rgba(${c},.95);text-underline-offset:3px}
article.ltx_document .pr-cur{outline:2px solid rgba(${c},${Math.min(.9, a * 3)})}
#pr-ruler{border-top:1.5px solid rgba(${c},.7)}`;
  }
  applyTheme();
  const themeMo = new MutationObserver(() => applyTheme());
  themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const mqDark = matchMedia('(prefers-color-scheme: dark)'); mqDark.addEventListener('change', applyTheme);
  const ruler = document.createElement('div'); ruler.id = 'pr-ruler'; document.body.append(ruler);
  document.documentElement.classList.add('pr-on');

  /* ---------- 넓은 수식·표 맞추기 ---------- */
  const WIDE = 'table.ltx_equation,table.ltx_equationgroup,table.ltx_tabular,.ltx_transformed_outer,.ltx_listing,.ltx_inline-block,math[display=block]';
  function unfit() {
    art.querySelectorAll('.pr-wide').forEach(e => { e.classList.remove('pr-wide', 'pr-zoom'); e.style.removeProperty('--pr-z'); });
    document.documentElement.classList.remove('pr-fit');
  }
  function fit() {
    unfit();
    if (!cfg.fit) return;
    const H = document.documentElement; H.classList.add('pr-fit');
    // 본문 글 단의 오른쪽 끝을 기준으로, 그보다 넘치는 바깥쪽 요소만 고른다
    const ps = [...art.querySelectorAll('p.ltx_p')].slice(0, 20).map(q => q.getBoundingClientRect().right).filter(x => x > 0);
    const edge = (ps.length ? Math.max(...ps) : H.clientWidth) + 2;
    const wide = [...art.querySelectorAll(WIDE)].filter(e => !e.parentElement.closest(WIDE))
      .filter(e => e.getBoundingClientRect().right > edge || e.scrollWidth > e.clientWidth + 1);
    wide.forEach(e => e.classList.add('pr-wide'));
    // 25% 정도까지는 축소해서 한눈에 보이게, 그보다 넓으면 그 요소 안에서 가로 스크롤
    wide.forEach(e => {
      const r = e.clientWidth / e.scrollWidth;
      if (r < 0.999 && r >= 0.72) { e.style.setProperty('--pr-z', r.toFixed(3)); e.classList.add('pr-zoom'); }
    });
  }
  let fitT = 0, fitW = innerWidth;
  const onFitResize = () => { clearTimeout(fitT); fitT = setTimeout(() => { if (Math.abs((vv ? vv.width * vv.scale : innerWidth) - fitW) > 30) { fitW = vv ? vv.width * vv.scale : innerWidth; fit(); placeRuler(); } }, 250); };

  /* ---------- 칠하기 ---------- */
  function paint() {
    for (const c in COLORS) {
      const h = new Highlight(); h.priority = 1;
      units.forEach(u => { const m = data.hl[u.key]; if (m && m.c === c && u.r) h.add(u.r); });
      CSS.highlights.set('pr-' + c, h);
    }
    units.forEach(u => {
      if (!u.el) return;
      u.el.classList.remove('pr-hy', 'pr-hg', 'pr-hp');
      const m = data.hl[u.key]; if (m) u.el.classList.add('pr-h' + m.c);
    });
  }
  // 칠한 문장에 커서가 오면 배경이 섞이므로, 현재 문장 색 밑줄을 더해 위치를 보여 준다
  function curUnder() {
    const h = new Highlight(); h.priority = 2;
    const u = units[idx];
    if (u && u.r && data.hl[u.key]) h.add(u.r);
    CSS.highlights.set('pr-curu', h);
  }
  function mark(i, on) {
    const u = units[i];
    if (on) data.hl[u.key] = { c: cfg.color, t: textOf(u).slice(0, 80) };
    else delete data.hl[u.key];
    save(); paint(); curUnder(); ui();
  }

  /* ---------- 이동 ---------- */
  let idx = Math.max(0, units.findIndex(u => u.key === data.pos));
  const resumed = data.pos != null && units.some(u => u.key === data.pos);
  let streak = false, lastScroll = 0, anim = 0;
  // 문장을 보이게 하려면 얼마나 스크롤해야 하는지 (0이면 그대로 둔다)
  function scrollDelta(u) {
    const r = rectOf(u), v = view(), room = v.h - barH();
    const tall = r.height > room * 0.65;
    if (cfg.scroll === 'each') return tall ? r.top - v.top - 16 : r.top - v.top - room * 0.28;
    const zoneTop = v.top + 8, zoneBottom = v.top + room * 0.8;
    if (r.top >= zoneTop && r.bottom <= zoneBottom) return 0;
    if (tall) return r.top - v.top - 16;
    // 아래로 벗어나면 이 문장을 화면 위쪽(15%)에, 위로 벗어나면 읽기 영역 아래쪽에 둔다.
    // 아래로 넘길 때는 바로 앞 문장이 화면 위에 남아 읽던 자리의 기준이 된다.
    return r.top >= zoneTop ? r.top - (v.top + room * 0.15) : r.bottom - zoneBottom;
  }
  // 짧은 스크롤 애니메이션. 페이지 CSS의 scroll-behavior와 무관하게 동작하도록 직접 프레임을 그린다.
  function animateBy(dy) {
    cancelAnimationFrame(anim);
    const from = scrollY, to = Math.max(0, from + dy), dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220;
    lastScroll = Date.now() + dur;
    if (!dur) { scrollTo({ top: to, behavior: 'instant' }); return; }
    const t0 = performance.now(), ease = t => 1 - (1 - t) ** 3;
    const frame = now => {
      const t = Math.min(1, (now - t0) / dur);
      scrollTo({ top: from + (to - from) * ease(t), behavior: 'instant' });
      if (t < 1) anim = requestAnimationFrame(frame);
    };
    anim = requestAnimationFrame(frame);
  }
  const rectOf = u => (u.el || u.r).getBoundingClientRect();
  const barH = () => host.getBoundingClientRect().height || 90;
  // 모바일에서 넓은 수식·표 때문에 레이아웃 뷰포트가 화면보다 커질 수 있어, 실제로 보이는 영역(visualViewport)을 기준으로 삼는다
  const vv = window.visualViewport;
  const view = () => vv ? { top: vv.offsetTop, h: vv.height } : { top: 0, h: innerHeight };
  function placeRuler() {
    const u = units[idx];
    if (!cfg.ruler || !u) { ruler.style.display = 'none'; return; }
    const rs = [...(u.el ? [u.el.getBoundingClientRect()] : u.r.getClientRects())].filter(r => r.width);
    if (!rs.length) { ruler.style.display = 'none'; return; }
    const last = rs[rs.length - 1], a = art.getBoundingClientRect();
    Object.assign(ruler.style, { display: 'block', top: (last.bottom + scrollY + 3) + 'px', left: (a.left + scrollX) + 'px', width: a.width + 'px' });
  }
  function go(i, scroll = true) {
    idx = Math.max(0, Math.min(units.length - 1, i));
    const u = units[idx];
    document.querySelectorAll('.pr-cur').forEach(e => e.classList.remove('pr-cur'));
    const h = new Highlight(); h.priority = 0;
    if (u.r) h.add(u.r); else u.el.classList.add('pr-cur');
    CSS.highlights.set('pr-cur', h); curUnder();
    if (streak && !data.hl[u.key]) { data.hl[u.key] = { c: cfg.color, t: textOf(u).slice(0, 80) }; paint(); }
    if (scroll) { const dy = scrollDelta(u); if (dy) animateBy(dy); }
    data.pos = u.key; save();
    placeRuler(); ui();
  }
  // 현재 문장이 화면 밖이면(손으로 스크롤한 경우) 화면에 보이는 첫 문장에서 다시 시작.
  // 자동 스크롤이 진행 중이거나 막 끝났을 때는 판정하지 않는다.
  function offscreen() {
    if (Date.now() - lastScroll < 300) return false;
    const r = rectOf(units[idx]), v = view();
    return r.bottom < v.top || r.top > v.top + v.h - barH();
  }
  // 화면 안에 윗부분이 보이는 첫 문장. 없으면 화면 아래로 이어지는 첫 문장.
  function firstVisible() {
    const v = view(), top = v.top + 8, bottom = v.top + v.h - barH();
    let after = -1;
    for (let i = 0; i < units.length; i++) {
      const r = rectOf(units[i]); if (!r.height) continue;
      if (r.top >= top && r.top < bottom) return i;
      if (after < 0 && r.top >= bottom) after = i;
    }
    return after >= 0 ? after : idx;
  }
  const step = d => { if (offscreen()) go(firstVisible()); else go(idx + d); };
  // 화면 좌표 (x, y)에 있는 문장. 없으면 -1.
  function unitAt(x, y, target) {
    if (!target || !art.contains(target)) return -1;
    const bi = units.findIndex(u => u.el && u.el.contains(target));
    if (bi >= 0) return bi;
    const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y)
      : (c => { if (!c) return null; const r = document.createRange(); r.setStart(c.offsetNode, c.offset); return r; })(document.caretPositionFromPoint && document.caretPositionFromPoint(x, y));
    if (!cr) return -1;
    const hit = r => [...r.getClientRects()].some(q => x >= q.left - 4 && x <= q.right + 4 && y >= q.top - 4 && y <= q.bottom + 4);
    let near = -1;
    for (let i = 0; i < units.length; i++) {
      const r = units[i].r; if (!r) continue;
      let inside = false; try { inside = r.isPointInRange(cr.startContainer, cr.startOffset); } catch {}
      if (!inside) continue;
      if (hit(r)) return i;
      if (near < 0) near = i;
    }
    // 글자 사이가 아닌 빈 곳(문단 끝 여백 등)은 가장 가까운 문장이라도 실제로 그 자리에 있어야 인정
    return near >= 0 && hit(units[near].r) ? near : -1;
  }
  function jumpTo(i) {
    if (i < 0) return false;
    if (streak) { streak = false; toast('연속 칠하기를 멈췄습니다.'); }
    go(i); return true;
  }

  /* ---------- 컨트롤러 (Shadow DOM) ---------- */
  const host = document.createElement('div');
  host.id = 'pr-host';
  host.style.cssText = 'position:fixed;left:0;top:0;transform-origin:0 0;z-index:2147483001;pointer-events:none';
  const sh = host.attachShadow({ mode: 'open' });
  sh.innerHTML = `<style>
:host{all:initial}
*{box-sizing:border-box;font-family:system-ui,-apple-system,"Noto Sans KR",sans-serif}
.wrap{background:#fff;color:#1f1f1f;border-top:1px solid #dadce0;box-shadow:0 -4px 18px rgba(0,0,0,.08);padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px))}
:host(.dark) .wrap{background:#202124;color:#e8eaed;border-color:#3c4043}:host(.dark) .sheet{background:#202124!important;color:#e8eaed}:host(.dark) button{background:#303134!important;color:#e8eaed!important;border-color:#5f6368!important}:host(.dark) button.pri{background:#8ab4f8!important;color:#202124!important}:host(.dark) .li{border-color:#3c4043!important}
.info{font-size:12px;color:#5f6368;text-align:center;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sheet,.wrap,.hint,button.pill{pointer-events:auto}
.row{display:grid;grid-template-columns:1fr 1.3fr 1.6fr 48px;grid-template-areas:"prev mk next more";gap:8px;max-width:640px;margin:auto}
.row.left{grid-template-columns:1.6fr 1.3fr 1fr 48px;grid-template-areas:"next mk prev more"}
#prev{grid-area:prev}#mk{grid-area:mk}#next{grid-area:next}#more{grid-area:more}
.pillrow{display:flex;padding:0 12px calc(12px + env(safe-area-inset-bottom,0px))}
.pillrow.right{justify-content:flex-end}
button.pill{height:44px;padding:0 16px;border-radius:22px;border:0!important;background:rgba(32,33,36,.78)!important;color:#fff!important;font-size:14px;font-weight:600;gap:10px;box-shadow:0 2px 10px rgba(0,0,0,.2)}
button.pill.streak{background:rgba(194,24,91,.9)!important}
.pv{pointer-events:auto;margin:0 8px 8px;max-height:min(45vh,var(--mh,70vh));overflow:auto;overscroll-behavior:contain;background:#fff;color:#1f1f1f;border:1px solid #dadce0;border-radius:14px;box-shadow:0 6px 24px rgba(0,0,0,.22);padding:12px 14px;font-size:14px;line-height:1.55}
.pv .pvh{display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12px;color:#5f6368;font-weight:600}
.pv .pvh span{flex:1}
.pv .pvh button{height:36px;padding:0 12px;font-size:13px;font-weight:500;border-radius:10px}
.pv .pvb{overflow-x:auto}.pv .pvb img,.pv .pvb svg{max-width:100%;height:auto}
.pv .pvb table{margin:auto}.pv .pvb figure{margin:0}.pv .pvb a{color:inherit;pointer-events:none}
:host(.dark) .pv{background:#2b2a28;color:#ece9e6;border-color:#4a4744}
.hint{margin:0 12px 8px;padding:10px 14px;border-radius:12px;background:rgba(32,33,36,.92);color:#fff;font-size:14px;line-height:1.55}
.seg{display:flex;gap:8px;margin-bottom:8px}.seg button{flex:1;height:44px;font-weight:500}
.seg button[aria-pressed=true]{border:2px solid #1a73e8}
:host(.dark) .chips button[aria-pressed=true],:host(.dark) .seg button[aria-pressed=true]{border:2px solid #8ab4f8!important;background:#394457!important}
button{height:52px;border-radius:12px;border:1px solid #dadce0;background:#f8f9fa;color:#1f1f1f;font-size:16px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;user-select:none;-webkit-user-select:none}
button:focus-visible{outline:3px solid #1a73e8;outline-offset:2px}
button.pri{background:#1a73e8;color:#fff;border-color:#1a73e8}
.dot{width:16px;height:16px;border-radius:50%;flex:none;border:1px solid rgba(0,0,0,.2)}
#mk.on{border-width:2px}
#mk.streak{animation:pulse 1.2s ease-in-out infinite}
@keyframes pulse{50%{filter:brightness(.88)}}
@media(prefers-reduced-motion:reduce){#mk.streak{animation:none}}
.sheet{max-height:var(--mh,70vh);overflow:auto;overscroll-behavior:contain;background:#fff;color:#1f1f1f;border-radius:16px 16px 0 0;border-top:1px solid #dadce0;box-shadow:0 -8px 24px rgba(0,0,0,.18);padding:16px 16px 12px}
.sheet .x{float:right;width:44px;height:44px}
.sheet h3{margin:4px 0 10px;font-size:17px}
.sheet h4{margin:18px 0 8px;font-size:14px;color:#5f6368;font-weight:600}
.chips{display:flex;gap:8px;flex-wrap:wrap}
.chips button{height:44px;padding:0 14px;font-weight:500}
.chips button[aria-pressed=true]{border:2px solid #1a73e8}
.tog{display:flex;align-items:center;justify-content:space-between;min-height:44px;font-size:15px}
.tog input{width:22px;height:22px}
.acts{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.acts button{height:46px;font-size:15px;font-weight:500}
.li{display:block;width:100%;height:auto;min-height:44px;text-align:left;padding:10px 4px;border:0!important;border-bottom:1px solid #eee!important;background:none!important;border-radius:0;font-weight:400;font-size:14px;line-height:1.45}
.li small{display:block;color:#5f6368;font-size:12px}
.li .dot{display:inline-block;width:10px;height:10px;margin-right:6px;vertical-align:middle}
textarea{width:100%;min-height:90px;font:13px ui-monospace,monospace;margin-top:6px;border-radius:8px;border:1px solid #dadce0;padding:8px}
.note{font-size:13px;color:#5f6368;margin:6px 0 0}
.msg{font-size:13px;color:#188038;min-height:18px;margin-top:6px}
[hidden]{display:none!important}
</style>
<div class="sheet" id="sheet" hidden role="dialog" aria-label="리더 메뉴"></div>
<div class="pv" id="pv" hidden role="dialog" aria-label="링크 미리보기"></div>
<div class="hint" id="hint" hidden role="status"></div>
<div class="pillrow" id="pillrow" hidden><button class="pill" id="pill" aria-label="메뉴 열기"><span id="pinfo"></span><span aria-hidden="true">⋯</span></button></div>
<div class="wrap" id="wrap">
  <div class="info" id="info"></div>
  <div class="row" id="row">
    <button id="prev" aria-label="이전 문장">‹ 이전</button>
    <button id="mk" aria-label="형광펜"><span class="dot" id="mkdot"></span><span id="mkt">형광펜</span></button>
    <button id="next" class="pri" aria-label="다음 문장">다음 ›</button>
    <button id="more" aria-label="메뉴">⋯</button>
  </div>
</div>
`;
  document.body.append(host);
  host.classList.toggle('dark', isDark());
  function pin() {
    if (!vv) { Object.assign(host.style, { top: 'auto', bottom: '0', width: '100%' }); return; }
    const s = vv.scale || 1;
    host.style.width = (vv.width * s) + 'px';
    host.style.setProperty('--mh', Math.round(vv.height * s * 0.7) + 'px');
    const h = host.offsetHeight;
    host.style.transform = `translate(${vv.offsetLeft}px,${vv.offsetTop + vv.height - h / s}px) scale(${1 / s})`;
  }
  pin();
  if (vv) { vv.addEventListener('resize', pin); vv.addEventListener('scroll', pin); }
  const hostRo = new ResizeObserver(() => pin()); hostRo.observe(host);
  const $ = id => sh.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function ui() {
    const u = units[idx], m = data.hl[u.key];
    $('info').textContent = `${idx + 1} / ${units.length}${u.h ? ' · ' + u.h : ''}`;
    $('mkdot').style.background = COLORS[cfg.color][1];
    $('mk').classList.toggle('on', !!m);
    $('mk').classList.toggle('streak', streak);
    $('mkt').textContent = streak ? '칠하는 중' : m ? '지우기' : '형광펜';
    $('pinfo').textContent = streak ? `칠하는 중 · ${idx + 1} / ${units.length}` : `${idx + 1} / ${units.length}`;
    $('pill').classList.toggle('streak', streak);
  }
  function applyMode() {
    const g = cfg.mode === 'gesture';
    $('wrap').hidden = g; $('pillrow').hidden = !g;
    $('row').classList.toggle('left', cfg.hand === 'left');
    $('pillrow').classList.toggle('right', cfg.hand !== 'left');
    document.documentElement.classList.toggle('pr-gesture', g);
    pin();
  }
  let hintT = 0;
  function toast(text, ms = 2200) {
    clearTimeout(hintT); $('hint').textContent = text; $('hint').hidden = false; pin();
    hintT = setTimeout(() => { $('hint').hidden = true; pin(); }, ms);
  }
  const GESTURE_HELP = '탭: 다음 · 오른쪽으로 밀기: 이전 · 현재 문장 길게: 형광펜 · 다른 문장 길게: 그 문장으로 이동';
  function gestureHint() { if (!cfg.hinted) { cfg.hinted = true; saveCfg(); } toast(GESTURE_HELP, 5000); }

  // 형광펜: 탭 = 현재 문장 칠하기/지우기, 길게 누름 = 연속 칠하기 켜기/끄기
  let lp = null, lpFired = false;
  $('mk').addEventListener('pointerdown', () => {
    lpFired = false;
    lp = setTimeout(() => { lpFired = true; streak = !streak; if (streak) mark(idx, true); ui(); navigator.vibrate && navigator.vibrate(20); }, 500);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => $('mk').addEventListener(t, () => clearTimeout(lp)));
  $('mk').addEventListener('contextmenu', e => e.preventDefault());
  $('mk').addEventListener('click', () => {
    if (lpFired) { lpFired = false; return; }
    if (streak) { streak = false; ui(); return; }
    mark(idx, !data.hl[units[idx].key]);
  });
  $('prev').onclick = () => step(-1);

  /* 전체 화면: Chrome 주소창과 상태 표시줄을 숨긴다. 브라우저 규칙상 사용자의 탭 안에서만 켤 수 있다. */
  const canFull = !!(document.documentElement.requestFullscreen && document.fullscreenEnabled);
  const isFull = () => !!document.fullscreenElement;
  let autoDone = false;  // 이번 실행에서 자동 전체 화면을 한 번 시도했는지. 사용자가 나가면 다시 켜지 않는다.
  function setFull(on) {
    if (!canFull) return;
    if (on && !isFull()) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    if (!on && isFull()) document.exitFullscreen().catch(() => {});
  }
  // 리더가 처리한 첫 탭에서 자동으로 켠다
  function autoFull() { if (autoDone || !cfg.autoFull || !canFull) return; autoDone = true; setFull(true); }
  const onFsChange = () => { pin(); placeRuler(); if (!$('sheet').hidden) openMenu(); };
  document.addEventListener('fullscreenchange', onFsChange);
  sh.addEventListener('click', e => { const b = e.target.closest('button'); if (b && /^(next|prev|mk|pill)$/.test(b.id)) autoFull(); }, true);
  $('next').onclick = () => step(1);

  /* 메뉴 */
  function hlMd() {
    let out = `# ${title}\n\narXiv ${pid} — ${location.origin}/abs/${pid}\n`, sec = null;
    units.forEach(u => {
      const m = data.hl[u.key]; if (!m) return;
      if (u.h !== sec) { sec = u.h; out += `\n## ${sec || '(앞부분)'}\n`; }
      out += `\n> ${textOf(u)} \`${COLORS[m.c][0]}\`\n`;
    });
    return out;
  }
  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); msg('복사했습니다.'); }
    catch { msg('복사할 수 없습니다. 브라우저 권한을 확인하세요.'); }
  }
  const msg = t => { const m = sh.getElementById('msg'); if (m) m.textContent = t; };
  function openMenu() {
    const list = units.map((u, i) => [u, i]).filter(([u]) => data.hl[u.key]);
    $('sheet').innerHTML = `<button class="x" id="cx" aria-label="메뉴 닫기">✕</button><h3>형광펜 색</h3>
<div class="chips">${Object.entries(COLORS).map(([c, [n, v]]) => `<button data-c="${c}" aria-pressed="${cfg.color === c}"><span class="dot" style="background:${v}"></span>${n}</button>`).join('')}</div>
<div class="acts" style="margin-top:10px"><button id="cstreak">${streak ? '연속 칠하기 멈춤' : '연속 칠하기 시작'}</button></div>
<p class="note">${cfg.mode === 'gesture'
  ? '현재 문장(파란 문장)을 길게 누르면 칠하거나 지웁니다. 다른 문장을 길게 누르면 그 문장으로 이동합니다. 연속 칠하기를 켜면 넘어가는 문장이 모두 칠해지고, 길게 누르면 멈춥니다.'
  : '형광펜 버튼을 탭하면 현재 문장을 칠하거나 지웁니다. 길게 누르면 연속 칠하기가 켜져서, 넘어가는 문장이 모두 칠해집니다. 다시 탭하면 멈춥니다. 본문의 문장을 탭하면 그 문장으로 이동합니다.'}</p>
<h4>조작</h4>
<div class="seg"><button data-mode="bar" aria-pressed="${cfg.mode === 'bar'}">컨트롤러</button><button data-mode="gesture" aria-pressed="${cfg.mode === 'gesture'}">제스처</button></div>
<div class="seg"><button data-hand="left" aria-pressed="${cfg.hand === 'left'}">왼손</button><button data-hand="right" aria-pressed="${cfg.hand !== 'left'}">오른손</button></div>
<p class="note">${cfg.mode === 'gesture' ? GESTURE_HELP + '. 왼쪽으로 밀어도 다음입니다. 손 설정은 메뉴 버튼 위치를 정합니다.' : '손 설정에 따라 가장 자주 누르는 다음 버튼이 그 손 쪽에 크게 놓입니다.'}</p>
<h4>본문 링크 (인용·그림·수식 번호)</h4>
<div class="seg">${[['off', '끄기'], ['preview', '미리보기'], ['nav', '원래대로']].map(([k, n]) => `<button data-links="${k}" aria-pressed="${cfg.links === k}">${n}</button>`).join('')}</div>
<p class="note">${{ preview: '누르면 이동하지 않고 아래에 내용을 보여 줍니다. 창의 이동 버튼으로 그 위치로 갈 수 있습니다.', off: '번호를 눌러도 아무 링크도 열지 않고, 일반 글자를 누른 것처럼 처리합니다.', nav: '누르면 원래대로 그 위치로 이동합니다.' }[cfg.links]}</p>
<h4>현재 문장</h4>
<div class="chips">${Object.entries(CUR).map(([k, [n, l, d]]) => `<button data-cur="${k}" aria-pressed="${cfg.cur === k}"><span class="dot" style="background:rgb(${isDark() ? d : l})"></span>${n}</button>`).join('')}</div>
<div class="seg" style="margin-top:8px">${LVL.map((n, i) => `<button data-lvl="${i}" aria-pressed="${cfg.lvl === i}">${n}</button>`).join('')}</div>
<label class="tog">현재 문장 아래 자 선<input type="checkbox" id="cruler" ${cfg.ruler ? 'checked' : ''}></label>
<p class="note">형광펜을 칠한 문장에서는 현재 위치가 밑줄로 표시됩니다.</p>
<h4>보기</h4>
${canFull ? `<div class="acts"><button id="cfull">${isFull() ? '전체 화면 끄기' : '전체 화면'}</button></div>
<label class="tog">첫 탭에서 자동으로 전체 화면<input type="checkbox" id="cauto" ${cfg.autoFull ? 'checked' : ''}></label>
<p class="note">전체 화면에서는 주소창이 사라집니다. 뒤로 가기 제스처로 빠져나올 수 있고, 다른 페이지로 가면 풀립니다.</p>` : ''}
<label class="tog">나머지 문장 흐리게<input type="checkbox" id="cdim" ${cfg.dim ? 'checked' : ''}></label>
<label class="tog">넓은 수식·표를 화면 폭에 맞추기<input type="checkbox" id="cfit" ${cfg.fit ? 'checked' : ''}></label>
<label class="tog">매 문장마다 화면 스크롤<input type="checkbox" id="ceach" ${cfg.scroll === 'each' ? 'checked' : ''}></label>
<p class="note">끄면(기본) 화면은 그대로 두고 자만 내려가다가, 화면 아래에 닿을 때만 한 번에 넘깁니다.</p>
<h4>칠한 문장 ${list.length}개</h4>
<div class="acts"><button id="cmd">마크다운 복사</button><button id="cbak">백업 복사</button></div>
<div>${list.map(([u, i]) => `<button class="li" data-i="${i}"><small><span class="dot" style="background:${COLORS[data.hl[u.key].c][1]}"></span>${esc(u.h)}</small>${esc(textOf(u))}</button>`).join('') || '<p class="note">아직 칠한 문장이 없습니다.</p>'}</div>
<h4>백업 복원</h4>
<textarea id="restore" placeholder="백업 복사로 얻은 내용을 붙여넣으세요"></textarea>
<div class="acts" style="margin-top:8px"><button id="crest">복원</button><button id="cclose">리더 끄기</button></div>
<div class="msg" id="msg" role="status"></div>
<p class="note">리더 버전 ${VERSION}</p>`;
    $('sheet').hidden = false; pin();
  }
  const closeMenu = () => { $('sheet').hidden = true; pin(); };
  $('more').onclick = $('pill').onclick = () => $('sheet').hidden ? openMenu() : closeMenu();
  // 메뉴·미리보기 바깥을 눌러 닫은 탭은 닫기만 하고 다음·이동으로 처리하지 않는다
  let swallowUntil = 0;
  const onOutside = e => {
    if (e.composedPath().includes(host)) return;
    if (!$('sheet').hidden) { closeMenu(); swallowUntil = Date.now() + 800; }
    if (!$('pv').hidden) { closePv(); swallowUntil = Date.now() + 800; }
  };
  document.addEventListener('pointerdown', onOutside, true);
  $('sheet').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.c) { cfg.color = t.dataset.c; saveCfg(); ui(); openMenu(); return; }
    if (t.dataset.i) { closeMenu(); go(+t.dataset.i); return; }
    if (t.id === 'cmd') copy(hlMd());
    if (t.id === 'cbak') copy(JSON.stringify({ paper: pid, hl: data.hl }));
    if (t.id === 'crest') {
      try {
        const j = JSON.parse($('restore').value);
        if (j.paper && j.paper !== pid && !confirm(`다른 논문(${j.paper})의 백업입니다. 그래도 복원할까요?`)) return;
        Object.assign(data.hl, j.hl || {}); save(); paint(); ui(); openMenu(); msg('복원했습니다.');
      } catch { msg('백업 형식이 올바르지 않습니다.'); }
    }
    if (t.id === 'cclose') close();
    if (t.id === 'cfull') { autoDone = true; setFull(!isFull()); closeMenu(); return; }
    if (t.dataset.mode) {
      cfg.mode = t.dataset.mode; saveCfg(); applyMode();
      if (cfg.mode === 'gesture') { closeMenu(); gestureHint(); } else openMenu();
      return;
    }
    if (t.dataset.links) { cfg.links = t.dataset.links; saveCfg(); openMenu(); return; }
    if (t.dataset.cur) { cfg.cur = t.dataset.cur; saveCfg(); applyTheme(); openMenu(); return; }
    if (t.dataset.lvl) { cfg.lvl = +t.dataset.lvl; saveCfg(); applyTheme(); openMenu(); return; }
    if (t.dataset.hand) { cfg.hand = t.dataset.hand; saveCfg(); applyMode(); openMenu(); return; }
    if (t.id === 'cstreak') { streak = !streak; if (streak) mark(idx, true); ui(); closeMenu(); return; }
    if (t.id === 'cx') closeMenu();
  });
  $('sheet').addEventListener('change', e => {
    if (e.target.id === 'cdim') { cfg.dim = e.target.checked; document.documentElement.classList.toggle('pr-dim', cfg.dim); }
    if (e.target.id === 'cruler') { cfg.ruler = e.target.checked; placeRuler(); }
    if (e.target.id === 'cauto') cfg.autoFull = e.target.checked;
    if (e.target.id === 'cfit') { cfg.fit = e.target.checked; fit(); placeRuler(); }
    if (e.target.id === 'ceach') cfg.scroll = e.target.checked ? 'each' : 'edge';
    saveCfg();
  });

  /* 키보드 (PC) */
  const onKey = e => {
    if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.composedPath()[0] || {}).tagName || '')) return;
    if (!$('sheet').hidden) { if (e.key === 'Escape') closeMenu(); return; }
    if (!$('pv').hidden && e.key === 'Escape') { closePv(); return; }
    const k = e.key;
    if (k === 'ArrowDown' || k === 'j' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) { e.preventDefault(); step(1); }
    else if (k === 'ArrowUp' || k === 'k' || k === 'PageUp' || (k === ' ' && e.shiftKey)) { e.preventDefault(); step(-1); }
    else if (e.key === 'h') { e.preventDefault(); mark(idx, !data.hl[units[idx].key]); }
  };
  addEventListener('keydown', onKey, true);

  /* 제스처 모드: 탭 = 다음, 오른쪽으로 밀기 = 이전(왼쪽으로 밀기 = 다음), 길게 누르기 = 형광펜
     가로로 끄는 동안 브라우저가 화면을 끌어가면 포인터 이벤트는 취소되므로 터치 이벤트로 판정한다. */
  /* 본문 링크 미리보기 */
  const inLink = el => {
    const a = el && el.closest && el.closest('a[href]');
    if (!a || !art.contains(a)) return null;
    const h = a.getAttribute('href') || '';
    if (h[0] === '#') return a;
    return a.hash && a.origin === location.origin && a.pathname === location.pathname ? a : null;
  };
  let pvLink = null;
  function pvContent(a) {
    let id = a.hash.slice(1); try { id = decodeURIComponent(id); } catch {}
    const t = id && document.getElementById(id); if (!t) return null;
    const bib = t.closest('.ltx_bibitem');
    if (bib) return ['참고문헌', bib.cloneNode(true)];
    const fig = t.closest('figure') || (t.matches('figure') ? t : null);
    if (fig) return [/table/i.test(fig.className) ? '표' : '그림', fig.cloneNode(true)];
    const eq = t.closest('table.ltx_equation,table.ltx_equationgroup');
    if (eq) return ['수식', eq.cloneNode(true)];
    const hd = t.matches('h1,h2,h3,h4,h5,h6') ? t : t.querySelector('h1,h2,h3,h4,h5,h6');
    const d = document.createElement('div');
    if (hd) { const b = document.createElement('b'); b.textContent = hd.textContent.replace(/\s+/g, ' ').trim(); d.append(b); }
    const p = t.matches('p') ? t : t.querySelector('p.ltx_p');
    if (p) { const q = document.createElement('p'); const tx = p.textContent.replace(/\s+/g, ' ').trim(); q.textContent = tx.length > 320 ? tx.slice(0, 320) + '…' : tx; d.append(q); }
    return d.childNodes.length ? ['본문', d] : null;
  }
  function openPv(a) {
    const c = pvContent(a);
    if (!c) { toast('미리 볼 내용을 찾지 못했습니다.'); return; }
    pvLink = a;
    const pv = $('pv'); pv.innerHTML = `<div class="pvh"><span>${c[0]}</span><button id="pvgo">이동</button><button id="pvx" aria-label="닫기">✕</button></div><div class="pvb"></div>`;
    c[1].querySelectorAll('[id]').forEach(n => n.removeAttribute('id')); c[1].removeAttribute('id');
    pv.querySelector('.pvb').append(c[1]); pv.hidden = false; pv.scrollTop = 0; pin();
  }
  function closePv() { $('pv').hidden = true; pvLink = null; pin(); }
  let pvBypass = false;
  $('pv').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'pvx') closePv();
    if (b.id === 'pvgo') { const a = pvLink; closePv(); if (a) { pvBypass = true; a.click(); pvBypass = false; } }
  });
  // 본문 링크 클릭 가로채기 (터치·마우스 공통)
  const onLinkClick = e => {
    if (pvBypass || host.style.display === 'none' || cfg.links === 'nav') return;
    const a = inLink(e.target); if (!a) return;
    e.preventDefault(); e.stopPropagation();
    if (cfg.links === 'preview') openPv(a);
  };
  addEventListener('click', onLinkClick, true);
  // 링크로 취급할지: '끄기'면 본문 링크는 일반 글자
  const isLink = el => !!(el && el.closest && el.closest(INTERACTIVE)) && !(cfg.links === 'off' && inLink(el));

  const INTERACTIVE = 'a,button,input,textarea,select,label,summary,video,audio,[contenteditable],[role=button],.ltx_note_mark';
  let ts = null, gLp = 0, gLpFired = false, lastUserScroll = 0;
  const readerOn = () => host.style.display !== 'none' && $('sheet').hidden && $('pv').hidden;
  const gestureOn = () => cfg.mode === 'gesture' && readerOn();
  const hScrollable = el => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
    }
    return false;
  };
  const onScroll = () => { if (Date.now() > lastScroll) lastUserScroll = Date.now(); };
  const onTS = e => {
    clearTimeout(gLp); ts = null; gLpFired = false;
    if (Date.now() < swallowUntil && e.touches.length === 1) { swallowUntil = 0; ts = { swallow: true, x: e.touches[0].clientX, y: e.touches[0].clientY, moved: false }; return; }
    if (!readerOn() || e.touches.length > 1 || e.composedPath().includes(host)) return;
    const t = e.touches[0], el = e.target.nodeType === 1 ? e.target : e.target.parentElement;
    const g = cfg.mode === 'gesture';
    // 가장자리 판정은 손가락이 닿은 순간의 화면 좌표로 한다
    ts = { x: t.clientX, y: t.clientY, sx: t.clientX - (vv ? vv.offsetLeft : 0), w: vv ? vv.width : innerWidth, at: Date.now(), sy: scrollY, moved: false,
      link: isLink(el), hs: !!el && hScrollable(el), fling: Date.now() - lastUserScroll < 150,
      el, g, sel: !!String(getSelection() || '') };
    if (ts.link || !g) return;  // 컨트롤러 모드의 길게 누르기는 브라우저 기본(글자 선택)
    gLp = setTimeout(() => {
      if (!ts || ts.moved) return;
      gLpFired = true;
      navigator.vibrate && navigator.vibrate(20);
      // 현재 문장이 아닌 곳을 길게 누르면 그 문장으로 이동
      const at = unitAt(ts.x, ts.y, ts.el);
      if (at >= 0 && at !== idx) { jumpTo(at); return; }
      if (streak) { streak = false; ui(); toast('연속 칠하기를 멈췄습니다.'); }
      else mark(idx, !data.hl[units[idx].key]);
    }, 500);
  };
  const onTM = e => {
    if (!ts) return;
    const t = e.touches[0];
    if (Math.hypot(t.clientX - ts.x, t.clientY - ts.y) > 10) { ts.moved = true; clearTimeout(gLp); }
  };
  const onTE = e => {
    clearTimeout(gLp);
    const s = ts; ts = null;
    if (s && s.swallow) { if (!s.moved) e.preventDefault(); return; }
    if (s && gLpFired) { e.preventDefault(); return; }
    if (!s || s.link) return;
    const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y, dt = Date.now() - s.at;
    if (!s.moved) {
      // 스크롤을 멈추려고 누른 탭은 넘기지 않는다
      if (dt < 500 && !s.fling && Math.abs(scrollY - s.sy) < 2) {
        // 리더가 처리한 탭은 취소해서 Chrome의 '탭하여 검색'(단어 선택 + 검색 패널)이 끼어들지 않게 한다
        if (s.g) { e.preventDefault(); autoFull(); step(1); }
        else if (!s.sel && s.el && art.contains(s.el)) { e.preventDefault(); autoFull(); jumpTo(unitAt(s.x, s.y, s.el)); }  // 컨트롤러 모드: 탭한 문장으로 이동
      }
      return;
    }
    if (!s.g) return;
    // 화면 가장자리(시스템 뒤로 가기 영역)와 가로 스크롤 영역에서 시작한 밀기는 무시
    if (Math.abs(dx) > 60 && Math.abs(dy) < Math.abs(dx) * 0.5 && dt < 700 && !s.hs && s.sx > 24 && s.sx < s.w - 24) step(dx > 0 ? -1 : 1);
  };
  const onTC = () => { clearTimeout(gLp); ts = null; };
  const onCtx = e => { if (cfg.mode === 'gesture' && art.contains(e.target)) e.preventDefault(); };
  // PC 마우스 클릭: 제스처 모드 = 다음, 컨트롤러 모드 = 그 문장으로 이동
  const onClick = e => {
    if (!readerOn() || e.pointerType !== 'mouse' || e.composedPath().includes(host)) return;
    if (Date.now() < swallowUntil) { swallowUntil = 0; return; }
    if (isLink(e.target)) return;
    if (String(getSelection() || '')) return;
    if (cfg.mode === 'gesture') step(1); else jumpTo(unitAt(e.clientX, e.clientY, e.target));
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('touchstart', onTS, { passive: true, capture: true });
  addEventListener('touchmove', onTM, { passive: true, capture: true });
  addEventListener('touchend', onTE, { capture: true });
  addEventListener('touchcancel', onTC, { capture: true });
  addEventListener('contextmenu', onCtx, true);
  addEventListener('click', onClick, true);
  const ro = new ResizeObserver(() => placeRuler()); ro.observe(art);
  addEventListener('resize', placeRuler);

  function close() {
    document.removeEventListener('fullscreenchange', onFsChange); setFull(false);
    removeEventListener('keydown', onKey, true); removeEventListener('resize', placeRuler); ro.disconnect();
    removeEventListener('resize', onFitResize); clearTimeout(fitT); unfit();
    removeEventListener('scroll', onScroll); removeEventListener('touchstart', onTS, true); removeEventListener('touchmove', onTM, true);
    removeEventListener('touchend', onTE, true); removeEventListener('touchcancel', onTC, true);
    removeEventListener('contextmenu', onCtx, true); removeEventListener('click', onLinkClick, true); removeEventListener('click', onClick, true);
    document.removeEventListener('pointerdown', onOutside, true);
    hostRo.disconnect();
    if (vv) { vv.removeEventListener('resize', pin); vv.removeEventListener('scroll', pin); }
    themeMo.disconnect(); mqDark.removeEventListener('change', applyTheme); curCss.remove();
    CSS.highlights.delete('pr-cur'); CSS.highlights.delete('pr-curu'); for (const c in COLORS) CSS.highlights.delete('pr-' + c);
    document.querySelectorAll('.pr-cur,.pr-hy,.pr-hg,.pr-hp').forEach(e => e.classList.remove('pr-cur', 'pr-hy', 'pr-hg', 'pr-hp'));
    document.documentElement.classList.remove('pr-on', 'pr-dim', 'pr-gesture', 'pr-dark');
    host.remove(); ruler.remove(); css.remove();
    delete window.__pr;
  }
  window.__pr = { toggle() { const hide = host.style.display !== 'none'; host.style.display = ruler.style.display = hide ? 'none' : ''; if (!hide) { pin(); placeRuler(); } }, close, units };

  document.documentElement.classList.toggle('pr-dim', cfg.dim);
  fit(); fitW = vv ? vv.width * vv.scale : innerWidth;
  addEventListener('resize', onFitResize);
  applyMode();
  if (cfg.mode === 'gesture' && !cfg.hinted) gestureHint();
  paint();
  go(resumed ? idx : firstVisible(), true);
})();
