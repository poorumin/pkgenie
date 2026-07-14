import { useState, useRef, useMemo, useEffect } from "react";
import { chatCompletion, LlmError } from "./lib/llm.js";
import { dbAsk } from "./lib/dbAsk.js";
import { toolAsk, TOOL_CATEGORIES } from "./lib/toolAsk.js";
import ResultTable from "./ResultTable.jsx";
import {
  getUsername,
  setUsername as saveUsername,
  listRooms,
  getRoom,
  createRoom,
  addMessage,
  searchRooms,
  renameRoom,
  setPinned,
  deleteRoom,
} from "./lib/history.js";

const css = `
/* 폰트는 self-host. main.jsx 등 엔트리에서 @fontsource(Roboto, Noto Sans KR)를 import 하면
   아래 family 이름으로 로컬 번들 폰트가 적용됨(런타임 외부 호출 없음). */
.pkg-app{position:relative;width:100%;height:100vh;min-height:560px;overflow:hidden;
  background:var(--bg);color:var(--text);
  font-family:'Roboto','Noto Sans KR','Apple SD Gothic Neo','Malgun Gothic',system-ui,-apple-system,'Segoe UI',sans-serif;
  transition:background .3s ease,color .3s ease;-webkit-font-smoothing:antialiased;}
.pkg-glow{position:absolute;inset:0;background:var(--glow),var(--glow2);pointer-events:none;opacity:1;
  transition:background .3s ease,opacity .35s ease;}
.pkg-glow.pkg-glow-off{opacity:0;}

/* theme tokens */
.pkg-app.theme-light{
  --bg:#ffffff;
  --text:#3c4043;
  --greeting:#5b5f66;
  --text-sub:#75797f;
  --icon:#444746;
  --icon-hover-bg:rgba(60,64,67,.08);
  --active-bg:rgba(60,64,67,.10);
  --box-bg:#ffffff;
  --border:#e6e8ee;
  --border-focus:#c9d3ea;
  --pill-border:#d9dce1;
  --panel-bg:#ffffff;
  --panel-shadow:1px 0 0 rgba(0,0,0,.05);
  --box-shadow:0 1px 2px rgba(0,0,0,.05),0 10px 30px rgba(70,100,190,.10);
  --box-shadow-focus:0 1px 2px rgba(0,0,0,.06),0 12px 34px rgba(70,100,190,.16);
  --glow:radial-gradient(56% 44% at 50% 50%,rgba(150,178,255,.55),rgba(170,192,255,.28) 34%,rgba(200,215,255,0) 66%);
  --glow2:radial-gradient(96% 74% at 50% 56%,rgba(210,222,255,.35),rgba(210,222,255,0) 58%);
}
.pkg-app.theme-dark{
  --bg:#0f0f10;
  --text:#e6e6e6;
  --greeting:#c7cacd;
  --text-sub:#9aa0a6;
  --icon:#c4c7c5;
  --icon-hover-bg:rgba(255,255,255,.08);
  --active-bg:rgba(255,255,255,.12);
  --box-bg:#1c1d1f;
  --border:#34363a;
  --border-focus:#4a5b86;
  --pill-border:#42454a;
  --panel-bg:#1b1c1e;
  --panel-shadow:2px 0 22px rgba(0,0,0,.45);
  --box-shadow:0 1px 3px rgba(0,0,0,.5),0 12px 34px rgba(40,70,180,.22);
  --box-shadow-focus:0 1px 3px rgba(0,0,0,.55),0 14px 40px rgba(50,90,210,.30);
  --glow:radial-gradient(56% 44% at 50% 50%,rgba(96,124,240,.42),rgba(96,124,240,.18) 34%,rgba(96,124,240,0) 66%);
  --glow2:radial-gradient(96% 74% at 50% 56%,rgba(70,95,210,.18),rgba(70,95,210,0) 58%);
}

/* topbar */
.pkg-topbar{position:absolute;top:0;left:0;right:0;height:56px;display:flex;align-items:center;
  justify-content:flex-end;padding:0 16px;z-index:5;}
.pkg-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;
  border:none;background:transparent;color:var(--icon);border-radius:50%;cursor:pointer;transition:background .15s ease;}
.pkg-icon-btn:hover{background:var(--icon-hover-bg);}
.pkg-icon-btn:focus-visible{outline:2px solid #4F7CFF;outline-offset:2px;}
.pkg-icon-btn:disabled{opacity:.45;cursor:default;}

/* sidebar / panel */
.pkg-sidebar{position:absolute;left:0;top:0;bottom:0;width:56px;z-index:8;
  background:transparent;box-shadow:none;
  transition:width .8s cubic-bezier(.4,0,.2,1),background .8s ease,box-shadow .8s ease;}
.pkg-sidebar.open{width:280px;background:var(--panel-bg);box-shadow:var(--panel-shadow);}
.pkg-rail{display:flex;flex-direction:column;gap:4px;padding:10px 8px;height:100%;box-sizing:border-box;}

/* 사이드바 닫기 버튼 (열렸을 때 우측 상단) */
.pkg-panel-close{position:absolute;top:14px;right:12px;width:36px;height:36px;border:none;background:transparent;
  color:var(--icon);border-radius:50%;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;
  transition:background .15s ease;z-index:2;}
.pkg-panel-close:hover{background:var(--icon-hover-bg);}
.pkg-panel-close:focus-visible{outline:2px solid #4F7CFF;outline-offset:2px;}
.pkg-sidebar:not(.open) .pkg-panel-close{display:none;}

.pkg-brand{position:relative;display:flex;align-items:center;height:48px;border:none;background:transparent;
  cursor:pointer;padding:0;margin-bottom:8px;color:var(--text);}
.pkg-sidebar:not(.open) .pkg-brand{width:48px;justify-content:center;}
.pkg-sidebar.open .pkg-brand{width:100%;gap:10px;}
.pkg-logo{position:relative;display:flex;align-items:center;justify-content:center;width:48px;height:48px;flex:0 0 auto;
  border-radius:50%;transition:background .15s ease;}
.pkg-logo-img{width:46px;height:46px;border-radius:10px;object-fit:cover;display:block;}
.pkg-modal-logo .pkg-logo-img{width:64px;height:64px;border-radius:14px;}
.pkg-wordmark{font-size:18px;font-weight:600;white-space:nowrap;letter-spacing:0.5px;}
.pkg-sidebar:not(.open) .pkg-wordmark{display:none;}
/* 접힘 상태에서 로고 hover: 패널 열기 아이콘으로 바뀌고 안내 툴팁 표시 */
.pkg-logo-open{position:absolute;inset:0;display:none;align-items:center;justify-content:center;color:var(--icon);}
.pkg-sidebar:not(.open) .pkg-brand:hover .pkg-logo{background:var(--icon-hover-bg);}
.pkg-sidebar:not(.open) .pkg-brand:hover .pkg-logo > svg,
.pkg-sidebar:not(.open) .pkg-brand:hover .pkg-logo > img{visibility:hidden;}
.pkg-sidebar:not(.open) .pkg-brand:hover .pkg-logo-open{display:flex;}
.pkg-brand-tip{position:absolute;left:calc(100% + 14px);top:50%;transform:translateY(-50%);
  background:#202124;color:#fff;padding:7px 12px;border-radius:9px;font-size:13px;font-weight:500;white-space:nowrap;
  opacity:0;pointer-events:none;transition:opacity .12s ease;z-index:30;box-shadow:0 2px 10px rgba(0,0,0,.25);}
.pkg-sidebar:not(.open) .pkg-brand:hover .pkg-brand-tip{opacity:1;}
.pkg-sidebar.open .pkg-brand-tip{display:none;}
/* 접힘 상태 각 아이콘 이름 툴팁 */
.pkg-nav-tip{position:absolute;left:calc(100% + 14px);top:50%;transform:translateY(-50%);
  background:#202124;color:#fff;padding:7px 12px;border-radius:9px;font-size:13px;font-weight:500;white-space:nowrap;
  opacity:0;pointer-events:none;transition:opacity .12s ease;z-index:30;box-shadow:0 2px 10px rgba(0,0,0,.25);}
.pkg-sidebar:not(.open) .pkg-nav:hover .pkg-nav-tip{opacity:1;}
.pkg-sidebar.open .pkg-nav-tip{display:none;}

.pkg-nav{position:relative;display:flex;align-items:center;height:40px;border:none;background:transparent;
  color:var(--text);cursor:pointer;border-radius:22px;overflow:visible;}
.pkg-sidebar:not(.open) .pkg-nav{width:40px;justify-content:center;padding:0;}
.pkg-sidebar.open .pkg-nav{width:100%;justify-content:flex-start;padding:0 10px;gap:12px;}
.pkg-nav:hover{background:var(--icon-hover-bg);}
.pkg-nav.active{background:var(--active-bg);}
/* 접힌 상태의 '새 채팅' 버튼: Gemini처럼 옅은 원형 배경으로 강조 */
.pkg-sidebar:not(.open) .pkg-nav-compose{background:var(--icon-hover-bg);}
.pkg-sidebar:not(.open) .pkg-nav-compose:hover{background:var(--active-bg);}
.pkg-nav:focus-visible{outline:2px solid #4F7CFF;outline-offset:2px;}
.pkg-nav-icon{display:flex;align-items:center;justify-content:center;width:24px;height:24px;flex:0 0 auto;color:var(--icon);}
.pkg-nav-label{font-size:14px;font-weight:500;white-space:nowrap;}
.pkg-sidebar:not(.open) .pkg-nav-label{display:none;}
/* 단축키 힌트: 열린 상태에서 hover 시 우측에 표시 */
.pkg-nav-kbd{margin-left:auto;font-size:11.5px;font-weight:500;color:var(--text-sub);white-space:nowrap;
  opacity:0;transition:opacity .12s ease;}
.pkg-nav:hover .pkg-nav-kbd{opacity:1;}
.pkg-sidebar:not(.open) .pkg-nav-kbd{display:none;}

/* panel body */
.pkg-panel-body{flex:1;min-height:0;overflow-y:auto;margin-top:8px;}
.pkg-section-label{font-size:12px;font-weight:500;color:var(--text-sub);padding:6px 12px 4px;}
/* '최근' 접기/펼치기 헤더 (좌측 정렬) */
.pkg-recent-toggle{display:flex;align-items:center;gap:4px;width:100%;padding:6px 10px 4px;border:none;
  background:transparent;color:var(--text-sub);font-size:12px;font-weight:500;font-family:inherit;cursor:pointer;
  text-align:left;border-radius:8px;}
.pkg-recent-toggle:hover{color:var(--text);}
.pkg-recent-chev{display:flex;align-items:center;color:var(--text-sub);transition:transform .15s ease;}
.pkg-recent-chev.collapsed{transform:rotate(-90deg);}
.pkg-chat-item{position:relative;display:flex;align-items:center;width:100%;border-radius:10px;color:var(--text);}
.pkg-chat-item:hover{background:var(--icon-hover-bg);}
.pkg-chat-item.active{background:var(--active-bg);}
.pkg-chat-open{flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:9px 12px;border:none;
  background:transparent;color:var(--text);font-size:13.5px;cursor:pointer;text-align:left;font-family:inherit;
  white-space:nowrap;overflow:hidden;}
.pkg-chat-open span{overflow:hidden;text-overflow:ellipsis;}
.pkg-pin-badge{display:flex;flex:0 0 auto;color:var(--text-sub);}
.pkg-chat-dots{flex:0 0 auto;width:28px;height:28px;margin-right:6px;border:none;background:transparent;color:var(--icon);
  border-radius:8px;cursor:pointer;display:none;align-items:center;justify-content:center;}
.pkg-chat-item:hover .pkg-chat-dots,.pkg-chat-dots.menuopen{display:inline-flex;}
.pkg-chat-dots:hover{background:var(--active-bg);}
.pkg-room-menu{position:absolute;top:calc(100% - 2px);right:8px;z-index:45;min-width:150px;background:var(--box-bg);
  border:1px solid var(--border);border-radius:12px;box-shadow:var(--box-shadow);padding:6px;}
.pkg-room-menu-item{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border:none;background:transparent;
  border-radius:8px;color:var(--text);font-size:13px;cursor:pointer;text-align:left;font-family:inherit;}
.pkg-room-menu-item:hover{background:var(--icon-hover-bg);}
.pkg-room-menu-item.danger{color:#e5484d;}
.pkg-rename-input{flex:1;min-width:0;margin:4px 8px;padding:6px 10px;border:1px solid var(--border-focus);border-radius:8px;
  background:var(--box-bg);color:var(--text);font-size:13.5px;font-family:inherit;outline:none;}
/* 좌측 하단 사용자 행 */
.pkg-user{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;margin-top:6px;border:none;
  background:transparent;border-radius:10px;color:var(--text);cursor:pointer;font-family:inherit;text-align:left;}
.pkg-user:hover{background:var(--icon-hover-bg);}
.pkg-user-avatar{flex:0 0 auto;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  background:linear-gradient(135deg,#4F7CFF,#8B5CF6);color:#fff;font-size:13px;font-weight:600;text-transform:uppercase;}
.pkg-user-name{flex:1;min-width:0;font-size:13.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.pkg-user-edit{display:flex;flex:0 0 auto;color:var(--text-sub);}
.pkg-sidebar:not(.open) .pkg-user{display:none;}
.pkg-empty{padding:10px 14px;color:var(--text-sub);font-size:13px;}

/* main */
.pkg-main{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;
  justify-content:center;padding:0 20px;z-index:4;
  transition:left .8s cubic-bezier(.4,0,.2,1);}
/* 사이드바가 열리면 메인 영역을 오른쪽으로 밀어 남는 공간 기준으로 중앙 정렬(Gemini 방식) */
.pkg-main.shifted{left:280px;}
.pkg-greeting{margin:0 0 34px;font-size:clamp(30px,4.6vw,46px);font-weight:500;letter-spacing:-0.5px;
  color:var(--greeting);text-align:center;}
.pkg-searchbox{position:relative;display:flex;align-items:center;gap:8px;width:min(800px,94%);background:var(--box-bg);
  border:1px solid var(--border);border-radius:30px;padding:8px 10px 8px 8px;box-shadow:var(--box-shadow);
  transition:background .3s ease,border-color .2s ease,box-shadow .2s ease;}
.pkg-searchbox:focus-within{border-color:var(--border-focus);box-shadow:var(--box-shadow-focus);}
.pkg-input{flex:1;min-width:0;border:none;outline:none;background:transparent;font-size:16px;
  color:var(--text);font-family:inherit;padding:10px 4px;}
.pkg-input::placeholder{color:var(--text-sub);}

/* 채팅 검색 화면 (창 전체 전환) */
.pkg-main.is-search{justify-content:flex-start;padding-top:64px;}
.pkg-searchview{width:min(760px,94%);display:flex;flex-direction:column;gap:20px;min-height:0;flex:1;}
.pkg-searchview-box{display:flex;align-items:center;gap:12px;padding:15px 22px;border-radius:30px;
  background:var(--box-bg);border:1px solid var(--border);box-shadow:var(--box-shadow);color:var(--icon);}
.pkg-searchview-box input{flex:1;min-width:0;border:none;outline:none;background:transparent;font-size:17px;
  color:var(--text);font-family:inherit;}
.pkg-searchview-box input::placeholder{color:var(--text-sub);}
.pkg-searchview-list{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;}
.pkg-result{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;padding:14px 10px;
  border:none;background:transparent;cursor:pointer;text-align:left;font-family:inherit;color:var(--text);border-radius:10px;}
.pkg-result:hover{background:var(--icon-hover-bg);}
.pkg-result-title{font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.pkg-result-date{font-size:13px;color:var(--text-sub);flex:0 0 auto;}

/* chat thread */
.pkg-main.has-thread{justify-content:flex-start;padding:72px 0 22px;}
/* 스크롤 컨테이너는 메인 전체 폭 → 어디서 휠을 굴려도 스크롤, 스크롤바는 창 우측 끝 */
.pkg-thread-scroll{flex:1;min-height:0;width:100%;overflow-y:auto;overflow-x:hidden;}
.pkg-thread-inner{width:min(800px,94%);margin:0 auto;display:flex;flex-direction:column;gap:14px;padding:8px 0 18px;}
.pkg-msg{display:flex;}
.pkg-msg.user{justify-content:flex-end;}
.pkg-msg.assistant{justify-content:flex-start;}
.pkg-bubble{max-width:80%;padding:11px 15px;border-radius:18px;font-size:15px;line-height:1.55;
  white-space:pre-wrap;word-break:break-word;}
.pkg-msg.user .pkg-bubble{background:linear-gradient(135deg,#4F7CFF,#8B5CF6);color:#fff;border-bottom-right-radius:6px;}
.pkg-msg.assistant .pkg-bubble{background:var(--box-bg);border:1px solid var(--border);color:var(--text);
  border-bottom-left-radius:6px;box-shadow:var(--box-shadow);}
.pkg-typing{color:var(--text-sub);}
.pkg-bubble-wide{max-width:100%;width:100%;box-sizing:border-box;}
/* 데이터 조회 결과 표 */
.pkg-result-block{margin-top:10px;}
.pkg-table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:10px;}
.pkg-table{border-collapse:collapse;width:100%;font-size:13px;}
.pkg-table th,.pkg-table td{padding:8px 10px;text-align:left;white-space:nowrap;border-bottom:1px solid var(--border);}
.pkg-table th{background:var(--panel-bg);font-weight:600;color:var(--text);position:sticky;top:0;}
.pkg-table td{color:var(--text);}
.pkg-table tr:last-child td{border-bottom:none;}
.pkg-table-meta{font-size:12px;color:var(--text-sub);}
.pkg-result-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px;}
.pkg-dl-btn{border:1px solid var(--border);background:var(--box-bg);color:var(--text);font-size:12.5px;font-weight:500;
  padding:5px 12px;border-radius:8px;cursor:pointer;font-family:inherit;transition:background .15s ease;}
.pkg-dl-btn:hover{background:var(--icon-hover-bg);}
.pkg-sql{margin-top:8px;}
.pkg-sql-toggle{border:none;background:transparent;color:#4F7CFF;font-size:12.5px;font-weight:500;cursor:pointer;
  padding:2px 0;font-family:inherit;}
.pkg-sql-toggle:hover{text-decoration:underline;}
.pkg-sql-code{margin:6px 0 0;padding:10px 12px;background:var(--panel-bg);border:1px solid var(--border);
  border-radius:8px;font-size:12.5px;font-family:var(--mono,ui-monospace,Consolas,monospace);color:var(--text);
  white-space:pre-wrap;word-break:break-word;overflow-x:auto;}
.pkg-error{align-self:center;max-width:82%;padding:10px 14px;border-radius:12px;
  background:rgba(220,60,60,.10);border:1px solid rgba(220,60,60,.35);color:#c0392b;font-size:13.5px;line-height:1.5;}

/* category selector */
.pkg-cat-wrap{position:relative;flex:0 0 auto;}
.pkg-model{display:inline-flex;align-items:center;gap:5px;height:36px;padding:0 12px;
  border:1px solid var(--pill-border);border-radius:18px;background:transparent;color:var(--text);
  font-size:13.5px;font-weight:500;cursor:pointer;font-family:inherit;transition:background .15s ease;white-space:nowrap;}
.pkg-model:hover{background:var(--icon-hover-bg);}
.pkg-backdrop{position:fixed;inset:0;z-index:25;}
/* 카테고리 메뉴: 아래로 열림 */
.pkg-cat-menu{position:absolute;top:calc(100% + 8px);right:0;min-width:190px;background:var(--box-bg);
  border:1px solid var(--border);border-radius:14px;box-shadow:var(--box-shadow);padding:6px;z-index:30;}
.pkg-cat-item{display:flex;align-items:center;gap:8px;width:100%;padding:9px 10px;border:none;background:transparent;
  border-radius:9px;color:var(--text);font-size:14px;cursor:pointer;text-align:left;font-family:inherit;}
.pkg-cat-item:hover{background:var(--icon-hover-bg);}
.pkg-cat-item.sel{background:var(--active-bg);}
.pkg-cat-check{width:18px;height:18px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;color:#4F7CFF;}

.pkg-send{flex:0 0 auto;width:36px;height:36px;border-radius:50%;border:none;cursor:pointer;
  display:inline-flex;align-items:center;justify-content:center;color:#fff;
  background:linear-gradient(135deg,#4F7CFF,#8B5CF6);transition:filter .15s ease;}
.pkg-send:hover{filter:brightness(1.05);}
.pkg-send:disabled{opacity:.4;cursor:default;}
.pkg-send:focus-visible{outline:2px solid #4F7CFF;outline-offset:2px;}
.pkg-stop{flex:0 0 auto;width:36px;height:36px;border-radius:50%;border:1px solid var(--pill-border);cursor:pointer;
  display:inline-flex;align-items:center;justify-content:center;color:var(--icon);background:transparent;transition:background .15s ease;}
.pkg-stop:hover{background:var(--icon-hover-bg);}

/* + 추가 메뉴: 아래로 열림 (box-in-box) */
/* 대화창(입력창이 하단)에서는 +/카테고리 메뉴가 위로 열림 */
.pkg-searchbox-bottom .pkg-add-menu{top:auto;bottom:calc(100% + 8px);}
.pkg-searchbox-bottom .pkg-cat-menu{top:auto;bottom:calc(100% + 8px);}
.pkg-add-menu{position:absolute;top:calc(100% + 8px);left:4px;min-width:230px;background:var(--box-bg);
  border:1px solid var(--border);border-radius:16px;box-shadow:var(--box-shadow);padding:8px;z-index:40;}
.pkg-menu-row{position:relative;display:flex;align-items:center;gap:12px;width:100%;height:44px;padding:0 12px;
  border:none;background:transparent;border-radius:10px;color:var(--text);font-size:14px;cursor:pointer;
  text-align:left;font-family:inherit;white-space:nowrap;}
.pkg-menu-row:hover{background:var(--icon-hover-bg);}
.pkg-menu-ic{display:flex;align-items:center;justify-content:center;width:22px;flex:0 0 auto;color:var(--icon);}
.pkg-menu-label{flex:1;}
.pkg-menu-chev,.pkg-menu-ext{display:flex;align-items:center;color:var(--text-sub);flex:0 0 auto;}
.pkg-has-sub{position:relative;}
.pkg-has-sub:hover > .pkg-menu-row{background:var(--icon-hover-bg);}
.pkg-submenu{position:absolute;left:100%;top:-8px;padding-left:8px;display:none;z-index:41;}
.pkg-has-sub:hover .pkg-submenu{display:block;}
.pkg-submenu-inner{min-width:210px;background:var(--box-bg);border:1px solid var(--border);
  border-radius:16px;box-shadow:var(--box-shadow);padding:8px;}

/* 이름 입력 모달 */
.pkg-modal-backdrop{position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;
  background:rgba(0,0,0,.28);padding:20px;}
.pkg-modal{width:min(420px,94%);background:var(--box-bg);border:1px solid var(--border);border-radius:20px;
  box-shadow:var(--box-shadow);padding:28px 26px;text-align:center;}
.pkg-modal-logo{display:flex;justify-content:center;margin-bottom:12px;}
.pkg-modal-title{margin:0 0 6px;font-size:20px;font-weight:600;color:var(--text);}
.pkg-modal-desc{margin:0 0 18px;font-size:14px;color:var(--text-sub);}
.pkg-modal-input{width:100%;box-sizing:border-box;padding:12px 14px;border:1px solid var(--border);border-radius:12px;
  background:var(--panel-bg);color:var(--text);font-size:15px;font-family:inherit;outline:none;margin-bottom:14px;}
.pkg-modal-input:focus{border-color:var(--border-focus);}
.pkg-modal-btn{width:100%;padding:12px;border:none;border-radius:12px;cursor:pointer;color:#fff;font-size:15px;
  font-weight:600;font-family:inherit;background:linear-gradient(135deg,#4F7CFF,#8B5CF6);transition:filter .15s ease;}
.pkg-modal-btn:hover{filter:brightness(1.05);}
.pkg-modal-btn:disabled{opacity:.5;cursor:default;}

@media (prefers-reduced-motion:reduce){.pkg-app *{transition:none !important;}}
`;

