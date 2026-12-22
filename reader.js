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
  // scroll: 다음·이전 때 화면을 움직일지. 'off' = 움직이지 않음(기본, 터치패드를 아래로 밀어 직접 맞춤),
  //         'edge' = 현재 문장이 읽기 영역을 벗어날 때만, 'each' = 매 문장 같은 높이로
  // hand: 터치패드를 놓을 쪽 / cur·lvl: 현재 문장 표시 색과 진하기(0 연하게, 1 보통, 2 진하게)
  const cfg = Object.assign({ dim: false, ruler: false, color: 'y', scroll: 'off', hand: 'left', cur: 'b', lvl: 1, links: 'off', fit: true, autoFull: true }, LS.get('cfg', {}));
  // fit: 화면보다 넓은 수식·표·그림이 페이지 폭을 넓히지 않게 한다(조금 넓으면 축소, 많이 넓으면 그 요소만 가로 스크롤)
  // links: 본문 안 링크(인용·그림·수식·절 번호) — off 글자처럼(기본), preview 미리보기 창, nav 원래대로 이동
  // v2: 자 선 기본값을 끔으로 바꿈. 이전 버전에서 저장된 설정(ruler:true 기본값)도 끔으로 맞춘다.
  if (!(cfg.v >= 2)) { cfg.ruler = false; cfg.v = 2; }
  // v3: 버튼 컨트롤러·전체 제스처 모드를 터치패드로 바꾸고, 자동 스크롤 기본값을 끔으로 바꿈
  if (!(cfg.v >= 3)) { cfg.scroll = 'off'; delete cfg.mode; delete cfg.hinted; cfg.v = 3; }
  LS.set('cfg', cfg);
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
html.pr-on body{padding-bottom:130px!important}
html.pr-fit article.ltx_document img,html.pr-fit article.ltx_document svg{max-width:100%!important;height:auto!important}
html.pr-fit article.ltx_document .pr-wide{display:block!important;max-width:100%!important;overflow-x:auto!important;overflow-y:hidden;overscroll-behavior-x:contain}
html.pr-fit article.ltx_document .pr-zoom{zoom:var(--pr-z)}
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
  let streak = false, lastScroll = 0, anim = 0, lastGo = 0, lastUserScroll = 0;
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
  // 화면 위에 붙어 있는 머리글(arXiv 상단 바 등)의 아래 끝
  function topInset() {
    const el = document.elementFromPoint((vv ? vv.width : innerWidth) / 2, 2);
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const ps = getComputedStyle(n).position;
      if (ps === 'fixed' || ps === 'sticky') return Math.max(0, n.getBoundingClientRect().bottom);
    }
    return 0;
  }
  // 현재 문장을 화면 위쪽으로 (터치패드 아래로 밀기, 목록에서 이동, 이어 읽기)
  function scrollToTop(u) { const r = rectOf(u), v = view(); animateBy(r.top - (v.top + topInset() + 12)); }
  // 현재 문장이 읽기 영역(화면에서 컨트롤러를 뺀 부분) 밖에 있으면 'above' / 'below'
  function where(u) {
    const r = rectOf(u), v = view();
    if (r.bottom < v.top + 4) return 'above';
    if (r.top > v.top + v.h - barH() - 4) return 'below';
    return '';
  }
  // how: 'auto' = 자동 스크롤 설정을 따름, 'show' = 화면 밖일 때만 위쪽으로 가져옴, 'none' = 움직이지 않음
  function go(i, how = 'auto') {
    idx = Math.max(0, Math.min(units.length - 1, i));
    const u = units[idx];
    document.querySelectorAll('.pr-cur').forEach(e => e.classList.remove('pr-cur'));
    const h = new Highlight(); h.priority = 0;
    if (u.r) h.add(u.r); else u.el.classList.add('pr-cur');
    CSS.highlights.set('pr-cur', h); curUnder();
    if (streak && !data.hl[u.key]) { data.hl[u.key] = { c: cfg.color, t: textOf(u).slice(0, 80) }; paint(); }
    if (how === 'show') { if (where(u)) scrollToTop(u); }
    else if (how === 'auto' && cfg.scroll !== 'off') { const dy = scrollDelta(u); if (dy) animateBy(dy); }
    lastGo = Date.now();
    data.pos = u.key; save();
    placeRuler(); ui();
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
  // 손으로 스크롤해서 현재 문장이 화면 밖에 있으면 화면에 보이는 첫 문장부터 다시 시작한다.
  // 자동 스크롤을 끈 채 다음으로 화면 아래까지 내려간 경우(손으로 스크롤하지 않음)는 그대로 이어 간다.
  const userScrolled = () => lastUserScroll > lastGo;
  const step = d => { if (userScrolled() && where(units[idx])) go(firstVisible()); else go(idx + d); };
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

  /* ---------- 컨트롤러 (Shadow DOM): 터치패드 + 버튼 4개 ---------- */
  const host = document.createElement('div');
  host.id = 'pr-host';
  host.style.cssText = 'position:fixed;left:0;top:0;transform-origin:0 0;z-index:2147483001;pointer-events:none';
  const sh = host.attachShadow({ mode: 'open' });
  const canFull = !!(document.documentElement.requestFullscreen && document.fullscreenEnabled);
  sh.innerHTML = `<style>
<style>
:host{all:initial}
*{box-sizing:border-box;font-family:system-ui,-apple-system,"Noto Sans KR",sans-serif}
.wrap{background:#fff;color:#1f1f1f;border-top:1px solid #dadce0;box-shadow:0 -4px 18px rgba(0,0,0,.08);padding:8px 14px calc(8px + env(safe-area-inset-bottom,0px))}
.sheet,.wrap,.hint{pointer-events:auto}
.ctl{display:grid;grid-template-columns:minmax(0,1fr) 128px;grid-template-areas:"pad btns";gap:8px;max-width:640px;margin:auto}
.ctl.right{grid-template-columns:128px minmax(0,1fr);grid-template-areas:"btns pad"}
#pad{grid-area:pad;height:96px;border-radius:14px;background:#f1f3f4;border:1px solid #e0e3e7;display:flex;flex-direction:column;justify-content:space-between;padding:10px 12px;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;cursor:pointer;transition:background-color .12s;overflow:hidden}
#pad.hit{background:#dfe7f5}#pad.armed{background:#fff4c2}
#pad .pi{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pad .ph{font-size:11.5px;color:#5f6368;line-height:1.4}
#pad .ph.warn{color:#b3261e;font-weight:600}
.btns{grid-area:btns;display:grid;grid-template-columns:1fr 1fr;gap:8px}
.btns button{height:44px;flex-direction:column;gap:1px;font-size:10.5px;font-weight:600;padding:0;border-radius:11px}
.btns button .ic{font-size:17px;line-height:1;display:flex;align-items:center;justify-content:center;height:18px}
.btns button.on{background:#fde7ef;border-color:#e91e63;color:#b0124e}
.btns button.on .ic{animation:pulse 1.2s ease-in-out infinite}
@keyframes pulse{50%{opacity:.45}}
@media(prefers-reduced-motion:reduce){.btns button.on .ic{animation:none}}
:host(.dark) #pad{background:#2d2e30;border-color:#3c4043}:host(.dark) #pad.hit{background:#394457}:host(.dark) #pad.armed{background:#4a4224}
:host(.dark) #pad .ph{color:#9aa0a6}:host(.dark) #pad .ph.warn{color:#f2b8b5}
:host(.dark) .btns button.on{background:#4a2433!important;border-color:#f48fb1!important;color:#f8bbd0!important}
:host(.dark) .wrap{background:#202124;color:#e8eaed;border-color:#3c4043}:host(.dark) .sheet{background:#202124!important;color:#e8eaed}:host(.dark) button{background:#303134!important;color:#e8eaed!important;border-color:#5f6368!important}:host(.dark) .li{border-color:#3c4043!important}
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
.dot{width:16px;height:16px;border-radius:50%;flex:none;border:1px solid rgba(0,0,0,.2)}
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
<div class="wrap" id="wrap">
  <div class="ctl" id="ctl">
    <div id="pad" role="button" tabindex="0" aria-label="터치패드: 탭 다음, 오른쪽으로 밀기 이전, 아래로 밀기 현재 문장을 화면 위로, 길게 누르기 형광펜">
      <div class="pi" id="info"></div>
      <div class="ph" id="phint"></div>
    </div>
    <div class="btns">
      <button id="bcolor" aria-label="형광펜 색 바꾸기"><span class="ic"><span class="dot" id="cdot"></span></span><span id="cname"></span></button>
      ${canFull ? '<button id="bfull" aria-label="전체 화면"><span class="ic">⛶</span><span id="fname">전체 화면</span></button>' : '<span></span>'}
      <button id="bstreak" aria-label="연속 칠하기"><span class="ic">✎</span><span>연속</span></button>
      <button id="more" aria-label="메뉴"><span class="ic">⋯</span><span>메뉴</span></button>
    </div>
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

  const PAD_HELP = '탭 다음 · → 이전 · ↓ 화면 맞춤 · 길게 형광펜';
  function padHint() {
    const ph = $('phint'), w = where(units[idx]);
    let t = PAD_HELP, warn = false;
    if (streak) { t = '연속 칠하기 중 · 넘어가는 문장이 칠해집니다'; warn = true; }
    else if (w && userScrolled()) t = '탭하면 화면에 보이는 첫 문장부터 읽습니다';
    else if (w) { t = `현재 문장이 화면 ${w === 'below' ? '아래' : '위'}에 있습니다 · ↓ 밀어서 맞추기`; warn = true; }
    if (ph.textContent !== t) ph.textContent = t;
    ph.classList.toggle('warn', warn);
  }
  function ui() {
    const u = units[idx];
    $('info').textContent = `${idx + 1} / ${units.length}${u.h ? ' · ' + u.h : ''}`;
    $('cdot').style.background = COLORS[cfg.color][1];
    $('cname').textContent = COLORS[cfg.color][0];
    $('bstreak').classList.toggle('on', streak);
    $('bstreak').setAttribute('aria-pressed', streak);
    if ($('bfull')) $('fname').textContent = isFull() ? '해제' : '전체 화면';
    $('ctl').classList.toggle('right', cfg.hand === 'right');
    padHint();
  }
  let hintT = 0;
  function toast(text, ms = 2200) {
    clearTimeout(hintT); $('hint').textContent = text; $('hint').hidden = false; pin();
    hintT = setTimeout(() => { $('hint').hidden = true; pin(); }, ms);
  }

  /* 전체 화면: Chrome 주소창과 상태 표시줄을 숨긴다. 브라우저 규칙상 사용자의 탭 안에서만 켤 수 있다. */
  const isFull = () => !!document.fullscreenElement;
  let autoDone = false;  // 이번 실행에서 자동 전체 화면을 한 번 시도했는지. 사용자가 나가면 다시 켜지 않는다.
  function setFull(on) {
    if (!canFull) return;
    if (on && !isFull()) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    if (!on && isFull()) document.exitFullscreen().catch(() => {});
  }
  // 리더가 처리한 첫 탭에서 자동으로 켠다
  function autoFull() { if (autoDone || !cfg.autoFull || !canFull) return; autoDone = true; setFull(true); }
  const onFsChange = () => { pin(); placeRuler(); ui(); if (!$('sheet').hidden) openMenu(); };
  document.addEventListener('fullscreenchange', onFsChange);

  /* 터치패드: 탭 = 다음, 오른쪽으로 밀기 = 이전(왼쪽 = 다음), 아래로 밀기 = 현재 문장을 화면 위로, 길게 누르기 = 형광펜
     엄지를 패드에 올려 둔 채 쉬는 경우를 위해, 길게 누른 뒤 1.5초 안에 떼야 칠한다. */
  const pad = $('pad');
  let pp = null, ppT = 0;
  const flash = c => { pad.classList.add(c); setTimeout(() => pad.classList.remove(c), 140); };
  pad.addEventListener('pointerdown', e => {
    if (!e.isPrimary || pp) { pp = null; clearTimeout(ppT); pad.classList.remove('armed'); return; }
    pad.setPointerCapture(e.pointerId);
    pp = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), moved: false, armed: false };
    ppT = setTimeout(() => {
      if (!pp || pp.moved) return;
      pp.armed = true; pad.classList.add('armed'); navigator.vibrate && navigator.vibrate(15);
      $('phint').textContent = data.hl[units[idx].key] ? '놓으면 지웁니다' : '놓으면 칠합니다';
    }, 450);
  });
  pad.addEventListener('pointermove', e => {
    if (!pp || e.pointerId !== pp.id) return;
    if (Math.hypot(e.clientX - pp.x, e.clientY - pp.y) > 10) {
      pp.moved = true; clearTimeout(ppT);
      if (pp.armed) { pp.armed = false; pad.classList.remove('armed'); padHint(); }
    }
  });
  pad.addEventListener('pointerup', e => {
    if (!pp || e.pointerId !== pp.id) return;
    clearTimeout(ppT); pad.classList.remove('armed');
    const s = pp; pp = null;
    const dx = e.clientX - s.x, dy = e.clientY - s.y, held = Date.now() - s.t;
    if (s.armed) {
      if (held < 1500) { autoFull(); mark(idx, !data.hl[units[idx].key]); flash('hit'); navigator.vibrate && navigator.vibrate(25); }
      else padHint();
      return;
    }
    if (!s.moved) { if (held < 450) { autoFull(); step(1); flash('hit'); } return; }
    if (Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(dy) * 1.2) { autoFull(); step(dx > 0 ? -1 : 1); flash('hit'); return; }
    if (dy >= 30 && dy > Math.abs(dx) * 1.2) { autoFull(); lastUserScroll = 0; scrollToTop(units[idx]); flash('hit'); setTimeout(padHint, 300); }
  });
  pad.addEventListener('pointercancel', () => { clearTimeout(ppT); pp = null; pad.classList.remove('armed'); padHint(); });
  pad.addEventListener('contextmenu', e => e.preventDefault());
  pad.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); step(1); } });

  /* 버튼 */
  $('bcolor').onclick = () => {
    autoFull();
    const ks = Object.keys(COLORS); cfg.color = ks[(ks.indexOf(cfg.color) + 1) % ks.length]; saveCfg(); ui();
    toast(`형광펜 색: ${COLORS[cfg.color][0]}`, 1200);
  };
  if ($('bfull')) $('bfull').onclick = () => { autoDone = true; setFull(!isFull()); };
  $('bstreak').onclick = () => {
    autoFull();
    streak = !streak; if (streak) mark(idx, true); ui();
    toast(streak ? '연속 칠하기: 넘어가는 문장이 모두 칠해집니다. 다시 누르면 멈춥니다.' : '연속 칠하기를 멈췄습니다.', 1800);
  };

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
<p class="note">터치패드를 길게 누르면 현재 문장을 칠하거나 지웁니다. 연속 버튼을 켜면 넘어가는 문장이 모두 칠해집니다.</p>
<h4>터치패드</h4>
<p class="note" style="margin-top:0">탭 = 다음 · 오른쪽으로 밀기 = 이전(왼쪽 = 다음) · 아래로 밀기 = 현재 문장을 화면 위로 · 길게 누르기 = 형광펜. 본문의 문장을 탭하면 그 문장으로 이동합니다.</p>
<div class="seg" style="margin-top:8px"><button data-hand="left" aria-pressed="${cfg.hand !== 'right'}">왼손</button><button data-hand="right" aria-pressed="${cfg.hand === 'right'}">오른손</button></div>
<p class="note">고른 손 쪽에 터치패드가 놓입니다.</p>
<h4>다음·이전 때 화면 스크롤</h4>
<div class="seg">${[['off', '끄기'], ['edge', '끝에서만'], ['each', '매 문장']].map(([k, n]) => `<button data-scroll="${k}" aria-pressed="${cfg.scroll === k}">${n}</button>`).join('')}</div>
<p class="note">${{ off: '화면은 그대로 두고 현재 문장만 움직입니다. 화면을 넘어가면 터치패드를 아래로 밀어 맞추세요.', edge: '현재 문장이 화면 아래에 닿을 때만 한 번에 넘깁니다.', each: '매 문장 같은 높이에 오도록 화면을 움직입니다.' }[cfg.scroll]}</p>
<h4>본문 링크 (인용·그림·수식 번호)</h4>
<div class="seg">${[['off', '끄기'], ['preview', '미리보기'], ['nav', '원래대로']].map(([k, n]) => `<button data-links="${k}" aria-pressed="${cfg.links === k}">${n}</button>`).join('')}</div>
<p class="note">${{ preview: '누르면 이동하지 않고 아래에 내용을 보여 줍니다. 창의 이동 버튼으로 그 위치로 갈 수 있습니다.', off: '번호를 눌러도 아무 링크도 열지 않고, 일반 글자를 누른 것처럼 처리합니다.', nav: '누르면 원래대로 그 위치로 이동합니다.' }[cfg.links]}</p>
<h4>현재 문장</h4>
<div class="chips">${Object.entries(CUR).map(([k, [n, l, d]]) => `<button data-cur="${k}" aria-pressed="${cfg.cur === k}"><span class="dot" style="background:rgb(${isDark() ? d : l})"></span>${n}</button>`).join('')}</div>
<div class="seg" style="margin-top:8px">${LVL.map((n, i) => `<button data-lvl="${i}" aria-pressed="${cfg.lvl === i}">${n}</button>`).join('')}</div>
<label class="tog">현재 문장 아래 자 선<input type="checkbox" id="cruler" ${cfg.ruler ? 'checked' : ''}></label>
<p class="note">형광펜을 칠한 문장에서는 현재 위치가 밑줄로 표시됩니다.</p>
<h4>보기</h4>
${canFull ? `<label class="tog">첫 탭에서 자동으로 전체 화면<input type="checkbox" id="cauto" ${cfg.autoFull ? 'checked' : ''}></label>
<p class="note">전체 화면 버튼으로 켜고 끕니다. 뒤로 가기 제스처로도 빠져나올 수 있고, 다른 페이지로 가면 풀립니다.</p>` : ''}
<label class="tog">나머지 문장 흐리게<input type="checkbox" id="cdim" ${cfg.dim ? 'checked' : ''}></label>
<label class="tog">넓은 수식·표를 화면 폭에 맞추기<input type="checkbox" id="cfit" ${cfg.fit ? 'checked' : ''}></label>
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
  $('more').onclick = () => $('sheet').hidden ? openMenu() : closeMenu();
  // 메뉴·미리보기 바깥을 눌러 닫은 탭은 닫기만 하고 문장 이동으로 처리하지 않는다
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
    if (t.dataset.i) { closeMenu(); go(+t.dataset.i, 'show'); return; }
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
    if (t.dataset.scroll) { cfg.scroll = t.dataset.scroll; saveCfg(); openMenu(); return; }
    if (t.dataset.links) { cfg.links = t.dataset.links; saveCfg(); openMenu(); return; }
    if (t.dataset.cur) { cfg.cur = t.dataset.cur; saveCfg(); applyTheme(); openMenu(); return; }
    if (t.dataset.lvl) { cfg.lvl = +t.dataset.lvl; saveCfg(); applyTheme(); openMenu(); return; }
    if (t.dataset.hand) { cfg.hand = t.dataset.hand; saveCfg(); ui(); openMenu(); return; }
    if (t.id === 'cx') closeMenu();
  });
  $('sheet').addEventListener('change', e => {
    if (e.target.id === 'cdim') { cfg.dim = e.target.checked; document.documentElement.classList.toggle('pr-dim', cfg.dim); }
    if (e.target.id === 'cruler') { cfg.ruler = e.target.checked; placeRuler(); }
    if (e.target.id === 'cauto') cfg.autoFull = e.target.checked;
    if (e.target.id === 'cfit') { cfg.fit = e.target.checked; fit(); placeRuler(); }
    saveCfg();
  });

  /* 키보드 (PC, 블루투스 페이지 터너) */
  const onKey = e => {
    if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.composedPath()[0] || {}).tagName || '')) return;
    if (!$('sheet').hidden) { if (e.key === 'Escape') closeMenu(); return; }
    if (!$('pv').hidden && e.key === 'Escape') { closePv(); return; }
    const k = e.key;
    if (k === 'ArrowDown' || k === 'j' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) { e.preventDefault(); step(1); }
    else if (k === 'ArrowUp' || k === 'k' || k === 'PageUp' || (k === ' ' && e.shiftKey)) { e.preventDefault(); step(-1); }
    else if (k === 'h') { e.preventDefault(); mark(idx, !data.hl[units[idx].key]); }
    else if (k === 't') { e.preventDefault(); lastUserScroll = 0; scrollToTop(units[idx]); }
  };
  addEventListener('keydown', onKey, true);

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

  /* 본문 탭 = 그 문장으로 이동. 스크롤을 멈추려는 탭, 글자 선택 중의 탭, 링크는 제외한다. */
  let ts = null;
  const readerOn = () => host.style.display !== 'none' && $('sheet').hidden && $('pv').hidden;
  let hintRaf = 0;
  const onScroll = () => {
    if (Date.now() > lastScroll + 120) lastUserScroll = Date.now();
    if (!hintRaf) hintRaf = requestAnimationFrame(() => { hintRaf = 0; padHint(); });
  };
  const onTS = e => {
    ts = null;
    if (Date.now() < swallowUntil && e.touches.length === 1) { swallowUntil = 0; ts = { swallow: true, x: e.touches[0].clientX, y: e.touches[0].clientY, moved: false }; return; }
    if (!readerOn() || e.touches.length > 1 || e.composedPath().includes(host)) return;
    const t = e.touches[0], el = e.target.nodeType === 1 ? e.target : e.target.parentElement;
    ts = { x: t.clientX, y: t.clientY, at: Date.now(), sy: scrollY, moved: false, link: isLink(el),
      fling: Date.now() - lastUserScroll < 150, el, sel: !!String(getSelection() || '') };
  };
  const onTM = e => {
    if (!ts) return;
    const t = e.touches[0];
    if (Math.hypot(t.clientX - ts.x, t.clientY - ts.y) > 10) ts.moved = true;
  };
  const onTE = e => {
    const s = ts; ts = null;
    if (s && s.swallow) { if (!s.moved) e.preventDefault(); return; }
    if (!s || s.link || s.moved) return;
    // 리더가 처리한 탭은 취소해서 Chrome의 '탭하여 검색'(단어 선택 + 검색 패널)이 끼어들지 않게 한다
    if (Date.now() - s.at < 500 && !s.fling && Math.abs(scrollY - s.sy) < 2 && !s.sel && s.el && art.contains(s.el)) {
      e.preventDefault(); autoFull(); jumpTo(unitAt(s.x, s.y, s.el));
    }
  };
  const onTC = () => { ts = null; };
  // PC 마우스 클릭: 그 문장으로 이동
  const onClick = e => {
    if (!readerOn() || e.pointerType !== 'mouse' || e.composedPath().includes(host)) return;
    if (Date.now() < swallowUntil) { swallowUntil = 0; return; }
    if (isLink(e.target)) return;
    if (String(getSelection() || '')) return;
    jumpTo(unitAt(e.clientX, e.clientY, e.target));
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('touchstart', onTS, { passive: true, capture: true });
  addEventListener('touchmove', onTM, { passive: true, capture: true });
  addEventListener('touchend', onTE, { capture: true });
  addEventListener('touchcancel', onTC, { capture: true });
  addEventListener('click', onClick, true);
  const ro = new ResizeObserver(() => placeRuler()); ro.observe(art);
  addEventListener('resize', placeRuler);

  function close() {
    document.removeEventListener('fullscreenchange', onFsChange); setFull(false);
    removeEventListener('keydown', onKey, true); removeEventListener('resize', placeRuler); ro.disconnect();
    removeEventListener('resize', onFitResize); clearTimeout(fitT); unfit();
    removeEventListener('scroll', onScroll); removeEventListener('touchstart', onTS, true); removeEventListener('touchmove', onTM, true);
    removeEventListener('touchend', onTE, true); removeEventListener('touchcancel', onTC, true);
    removeEventListener('click', onLinkClick, true); removeEventListener('click', onClick, true);
    document.removeEventListener('pointerdown', onOutside, true);
    hostRo.disconnect();
    if (vv) { vv.removeEventListener('resize', pin); vv.removeEventListener('scroll', pin); }
    themeMo.disconnect(); mqDark.removeEventListener('change', applyTheme); curCss.remove();
    CSS.highlights.delete('pr-cur'); CSS.highlights.delete('pr-curu'); for (const c in COLORS) CSS.highlights.delete('pr-' + c);
    document.querySelectorAll('.pr-cur,.pr-hy,.pr-hg,.pr-hp').forEach(e => e.classList.remove('pr-cur', 'pr-hy', 'pr-hg', 'pr-hp'));
    document.documentElement.classList.remove('pr-on', 'pr-dim', 'pr-dark');
    host.remove(); ruler.remove(); css.remove();
    delete window.__pr;
  }
  window.__pr = { toggle() { const hide = host.style.display !== 'none'; host.style.display = ruler.style.display = hide ? 'none' : ''; if (!hide) { pin(); placeRuler(); } }, close, units };

  document.documentElement.classList.toggle('pr-dim', cfg.dim);
  fit(); fitW = vv ? vv.width * vv.scale : innerWidth;
  addEventListener('resize', onFitResize);
  paint();
  go(resumed ? idx : firstVisible(), 'show');
})();
