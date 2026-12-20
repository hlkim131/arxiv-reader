// 북마클릿 본체 로더. Android Chrome 북마크 URL은 5,000자까지만 받으므로 본체는 GitHub에서 불러온다.
// 저장해 둔 코드가 있으면 바로 실행하고, 최신 코드는 뒤에서 받아 다음 실행에 쓴다 (오프라인에서도 동작).
(() => {
  if (window.__pr) { window.__pr.toggle(); return; }
  const K = 'pr:code', U = 'https://raw.githubusercontent.com/hlkim131/arxiv-reader/main/dist/reader.min.js';
  const run = c => { const s = document.createElement('script'); s.textContent = c; document.body.append(s); s.remove(); };
  let cached = null;
  try { cached = localStorage.getItem(K); } catch {}
  if (cached) run(cached);
  fetch(U + '?t=' + Date.now(), { cache: 'no-store' })
    .then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
    .then(c => {
      try { localStorage.setItem(K, c); } catch {}
      if (!cached) run(c);
    })
    .catch(() => { if (!cached) alert('리더 코드를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 실행하세요.'); });
})();