// VITE_ENABLE_DB=true 일 때만 '데이터 조회'(dev 서버 /db 미들웨어 필요) 노출. 정적 배포(Vercel)에서는 숨김.
const DB_ENABLED = import.meta.env.VITE_ENABLE_DB === "true";
const CATEGORIES = DB_ENABLED
  ? ["통합", "데이터 조회", "설비 효율", "FDC 분석", "수율 분석", "공정 레시피"]
  : ["통합", "설비 효율", "FDC 분석", "수율 분석", "공정 레시피"];

// 카테고리별 시스템 프롬프트. 부서 어시스턴트 성격을 좁혀 준다.
const SYSTEM_BASE =
  "당신은 반도체 패키지 부서 전용 어시스턴트 '패키지니'입니다. 한국어로 간결하고 정확하게 답합니다. 회사 내부 데이터는 외부로 유출하지 않습니다.";
const CATEGORY_HINTS = {
  "통합": "",
  "데이터 조회": "",
  "설비 효율": " 현재 주제: 설비 효율(OEE, 가동률, 다운타임) 분석.",
  "FDC 분석": " 현재 주제: FDC(Fault Detection and Classification) 알람·트렌드 분석.",
  "수율 분석": " 현재 주제: 공정 수율 및 불량 요인 분석.",
  "공정 레시피": " 현재 주제: 공정 레시피 파라미터 비교·검토.",
};

