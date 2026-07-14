import { useState, useRef, useEffect } from "react";

// Plotly 는 무겁고 사내(오프라인/CDN 차단) 환경도 고려해 CDN이 아니라 번들로 포함하되,
// 첫 차트를 볼 때만 로드(지연 로딩)한다.
let _plotly = null;
function loadPlotly() {
  if (!_plotly) _plotly = import("plotly.js-dist-min").then((m) => m.default || m);
  return _plotly;
}

const TYPE_LABEL = { bar: "막대", line: "라인", scatter: "스캐터", pie: "파이" };
const CHART_TYPES = ["bar", "line", "scatter", "pie"];
const PIE_COLORS = ["#4F7CFF", "#8B5CF6", "#22C3E6", "#34D399", "#F59E0B", "#EF4444", "#A78BFA", "#10B981"];

const chartCss = `
.pkg-rec{margin:2px 0 10px;font-size:14px;color:var(--text);line-height:1.55;}
.pkg-rec b{font-weight:600;}
.pkg-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;}
.pkg-chip{border:1px solid var(--border);background:var(--box-bg);color:var(--text);font-size:12.5px;font-weight:500;
  padding:7px 14px;border-radius:16px;cursor:pointer;font-family:inherit;transition:background .15s ease,border-color .15s ease;}
.pkg-chip:hover{background:var(--icon-hover-bg);}
.pkg-chip.active{background:linear-gradient(135deg,#4F7CFF,#8B5CF6);color:#fff;border-color:transparent;}
.pkg-plot{width:100%;min-height:340px;}
`;

// 결과를 CSV로 내려받기(엑셀에서 바로 열림). 한글 깨짐 방지용 BOM 포함.
function downloadCsv(columns, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))];
  const csv = "﻿" + lines.join("\r\n"); // BOM: 엑셀 한글 깨짐 방지
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const pad = (n) => String(n).padStart(2, "0");
  const t = new Date();
  const name = `조회결과_${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}_${pad(t.getHours())}${pad(t.getMinutes())}.csv`;
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Plotly 차트 렌더 (지연 로딩)
function Plot({ rows, type }) {
  const ref = useRef(null);
  useEffect(() => {
    let disposed = false;
    let inst = null;
    const el = ref.current;
    loadPlotly().then((Plotly) => {
      inst = Plotly;
      if (disposed || !el) return;
      const x = rows.map((r) => r[0]);
      const y = rows.map((r) => (typeof r[1] === "number" ? r[1] : Number(r[1])));
      const color = "#4F7CFF";
      let traces;
      if (type === "pie") {
        traces = [{ type: "pie", labels: x.map(String), values: y, marker: { colors: PIE_COLORS } }];
      } else if (type === "line") {
        traces = [{ type: "scatter", mode: "lines+markers", x, y, line: { color, width: 2 }, marker: { color } }];
      } else if (type === "scatter") {
        traces = [{ type: "scatter", mode: "markers", x, y, marker: { color, size: 9 } }];
      } else {
        traces = [{ type: "bar", x, y, marker: { color } }];
      }
      const layout = {
        margin: { t: 10, r: 12, b: 52, l: 56 },
        height: 340,
        paper_bgcolor: "rgba(0,0,0,0)",
        plot_bgcolor: "rgba(0,0,0,0)",
        font: { family: "'Noto Sans KR', system-ui, sans-serif", size: 12 },
        xaxis: { automargin: true },
        yaxis: { automargin: true },
        showlegend: type === "pie",
      };
      Plotly.react(el, traces, layout, { displayModeBar: false, responsive: true });
    });
    return () => {
      disposed = true;
      if (inst && el) inst.purge(el);
    };
  }, [rows, type]);
  return <div ref={ref} className="pkg-plot" />;
}

function Table({ columns, shown }) {
  return (
    <div className="pkg-table-wrap">
      <table className="pkg-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j}>{cell === null ? "" : String(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 데이터 조회 결과: 추천 문구 + 선택 버튼(누르기 전엔 아무것도 안 그림) + CSV/SQL
export default function ResultTable({ data, username }) {
  const { columns = [], rows = [], sql = "", rowCount = 0, chart = { type: "none" } } = data || {};
  const rec = chart && CHART_TYPES.includes(chart.type) ? chart.type : null;
  const [showSql, setShowSql] = useState(false);
  // 차트 가능하면 선택 전까지 'none'(아무것도 안 그림). 불가능하면 바로 표.
  const [view, setView] = useState(rec ? "none" : "table");
  const shown = rows.slice(0, 100);

  return (
    <div className="pkg-result-block">
      <style>{chartCss}</style>

      {rec && (
        <>
          <div className="pkg-rec">
            {username ? `${username}님, ` : ""}제가 추천하는 방식은 <b>{TYPE_LABEL[rec]}차트</b>예요. 원하시면 다른 방식으로도 보여드릴게요.
          </div>
          <div className="pkg-chips">
            {CHART_TYPES.map((t) => (
              <button
                key={t}
                className={`pkg-chip ${view === t ? "active" : ""}`}
                onClick={() => setView(t)}
              >
                {TYPE_LABEL[t]}
                {t === rec ? " (추천)" : ""}
              </button>
            ))}
            <button
              className={`pkg-chip ${view === "table" ? "active" : ""}`}
              onClick={() => setView("table")}
            >
              표
            </button>
          </div>
        </>
      )}

      {view === "table" && columns.length > 0 && <Table columns={columns} shown={shown} />}
      {CHART_TYPES.includes(view) && <Plot rows={rows} type={view} />}

      {view !== "none" && (
        <div className="pkg-result-foot">
          <span className="pkg-table-meta">
            {rowCount}행{rowCount > 100 ? " (100행까지 표시)" : ""}
          </span>
          {rows.length > 0 && (
            <button className="pkg-dl-btn" onClick={() => downloadCsv(columns, rows)}>
              CSV 다운로드
            </button>
          )}
        </div>
      )}
      {view !== "none" && sql && (
        <div className="pkg-sql">
          <button className="pkg-sql-toggle" onClick={() => setShowSql((s) => !s)}>
            {showSql ? "생성된 SQL 숨기기" : "생성된 SQL 보기"}
          </button>
          {showSql && <pre className="pkg-sql-code">{sql}</pre>}
        </div>
      )}
    </div>
  );
}
