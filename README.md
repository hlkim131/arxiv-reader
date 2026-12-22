# arxiv-reader

arXiv HTML 논문(`arxiv.org/html/…`)을 한 문장씩 짚어 가며 읽고 형광펜을 칠하는 북마클릿. Android Chrome에서 쓰려고 만들었다.

- 원문 페이지의 스타일과 DOM은 바꾸지 않는다. 문장은 `Range`로 다루고, 칠하기는 [CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API)로 한다. 컨트롤러는 Shadow DOM 안에 둔다.
- 본문 링크(인용·그림·수식·절 번호): 끄기(기본, 글자처럼 처리) · 미리보기(작은 창 + 이동 버튼) · 원래대로. 바깥 사이트 링크는 그대로.
- 전체 화면: 리더가 처리한 첫 탭에서 자동으로 켠다(`cfg.autoFull`, 기본 켜짐). 사용자가 나가면 그 실행에서는 다시 켜지 않는다. 메뉴 버튼으로 켜고 끈다.
- 넓은 수식·표 맞추기(기본 켜짐): 본문 단보다 넓은 수식·표·그림을 72%까지는 `zoom`으로 줄이고, 더 넓으면 그 요소만 가로 스크롤(`.pr-wide`). 페이지 폭이 화면 폭과 같아진다.
- 문장으로 이동: 컨트롤러 모드는 문장 탭, 제스처 모드는 다른 문장 길게 누르기.
- 하단 컨트롤러(기본): 다음 · 형광펜(탭: 현재 문장, 길게: 연속 칠하기) · 이전 · 메뉴. 기본은 왼손 배치이고, 오른손을 고르면 좌우가 바뀐다.
- 제스처 모드: 탭 = 다음, 오른쪽으로 밀기 = 이전(왼쪽 = 다음), 현재 문장 길게 = 형광펜, 다른 문장 길게 = 이동. 링크, 스크롤 직후의 탭, 화면 가장자리·가로 스크롤 영역에서 시작한 밀기는 무시한다. 메뉴는 구석의 작은 알약 버튼.
- 메뉴: 형광펜 색, 연속 칠하기, 현재 문장 색·진하기(다크 모드는 arXiv 테마 버튼을 따라 별도 색), 조작 방식, 손, 흐리게, 자 선(기본 꺼짐), 끝에서만 스크롤(기본)·매 문장 스크롤, 목록, 마크다운/백업 복사, 복원.
- 키보드·페이지 터너: ↓ J PageDown Space 다음, ↑ K PageUp 이전, H 형광펜.
- 읽던 위치와 칠한 문장은 arxiv.org의 localStorage에 논문 버전별로 저장한다.

## 구조

| 파일 | 역할 |
|---|---|
| `reader.js` | 리더 본체 소스 |
| `loader.js` | 북마클릿 로더. Android Chrome 북마크 URL은 5,000자까지만 받으므로, 본체는 `dist/reader.min.js`를 GitHub raw에서 받아 실행한다. 받아 둔 코드로 먼저 실행하고 최신본은 다음 실행에 쓴다. |
| `build.mjs` | `node build.mjs` → `dist/reader.min.js`, `dist/bookmarklet.txt`, `install/index.html` |
| `install.template.html` | 설치 안내 페이지 템플릿 |

## 설치

`dist/bookmarklet.txt`의 내용을 북마크 URL로 저장하고(이름 예: `rd`), arXiv HTML 논문 페이지의 주소창에 이름을 입력해 북마크 제안을 눌러 실행한다. Android Chrome은 북마크 목록에서 눌러서는 실행되지 않는다.