// 도구 레지스트리: 항목만 추가하면 + 메뉴 > 도구 서브메뉴에 자동 노출됨.
const TOOLS = [
  { id: "fdc", name: "FDC Simulator", url: "/tools/fdc-simulator/index.html", icon: <IconActivity /> },
  { id: "paper", name: "논문조회", url: "https://spkg1.vercel.app", icon: <IconDoc /> },
];

function ChipLogo() {
  const pins = [8.4, 11.25, 14.1];
  return (
    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="pkgChip" x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#4F7CFF" />
          <stop offset="0.5" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#22C3E6" />
        </linearGradient>
      </defs>
      <g fill="url(#pkgChip)">
        {pins.map((y) => (
          <rect key={`l${y}`} x="2" y={y} width="3" height="1.5" rx="0.75" />
        ))}
        {pins.map((y) => (
          <rect key={`r${y}`} x="19" y={y} width="3" height="1.5" rx="0.75" />
        ))}
        {pins.map((x) => (
          <rect key={`t${x}`} x={x} y="2" width="1.5" height="3" rx="0.75" />
        ))}
        {pins.map((x) => (
          <rect key={`b${x}`} x={x} y="19" width="1.5" height="3" rx="0.75" />
        ))}
      </g>
      <rect x="5" y="5" width="14" height="14" rx="3.5" fill="url(#pkgChip)" />
      <rect x="7.6" y="7.6" width="8.8" height="8.8" rx="2.2" fill="#ffffff" fillOpacity="0.18" />
      <circle cx="9.4" cy="9.4" r="1.05" fill="#ffffff" fillOpacity="0.9" />
    </svg>
  );
}

// 브랜드 로고: public/packagenie-logo.png 가 있으면 그 이미지를, 없으면 기본 SVG(ChipLogo)로 폴백.
function BrandMark() {
  const [failed, setFailed] = useState(false);
  if (failed) return <ChipLogo />;
  return (
    <img
      className="pkg-logo-img"
      src="/packagenie-logo.png"
      alt="PACKAGENIE"
      onError={() => setFailed(true)}
    />
  );
}

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

function IconPencil() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3z" />
      <path d="M13.5 6.5l3 3" />
    </svg>
  );
}

function IconSearch() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function IconChevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7" />
    </svg>
  );
}

function IconChatBubble() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l.9-4.4A8 8 0 1 1 20 12z" />
    </svg>
  );
}

function IconSend() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

function IconStop() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2.5" />
    </svg>
  );
}

function IconSun() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19" />
    </svg>
  );
}

function IconMoon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3 6.6 6.6 0 0 0 21 12.8z" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

// 사이드바 닫기 아이콘: 패널 + 왼쪽 화살표(접기). 벡터라 고해상도로 선명하게 표시됨.
function IconPanelClose() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
      <path d="M16.5 9.5L14 12l2.5 2.5" />
    </svg>
  );
}

// 사이드바 열기 아이콘: 패널 + 오른쪽 화살표(펼치기).
function IconPanelOpen() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
      <path d="M13.5 9.5L16 12l-2.5 2.5" />
    </svg>
  );
}

function IconTool() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

function IconChevronRight() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function IconExternal() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M14 4h6v6" />
      <path d="M20 4l-8.5 8.5" />
      <path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
    </svg>
  );
}

function IconActivity() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M3 12h4l2.5-7 5 14 2.5-7h4" />
    </svg>
  );
}

function IconDots() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

function IconShare() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
    </svg>
  );
}

function IconEdit() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3z" />
      <path d="M13.5 6.5l3 3" />
    </svg>
  );
}

function IconPin() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M9 4h6l-1 6 3 3H7l3-3-1-6z" />
      <path d="M12 16v4" />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

function IconDoc() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" {...line} aria-hidden="true">
      <path d="M6 2h8l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" />
      <path d="M14 2v4h4" />
      <path d="M8 13h8M8 17h6" />
    </svg>
  );
}

function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// ResultTable · downloadCsv · Plotly 차트는 ./ResultTable.jsx 로 분리됨.

// 대화방 날짜 라벨: 오늘 / 어제 / M월 D일
function formatDate(ts) {
  const d = new Date(ts);
  const now = new Date();
  const same = (a, b) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, now)) return "오늘";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (same(d, y)) return "어제";
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

export default function App() {
  const [theme, setTheme] = useState(() =>
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
  );
  const themeManual = useRef(false); // 사용자가 수동 토글하면 OS 자동추종 중단
  const [value, setValue] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const [searchMode, setSearchMode] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("통합");
  const [catOpen, setCatOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [messages, setMessages] = useState([]); // { id, role: 'user'|'assistant', content }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [username, setUsername] = useState(() => getUsername());
  const [needName, setNeedName] = useState(() => !getUsername());
  const [nameInput, setNameInput] = useState("");
  const [rooms, setRooms] = useState(() => listRooms());
  const [currentRoomId, setCurrentRoomId] = useState(null);
  const [recentOpen, setRecentOpen] = useState(true);
  const [roomMenuId, setRoomMenuId] = useState(null); // ⋯ 메뉴가 열린 대화방
  const [editingRoomId, setEditingRoomId] = useState(null); // 이름변경 중인 대화방
  const [editingTitle, setEditingTitle] = useState("");
  const [editName, setEditName] = useState(false); // 사용자명 수정 모달 열림
  const inputRef = useRef(null);
  const threadRef = useRef(null);
  const searchInputRef = useRef(null);
  const abortRef = useRef(null);

  const isDark = theme === "dark";
  const hasText = value.trim().length > 0;
  const hasThread = messages.length > 0;

  // OS/브라우저 다크·라이트 설정을 따라간다(사용자가 상단 버튼으로 수동 전환하기 전까지).
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e) => {
      if (!themeManual.current) setTheme(e.matches ? "dark" : "light");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // 검색 결과: 로컬 이력(제목+메시지)에서 실시간 필터. query가 바뀌면 즉시 갱신.
  const searchResults = useMemo(() => searchRooms(query), [query, rooms]);

  // 단축키: 사이드 패널이 열려 있을 때만. Ctrl+Shift+O 새 대화, Ctrl+Shift+K 검색.
  useEffect(() => {
    const onKey = (e) => {
      if (!panelOpen) return;
      if (!(e.ctrlKey && e.shiftKey)) return;
      const k = e.key.toLowerCase();
      if (k === "o") {
        e.preventDefault();
        if (abortRef.current) abortRef.current.abort();
        setCurrentRoomId(null);
        setMessages([]);
        setError(null);
        setValue("");
        setSearchMode(false);
        setQuery("");
        if (inputRef.current) inputRef.current.focus();
      } else if (k === "k") {
        e.preventDefault();
        setPanelOpen(true);
        setSearchMode(true);
        requestAnimationFrame(() => {
          if (searchInputRef.current) searchInputRef.current.focus();
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelOpen]);

  const scrollToBottom = () => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  // 모델 전송: 사용자 메시지 추가 → 저장 → 모델 호출 → 답변 추가·저장.
  const send = async () => {
    const text = value.trim();
    if (!text || loading) return;

    setError(null);
    const base = messages;
    const userMsg = { id: newId(), role: "user", content: text };
    setMessages([...base, userMsg]);
    setValue("");
    setLoading(true);
    requestAnimationFrame(scrollToBottom);

    const controller = new AbortController();
    abortRef.current = controller;

    const systemPrompt = SYSTEM_BASE + (CATEGORY_HINTS[category] || "");
    const payload = [
      { role: "system", content: systemPrompt },
      ...base.map(({ role, content }) => ({ role, content })),
      { role: "user", content: text },
    ];

    let roomId = currentRoomId;
    if (!roomId) {
      roomId = createRoom();
      setCurrentRoomId(roomId);
    }
    addMessage(roomId, "user", text);
    setRooms(listRooms());

    try {
      if (category === "데이터 조회") {
        const res = await dbAsk(text, { signal: controller.signal });
        const aMsg = {
          id: newId(),
          role: "assistant",
          content: "",
          data: { sql: res.sql, columns: res.columns, rows: res.rows, rowCount: res.row_count, chart: res.chart },
        };
        setMessages((cur) => [...cur, aMsg]);
        addMessage(roomId, "assistant", "");
      } else if (DB_ENABLED && TOOL_CATEGORIES.includes(category)) {
        // tool-calling 모드: 모델이 함수를 고르면 표/차트, 일반 질문이면 텍스트 답변.
        const res = await toolAsk(text, {
          category,
          systemPrompt,
          history: base.map(({ role, content }) => ({ role, content })),
          signal: controller.signal,
        });
        if (res.data) {
          setMessages((cur) => [...cur, { id: newId(), role: "assistant", content: "", data: res.data }]);
          addMessage(roomId, "assistant", "");
        } else {
          setMessages((cur) => [...cur, { id: newId(), role: "assistant", content: res.content }]);
          addMessage(roomId, "assistant", res.content);
        }
      } else {
        const { content } = await chatCompletion(payload, { signal: controller.signal });
        setMessages((cur) => [...cur, { id: newId(), role: "assistant", content }]);
        addMessage(roomId, "assistant", content);
      }
      setRooms(listRooms());
    } catch (err) {
      const msg = err instanceof LlmError ? err.message : (err && err.message) || "알 수 없는 오류가 발생했습니다.";
      setError(msg);
    } finally {
      setLoading(false);
      abortRef.current = null;
      requestAnimationFrame(scrollToBottom);
    }
  };

  const stop = () => {
    if (abortRef.current) abortRef.current.abort();
  };

  const onInputKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  // 메인으로 이동(현재 대화방 비우고 랜딩 표시).
  const goHome = () => {
    if (abortRef.current) abortRef.current.abort();
    setCurrentRoomId(null);
    setMessages([]);
    setError(null);
    setValue("");
    setSearchMode(false);
  };

  const handleNewChat = () => {
    goHome();
    setQuery("");
    if (inputRef.current) inputRef.current.focus();
  };

  // 로고/패키지니 클릭: 열려 있으면 메인으로, 닫혀 있으면 사이드바 열기.
  const handleBrand = () => {
    if (panelOpen) goHome();
    else setPanelOpen(true);
  };

  // 채팅 검색: 창 전체를 검색 화면으로 전환(토글).
  const handleChatSearch = () => {
    if (searchMode) {
      setSearchMode(false);
      return;
    }
    setPanelOpen(true);
    setSearchMode(true);
    requestAnimationFrame(() => {
      if (searchInputRef.current) searchInputRef.current.focus();
    });
  };

  const openRoom = (id) => {
    const r = getRoom(id);
    if (!r) return;
    setCurrentRoomId(id);
    setMessages(r.messages.map((m) => ({ id: m.id, role: m.role, content: m.content })));
    setError(null);
    setSearchMode(false);
    setQuery("");
    requestAnimationFrame(scrollToBottom);
  };

  const submitName = () => {
    const clean = nameInput.trim();
    if (!clean) return;
    const saved = saveUsername(clean);
    setUsername(saved);
    setNeedName(false);
    setEditName(false);
    setNameInput("");
    if (inputRef.current) inputRef.current.focus();
  };

  const openNameEdit = () => {
    setNameInput(username);
    setEditName(true);
  };

  const toggleTheme = () => {
    themeManual.current = true;
    setTheme(isDark ? "light" : "dark");
  };

  // 대화방 ⋯ 메뉴 동작
  const shareRoom = (id) => {
    setRoomMenuId(null);
    const r = getRoom(id);
    if (!r) return;
    const text =
      `[${r.title || "대화"}]\n\n` +
      r.messages.map((m) => `${m.role === "user" ? "나" : "패키지니"}: ${m.content}`).join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => alert("대화 내용을 클립보드에 복사했어요."),
        () => alert("복사에 실패했습니다."),
      );
    } else {
      alert("이 브라우저에서는 복사를 지원하지 않습니다.");
    }
  };

  const startRename = (r) => {
    setRoomMenuId(null);
    setEditingRoomId(r.id);
    setEditingTitle(r.title || "");
  };

  const commitRename = () => {
    if (!editingRoomId) return;
    renameRoom(editingRoomId, editingTitle);
    setEditingRoomId(null);
    setEditingTitle("");
    setRooms(listRooms());
  };

  const togglePin = (r) => {
    setRoomMenuId(null);
    setPinned(r.id, !r.pinned);
    setRooms(listRooms());
  };

  const removeRoom = (id) => {
    setRoomMenuId(null);
    deleteRoom(id);
    if (id === currentRoomId) goHome();
    setRooms(listRooms());
  };

  const onNameKeyDown = (e) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submitName();
    }
  };

  const openTool = (url) => {
    window.open(url, "_blank", "noopener,noreferrer");
    setMenuOpen(false);
  };

  return (
    <div className={`pkg-app ${isDark ? "theme-dark" : "theme-light"}`}>
      <style>{css}</style>
      <div className={`pkg-glow ${hasThread || searchMode ? "pkg-glow-off" : ""}`} />

      <header className="pkg-topbar">
        <button
          className="pkg-icon-btn"
          aria-label={isDark ? "라이트 모드로 전환" : "다크 모드로 전환"}
          onClick={toggleTheme}
        >
          {isDark ? <IconSun /> : <IconMoon />}
        </button>
      </header>

      <nav className={`pkg-sidebar ${panelOpen ? "open" : ""}`} aria-label="주 메뉴">
        {panelOpen && (
          <button className="pkg-panel-close" onClick={() => setPanelOpen(false)} aria-label="사이드바 닫기">
            <IconPanelClose />
          </button>
        )}
        <div className="pkg-rail">
          <button className="pkg-brand" onClick={handleBrand} aria-label={panelOpen ? "메인으로" : "사이드바 열기"}>
            <span className="pkg-logo">
              <BrandMark />
              <span className="pkg-logo-open">
                <IconPanelOpen />
              </span>
            </span>
            <span className="pkg-wordmark">PACKAGENIE</span>
            <span className="pkg-brand-tip">사이드바 열기</span>
          </button>

          <button className="pkg-nav pkg-nav-compose" onClick={handleNewChat} aria-label="새 채팅">
            <span className="pkg-nav-icon">
              <IconPencil />
            </span>
            <span className="pkg-nav-label">새 채팅</span>
            <span className="pkg-nav-kbd">Ctrl+Shift+O</span>
            <span className="pkg-nav-tip">새 채팅</span>
          </button>

          <button
            className={`pkg-nav ${searchMode ? "active" : ""}`}
            onClick={handleChatSearch}
            aria-label="채팅 검색"
          >
            <span className="pkg-nav-icon">
              <IconSearch />
            </span>
            <span className="pkg-nav-label">채팅 검색</span>
            <span className="pkg-nav-kbd">Ctrl+Shift+K</span>
            <span className="pkg-nav-tip">채팅 검색</span>
          </button>

          {panelOpen && (
            <div className="pkg-panel-body">
              <button
                className="pkg-recent-toggle"
                onClick={() => setRecentOpen((o) => !o)}
                aria-expanded={recentOpen}
              >
                <span className={`pkg-recent-chev ${recentOpen ? "" : "collapsed"}`}>
                  <IconChevron />
                </span>
                <span>최근</span>
              </button>
              {recentOpen &&
                (rooms.length ? (
                  rooms.map((r) => (
                    <div
                      key={r.id}
                      className={`pkg-chat-item ${r.id === currentRoomId ? "active" : ""}`}
                    >
                      {editingRoomId === r.id ? (
                        <input
                          className="pkg-rename-input"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitRename();
                            else if (e.key === "Escape") setEditingRoomId(null);
                          }}
                          onBlur={commitRename}
                          autoFocus
                        />
                      ) : (
                        <button
                          className="pkg-chat-open"
                          onClick={() => openRoom(r.id)}
                          title={r.title || "새 대화"}
                        >
                          {r.pinned && (
                            <span className="pkg-pin-badge">
                              <IconPin />
                            </span>
                          )}
                          <IconChatBubble />
                          <span>{r.title || "새 대화"}</span>
                        </button>
                      )}
                      <button
                        className={`pkg-chat-dots ${roomMenuId === r.id ? "menuopen" : ""}`}
                        aria-label="더보기"
                        onClick={() => setRoomMenuId(roomMenuId === r.id ? null : r.id)}
                      >
                        <IconDots />
                      </button>
                      {roomMenuId === r.id && (
                        <>
                          <div className="pkg-backdrop" onClick={() => setRoomMenuId(null)} />
                          <div className="pkg-room-menu" role="menu">
                            <button className="pkg-room-menu-item" onClick={() => shareRoom(r.id)}>
                              <IconShare />
                              <span>공유</span>
                            </button>
                            <button className="pkg-room-menu-item" onClick={() => startRename(r)}>
                              <IconEdit />
                              <span>이름 변경</span>
                            </button>
                            <button className="pkg-room-menu-item" onClick={() => togglePin(r)}>
                              <IconPin />
                              <span>{r.pinned ? "고정 해제" : "고정"}</span>
                            </button>
                            <button
                              className="pkg-room-menu-item danger"
                              onClick={() => removeRoom(r.id)}
                            >
                              <IconTrash />
                              <span>삭제</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="pkg-empty">대화 이력이 없습니다</div>
                ))}
            </div>
          )}

          {panelOpen && (
            <button className="pkg-user" onClick={openNameEdit} aria-label="사용자명 수정">
              <span className="pkg-user-avatar">{(username || "U").slice(0, 1)}</span>
              <span className="pkg-user-name">{username || "이름 설정"}</span>
              <span className="pkg-user-edit">
                <IconEdit />
              </span>
            </button>
          )}
        </div>
      </nav>

      <main
        className={`pkg-main ${panelOpen ? "shifted" : ""} ${searchMode ? "is-search" : ""} ${hasThread && !searchMode ? "has-thread" : ""}`}
      >
        {searchMode ? (
          <div className="pkg-searchview">
            <div className="pkg-searchview-box">
              <IconSearch />
              <input
                ref={searchInputRef}
                placeholder="채팅 검색"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                aria-label="채팅 검색"
              />
            </div>
            <div className="pkg-searchview-list">
              <div className="pkg-section-label">최근</div>
              {searchResults.length ? (
                searchResults.map((r) => (
                  <button key={r.id} className="pkg-result" onClick={() => openRoom(r.id)}>
                    <span className="pkg-result-title">{r.title || "새 대화"}</span>
                    <span className="pkg-result-date">{formatDate(r.updatedAt)}</span>
                  </button>
                ))
              ) : (
                <div className="pkg-empty">검색 결과가 없습니다</div>
              )}
            </div>
          </div>
        ) : hasThread ? (
          <div className="pkg-thread-scroll" ref={threadRef}>
            <div className="pkg-thread-inner">
              {messages.map((m) => (
                <div key={m.id} className={`pkg-msg ${m.role}`}>
                  <div className={`pkg-bubble ${m.data ? "pkg-bubble-wide" : ""}`}>
                    {m.content}
                    {m.data && <ResultTable data={m.data} username={username} />}
                  </div>
                </div>
              ))}
              {loading && (
                <div className="pkg-msg assistant">
                  <div className="pkg-bubble pkg-typing">응답 생성 중…</div>
                </div>
              )}
              {error && <div className="pkg-error">{error}</div>}
            </div>
          </div>
        ) : (
          <h1 className="pkg-greeting">{username ? `${username}님 안녕하세요.` : "안녕하세요."}</h1>
        )}

        {!searchMode && (
          <div className={`pkg-searchbox ${hasThread ? "pkg-searchbox-bottom" : ""}`}>
            <button
              className="pkg-icon-btn"
              aria-label={menuOpen ? "메뉴 닫기" : "추가"}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((o) => !o)}
            >
              {menuOpen ? <IconClose /> : <IconPlus />}
            </button>
            {menuOpen && (
              <>
                <div className="pkg-backdrop" onClick={() => setMenuOpen(false)} />
                <div className="pkg-add-menu" role="menu">
                  <div className="pkg-has-sub">
                    <button className="pkg-menu-row" aria-haspopup="menu">
                      <span className="pkg-menu-ic">
                        <IconTool />
                      </span>
                      <span className="pkg-menu-label">도구</span>
                      <span className="pkg-menu-chev">
                        <IconChevronRight />
                      </span>
                    </button>
                    <div className="pkg-submenu">
                      <div className="pkg-submenu-inner">
                        {TOOLS.map((t) => (
                          <button key={t.id} className="pkg-menu-row" onClick={() => openTool(t.url)}>
                            <span className="pkg-menu-ic">{t.icon}</span>
                            <span className="pkg-menu-label">{t.name}</span>
                            <span className="pkg-menu-ext">
                              <IconExternal />
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
            <input
              ref={inputRef}
              className="pkg-input"
              placeholder={category === "데이터 조회" ? "데이터에 대해 질문하기 (예: 지난주 EQ001 가동률)" : "패키지니에게 물어보기"}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={onInputKeyDown}
              aria-label="메시지 입력"
            />
            <div className="pkg-cat-wrap">
              <button className="pkg-model" onClick={() => setCatOpen((o) => !o)} aria-label="카테고리 선택">
                <span>{category}</span>
                <IconChevron />
              </button>
              {catOpen && (
                <>
                  <div className="pkg-backdrop" onClick={() => setCatOpen(false)} />
                  <div className="pkg-cat-menu" role="listbox">
                    {CATEGORIES.map((c) => (
                      <button
                        key={c}
                        className={`pkg-cat-item ${c === category ? "sel" : ""}`}
                        onClick={() => {
                          setCategory(c);
                          setCatOpen(false);
                        }}
                      >
                        <span className="pkg-cat-check">{c === category ? <IconCheck /> : null}</span>
                        {c}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            {loading ? (
              <button className="pkg-stop" onClick={stop} aria-label="생성 중단">
                <IconStop />
              </button>
            ) : (
              <button className="pkg-send" onClick={send} aria-label="보내기" disabled={!hasText}>
                <IconSend />
              </button>
            )}
          </div>
        )}
      </main>

      {(needName || editName) && (
        <div
          className="pkg-modal-backdrop"
          onClick={editName ? () => setEditName(false) : undefined}
        >
          <div className="pkg-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pkg-modal-logo">
              <BrandMark />
            </div>
            <h2 className="pkg-modal-title">
              {editName ? "사용자명 변경" : "패키지니에 오신 것을 환영합니다"}
            </h2>
            <p className="pkg-modal-desc">
              {editName ? "새로 사용할 이름을 입력하세요." : "처음 오셨네요. 사용하실 이름을 알려주세요."}
            </p>
            <input
              className="pkg-modal-input"
              placeholder="이름 입력"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={onNameKeyDown}
              autoFocus
              aria-label="사용자 이름"
            />
            <button className="pkg-modal-btn" onClick={submitName} disabled={!nameInput.trim()}>
              {editName ? "저장" : "시작하기"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
