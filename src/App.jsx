import { useState, useMemo, useEffect, useRef } from "react";

const SK = {
  current: "sklad_v6_current", previous: "sklad_v6_previous",
  dateC: "sklad_v6_date_current", dateP: "sklad_v6_date_previous",
  positions: "sklad_v6_positions",
};
function save(key, data) { try { localStorage.setItem(key, JSON.stringify(data)); } catch(e) {} }
function load(key) { try { const d = localStorage.getItem(key); return d ? JSON.parse(d) : null; } catch(e) { return null; } }

function parseCSV(text) {
  const lines = text.trim().split("\n").filter(l => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].replace(/^\uFEFF/, "").split(",").map(h => h.trim().replace(/^"|"$/g, ""));
  return lines.slice(1).map(line => {
    const vals = []; let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') { inQ = !inQ; continue; }
      if (line[i] === "," && !inQ) { vals.push(cur.trim()); cur = ""; continue; }
      cur += line[i];
    }
    vals.push(cur.trim());
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] || ""; });
    return obj;
  }).filter(r => r["Item ID"]);
}

function runABC(rows) {
  const items = rows.map(r => ({
    id: r["Item ID"] || "",
    ean: r["ean"] || "",
    name: r["Product Name"] || "",
    size: r["Size"] && r["Size"] !== "null" ? r["Size"] : "",
    brand: r["Brand"] || "",
    qtySold28D: parseFloat(r["Qty Sold 28D"]) || 0,
    qtyInStock: parseFloat(r["Qty In Stock"]) || 0,
    daysSupplied: parseFloat(r["Days Supplied"]) || 0,
    sales28D: parseFloat(r["Sales 28D"]) || 0,
    sales180D: parseFloat(r["Sales 180D"]) || 0,
    listed: r["Listed"] || "",
    listedDaysAgo: (() => {
      try {
        const d = r["Listed"];
        if (!d || d === "null") return null;
        const parts = d.split(". ");
        if (parts.length === 3) {
          const date = new Date(parts[2], parts[1]-1, parts[0]);
          return Math.floor((new Date() - date) / (1000*60*60*24));
        }
        return null;
      } catch(e) { return null; }
    })(),
  })).sort((a, b) => b.qtySold28D - a.qtySold28D);

  const totalSales = items.reduce((s, i) => s + i.qtySold28D, 0);
  let cumSum = 0;

  return items.map((item, i) => {
    const prevCumPct = totalSales > 0 ? cumSum / totalSales : 1;
    cumSum += item.qtySold28D;

    let category;
    // Check if new product (listed in last 30 days)
    const isNewProduct = item.listedDaysAgo !== null && item.listedDaysAgo <= 30;
    // A+ always wins for top 40
    if (i < 40) {
      category = "A+";
    } else if (prevCumPct < 0.40) {
      category = "A";
    } else if (prevCumPct < 0.60) {
      category = "B+";
    } else if (prevCumPct < 0.80) {
      category = "B";
    } else if (item.qtySold28D > 0) {
      category = "C+";
    } else if (item.sales180D === 0 && !isNewProduct) {
      category = "D"; // completely dead - no sales in 180D and not new
    } else {
      category = "C"; // sold in 180D, or new product
    }

    return {
      ...item, category, rank: i + 1,
      isTop40: i < 40,
      isFloorC: i < 3268,
    };
  });
}

function compareReports(current, previous) {
  if (!previous?.length) return current.map(i => ({ ...i, prevCategory: null, change: "new", wasTop40: false }));
  const prevMap = {};
  previous.forEach(p => { prevMap[p.id + "_" + (p.size||"")] = p; });
  return current.map(item => {
    const prev = prevMap[item.id + "_" + (item.size||"")];
    if (!prev) return { ...item, prevCategory: null, change: "new", wasTop40: false };
    const r = { "A+":1, "A":2, "B+":3, "B":4, "C+":5, "C":6, "D":7 };
    const change = prev.category === item.category ? "same" : r[item.category] < r[prev.category] ? "upgraded" : "downgraded";
    return { ...item, prevCategory: prev.category, prevRank: prev.rank, change, wasTop40: prev.isTop40 || false };
  });
}

const CAT = {
  "A+": { bg: "#FEF3C7", color: "#92400E", border: "#F59E0B", badgeBg: "#F59E0B", badgeColor: "#000", emoji: "🏆", zone: "PALETA", zoneDetail: "Paletová zóna — absolutní priorita" },
  "A":  { bg: "#DCFCE7", color: "#14532D", border: "#22C55E", badgeBg: "#16A34A", badgeColor: "#fff", emoji: "⭐", zone: "PATRO C · ZLATÁ ZÓNA", zoneDetail: "Police 7, 8, 9 — výška očí" },
  "B+": { bg: "#EFF6FF", color: "#1E40AF", border: "#60A5FA", badgeBg: "#2563EB", badgeColor: "#fff", emoji: "📦", zone: "PATRO C", zoneDetail: "Police 4–12 — primárně přízemí" },
  "B":  { bg: "#F5F3FF", color: "#5B21B6", border: "#A78BFA", badgeBg: "#7C3AED", badgeColor: "#fff", emoji: "📋", zone: "PATRO C nebo B", zoneDetail: "Dle dostupnosti místa" },
  "C+": { bg: "#FFF7ED", color: "#9A3412", border: "#FDBA74", badgeBg: "#EA580C", badgeColor: "#fff", emoji: "🔄", zone: "PATRO A nebo B", zoneDetail: "Prodává se pomalu" },
  "C":  { bg: "#F1F5F9", color: "#475569", border: "#CBD5E1", badgeBg: "#94A3B8", badgeColor: "#fff", emoji: "💤", zone: "PATRO A", zoneDetail: "0 ks za 28D — zvážit slevu" },
  "D":  { bg: "#FFF1F2", color: "#9F1239", border: "#FDA4AF", badgeBg: "#E11D48", badgeColor: "#fff", emoji: "☠️", zone: "LIKVIDACE", zoneDetail: "Sales 180D = 0 — mrtvé zásoby" },
};

function CatBadge({ cat, large }) {
  const s = CAT[cat] || CAT["C"];
  return (
    <span style={{ background: s.badgeBg, color: s.badgeColor, borderRadius: 6, fontWeight: 900, fontSize: large ? 15 : 11, padding: large ? "3px 12px" : "2px 6px", display: "inline-flex", alignItems: "center", flexShrink: 0, whiteSpace: "nowrap" }}>{s.label || cat}</span>
  );
}

function ChangePill({ change, prevCategory, category }) {
  if (!change || change === "same" || change === "new") return null;
  const up = change === "upgraded";
  return (
    <span style={{ background: up ? "#DCFCE7" : "#FEE2E2", color: up ? "#15803D" : "#DC2626", border: `1px solid ${up ? "#86EFAC" : "#FCA5A5"}`, borderRadius: 6, fontSize: 10, fontWeight: 800, padding: "2px 7px", display: "inline-flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
      {up ? "▲" : "▼"} {prevCategory}→{category}
    </span>
  );
}

// ── EXCEL EXPORT ────────────────────────────────
function exportToExcel(items) {
  const zones = {
    "A+": "Paleta", "A": "Patro C - zlata zona (police 7-9)",
    "B+": "Patro C (police 4-12)", "B": "Patro C nebo B",
    "C+": "Patro A nebo B", "C": "Patro A - zvazit slevu", "D": "Likvidace"
  };
  const headers = ["Poradi","Kategorie","ID","EAN","Nazev","Velikost","Znacka","Prodano 28D","Na sklade","Prodeje 28D Kc","Prodeje 180D Kc","Umisteni"];
  let csv = "\uFEFF" + headers.join(";") + "\n";
  // Sort: A+ first, then A, B+, B, C+, C, D
  const catOrder = {"A+":1,"A":2,"B+":3,"B":4,"C+":5,"C":6,"D":7};
  const sorted = [...items].sort((a,b) => (catOrder[a.category]||9)-(catOrder[b.category]||9));
  sorted.forEach(item => {
    csv += [
      item.rank, item.category, item.id, item.ean,
      "\"" + (item.name||"").replace(/\"/g,"'") + "\"",
      item.size || "", item.brand || "",
      item.qtySold28D, item.qtyInStock,
      (item.sales28D||0).toFixed(2),
      (item.sales180D||0).toFixed(2),
      zones[item.category] || ""
    ].join(";") + "\n";
  });
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const date = new Date().toLocaleDateString("cs-CZ").replace(/\./g,"-");
  a.href = url; a.download = "sklad-abc-" + date + ".csv";
  a.click(); URL.revokeObjectURL(url);
}


function ImportTab({ onImport, hasPrevious, currentDate, previousDate }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [rowCount, setRowCount] = useState(0);
  const [parsed, setParsed] = useState(null);
  const fileRef = useRef();

  function handleFile(e) {
    const file = e.target.files[0]; if (!file) return;
    setFileName(file.name); setError("");
    const reader = new FileReader();
    reader.onload = ev => { const rows = parseCSV(ev.target.result); setRowCount(rows.length); setParsed(rows); if (!rows.length) setError("Soubor neobsahuje platná data."); };
    reader.readAsText(file, "UTF-8");
  }

  function handleImport() {
    if (!parsed) { setError("Vyberte CSV soubor."); return; }
    setLoading(true);
    setTimeout(() => { onImport(runABC(parsed), new Date().toLocaleDateString("cs-CZ")); setLoading(false); }, 400);
  }

  const catDefs = [
    { cat: "A+", desc: "Top 40 SKU", detail: "Palety — absolutní priorita", count: "40 SKU" },
    { cat: "A",  desc: "Do 40 % prodejů", detail: "Patro C — zlatá zóna (police 7–9)", count: "~558 SKU" },
    { cat: "B+", desc: "40–60 % prodejů", detail: "Patro C primárně", count: "~877 SKU" },
    { cat: "B",  desc: "60–80 % prodejů", detail: "Patro C nebo B", count: "~1 793 SKU" },
    { cat: "C+", desc: "Prodává se (nad 80 %)", detail: "Patro A nebo B", count: "~4 502 SKU" },
    { cat: "C",  desc: "0 ks za 28D, má 180D", detail: "Patro A — zvážit slevu", count: "~13 367 SKU" },
    { cat: "D",  desc: "Sales 180D = 0", detail: "Mrtvé zásoby — likvidace", count: "~3 321 SKU" },
  ];

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "24px 0" }}>
      <div style={{ textAlign: "center", marginBottom: 20 }}>
        <div style={{ fontSize: 36 }}>📦</div>
        <h2 style={{ fontSize: 22, fontWeight: 900, margin: "8px 0 4px", color: "#1E293B" }}>Nahrát Sales Report</h2>
        <p style={{ color: "#64748B", fontSize: 14, margin: 0 }}>Procurement Report Summary z ERP — každý týden</p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 20 }}>
        {catDefs.map(({ cat, desc, detail, count }) => {
          const s = CAT[cat];
          return (
            <div key={cat} style={{ display: "flex", alignItems: "center", gap: 10, background: s.bg, border: `1px solid ${s.border}`, borderRadius: 10, padding: "9px 12px" }}>
              <CatBadge cat={cat} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: s.color }}>{s.emoji} {desc}</div>
                <div style={{ fontSize: 11, color: "#64748B" }}>{detail}</div>
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#94A3B8" }}>{count}</div>
            </div>
          );
        })}
      </div>

      {hasPrevious && (
        <div style={{ background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 12, padding: "12px 16px", marginBottom: 10, display: "flex", gap: 10, alignItems: "center" }}>
          <span>✅</span><div><div style={{ fontWeight: 700, fontSize: 13, color: "#15803D" }}>Předchozí report · {previousDate}</div><div style={{ fontSize: 11, color: "#64748B" }}>Použit pro srovnání změn</div></div>
        </div>
      )}
      {currentDate && (
        <div style={{ background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 12, padding: "12px 16px", marginBottom: 14, display: "flex", gap: 10, alignItems: "center" }}>
          <span>📊</span><div><div style={{ fontWeight: 700, fontSize: 13, color: "#92400E" }}>Aktuální report · {currentDate}</div><div style={{ fontSize: 11, color: "#64748B" }}>Nahrajte nový pro aktualizaci</div></div>
        </div>
      )}

      <div onClick={() => fileRef.current?.click()} style={{ border: "2px dashed #CBD5E1", borderRadius: 14, padding: "32px 24px", textAlign: "center", cursor: "pointer", background: "#F8FAFC", marginBottom: 12 }}
        onMouseEnter={e => e.currentTarget.style.borderColor = "#6366F1"} onMouseLeave={e => e.currentTarget.style.borderColor = "#CBD5E1"}>
        <div style={{ fontSize: 32, marginBottom: 6 }}>📂</div>
        {fileName ? (<><div style={{ fontWeight: 800, fontSize: 15, color: "#1E293B" }}>{fileName}</div><div style={{ color: "#16A34A", fontSize: 14, marginTop: 4, fontWeight: 700 }}>{rowCount.toLocaleString()} SKU načteno ✓</div></>)
          : (<><div style={{ fontWeight: 700, fontSize: 15, color: "#475569" }}>Klikněte pro výběr CSV souboru</div><div style={{ color: "#94A3B8", fontSize: 12, marginTop: 4 }}>Procurement Report Summary by Item</div></>)}
        <input ref={fileRef} type="file" accept=".csv" style={{ display: "none" }} onChange={handleFile} />
      </div>

      {error && <div style={{ background: "#FEE2E2", border: "1px solid #FCA5A5", borderRadius: 10, padding: "10px 14px", color: "#DC2626", fontSize: 13, marginBottom: 10 }}>⚠️ {error}</div>}

      <button onClick={handleImport} disabled={loading || !fileName} style={{ width: "100%", padding: "15px", borderRadius: 12, border: "none", background: loading || !fileName ? "#E2E8F0" : "#4F46E5", color: loading || !fileName ? "#94A3B8" : "#fff", fontWeight: 900, fontSize: 16, cursor: loading || !fileName ? "not-allowed" : "pointer", letterSpacing: 1 }}>
        {loading ? "⏳ Zpracovávám..." : "⚡ SPUSTIT ABC ANALÝZU"}
      </button>
    </div>
  );
}

function Top40Tab({ items, positions, setPositions }) {
  const top40 = useMemo(() => items.filter(i => i.category === 'A+').slice(0, 40), [items]);
  const doneCount = useMemo(() => top40.filter(i => positions[i.id+"_"+(i.size||"")]?.status === "done").length, [top40, positions]);
  const positionedCount = useMemo(() => top40.filter(i => positions[i.id+"_"+(i.size||"")]?.status === "positioned").length, [top40, positions]);
  const vacateCount = useMemo(() => Object.entries(positions).filter(([key, p]) => p.position && !top40.find(i => (i.id+"_"+(i.size||"")) === key)).length, [top40, positions]);

  function update(key, field, value, item) {
    setPositions(prev => {
      const updated = { ...prev, [key]: { ...prev[key], [field]: value, wasTop40: true, lastSeen: new Date().toLocaleDateString("cs-CZ"), itemName: item.name, itemSize: item.size } };
      save(SK.positions, updated); return updated;
    });
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 900, margin: 0, color: "#1E293B" }}>🏆 Top 40 — kategorie A+</h2>
          <p style={{ margin: "2px 0 0", fontSize: 13, color: "#64748B" }}>Paletová zóna — absolutní priorita</p>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 26, fontWeight: 900, color: "#4F46E5" }}>{doneCount}/40</div>
          <div style={{ fontSize: 11, color: "#94A3B8" }}>dokončeno</div>
        </div>
      </div>

      <div style={{ height: 8, background: "#E2E8F0", borderRadius: 99, overflow: "hidden", marginBottom: 12 }}>
        <div style={{ height: "100%", width: `${(doneCount/40)*100}%`, background: "#4F46E5", borderRadius: 99, transition: "width 0.5s" }} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 12 }}>
        {[
          { label: "Nezpracováno", value: 40-doneCount-positionedCount, bg: "#F1F5F9", color: "#475569" },
          { label: "📍 Zapsána pozice", value: positionedCount, bg: "#EFF6FF", color: "#2563EB" },
          { label: "✅ Přesunuto", value: doneCount, bg: "#F0FDF4", color: "#16A34A" },
        ].map(({ label, value, bg, color }) => (
          <div key={label} style={{ background: bg, borderRadius: 10, padding: "10px 8px", textAlign: "center" }}>
            <div style={{ fontSize: 20, fontWeight: 900, color }}>{value}</div>
            <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 2 }}>{label}</div>
          </div>
        ))}
      </div>

      {vacateCount > 0 && (
        <div style={{ background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 10, padding: "10px 14px", marginBottom: 12, display: "flex", gap: 8, alignItems: "center" }}>
          <span>🔔</span><div style={{ fontSize: 13, color: "#92400E", fontWeight: 700 }}>{vacateCount} produkt(ů) opustilo Top 40 — zvažte uvolnění paletové pozice</div>
        </div>
      )}

      <div style={{ fontSize: 11, color: "#64748B", marginBottom: 6, fontWeight: 700 }}>
        {top40.length === 0 ? "⚠️ Žádné produkty — nahrajte CSV přes Import" : `${top40.length} produktů k přesunu na palety`}
      </div>
      {top40.filter(i => i.qtyInStock >= 0 && i.qtyInStock < 10).length > 0 && (
        <div style={{ background: "#FEF3C7", border: "1px solid #F59E0B", borderRadius: 12, padding: "12px 16px", marginBottom: 12, display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 20 }}>⚠️</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: 13, color: "#92400E" }}>
              {top40.filter(i => i.qtyInStock >= 0 && i.qtyInStock < 10).length} paletových produktů má méně než 10 ks!
            </div>
            <div style={{ fontSize: 11, color: "#92400E" }}>Doplňte zásoby z regálu na paletu co nejdříve</div>
          </div>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: "62vh", overflowY: "auto", paddingRight: 4 }}>
        {top40.map((item, i) => {
          const key = (item.id || i) + "_" + (item.size || "");
          const p = positions[key] || {};
          const isDone = p.status === "done";
          const isPos = p.status === "positioned";
          const itemName = item.name || item["Product Name"] || item.Název || "Produkt " + (i+1);
          const itemId = item.id || item["Item ID"] || "";
          const itemSize = item.size || item["Size"] || "";
          const itemQty = item.qtySold28D || item["Qty Sold 28D"] || 0;
          return (
            <div key={key + i} style={{ background: isDone ? "#F0FDF4" : isPos ? "#EFF6FF" : "#fff", border: `1px solid ${isDone ? "#86EFAC" : isPos ? "#93C5FD" : "#E2E8F0"}`, borderRadius: 12, overflow: "hidden", opacity: isDone ? 0.75 : 1, minHeight: 80 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 13px 7px" }}>
                <div style={{ fontWeight: 900, fontSize: 13, color: "#F59E0B", minWidth: 28 }}>#{i+1}</div>
                <CatBadge cat="A+" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 700, fontSize: 13, color: isDone ? "#94A3B8" : "#1E293B", textDecoration: isDone ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{itemName}</span>
                    <ChangePill change={item.change} prevCategory={item.prevCategory} category={item.category} />
                  </div>
                  <div style={{ fontSize: 11, color: "#94A3B8", fontFamily: "monospace", marginTop: 1 }}>{item.id}{item.size ? ` · ${item.size}` : ""}</div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div style={{ fontWeight: 900, fontSize: 15, color: "#F59E0B" }}>{itemQty}</div>
                  <div style={{ fontSize: 9, color: "#94A3B8" }}>ks/28D</div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0, borderLeft: "1px solid #E2E8F0", paddingLeft: 10 }}>
                  <div style={{ fontWeight: 900, fontSize: 15, color: item.qtyInStock < 10 ? "#DC2626" : item.qtyInStock < 30 ? "#F59E0B" : "#16A34A" }}>{item.qtyInStock}</div>
                  <div style={{ fontSize: 9, color: "#94A3B8" }}>na skladě</div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 13px 11px" }}>
                <span style={{ fontSize: 13 }}>📍</span>
                <input type="text" value={p.position || ""} onChange={e => update(key, "position", e.target.value, item)} placeholder="Zapsat pozici (např. Paleta-42)"
                  style={{ flex: 1, border: `1px solid ${p.position ? "#93C5FD" : "#E2E8F0"}`, borderRadius: 7, padding: "6px 9px", fontSize: 12, fontFamily: "monospace", outline: "none", background: "#F8FAFC", color: "#1E293B" }} />
                <button onClick={() => update(key, "status", isPos ? "none" : "positioned", item)}
                  style={{ width: 34, height: 34, borderRadius: 7, border: "none", cursor: "pointer", background: isPos ? "#2563EB" : "#F1F5F9", fontSize: 15, flexShrink: 0 }}>📍</button>
                <button onClick={() => update(key, "status", isDone ? "none" : "done", item)}
                  style={{ width: 34, height: 34, borderRadius: 7, border: "none", cursor: "pointer", background: isDone ? "#16A34A" : "#F1F5F9", fontSize: 15, flexShrink: 0 }}>✅</button>
              </div>
              {(isDone || isPos) && p.lastSeen && <div style={{ padding: "0 13px 9px", fontSize: 10, color: "#94A3B8" }}>Aktualizováno {p.lastSeen}</div>}
              {item.qtyInStock >= 0 && item.qtyInStock < 10 && p.stockAction !== "keep" && p.stockAction !== "free" && (
                <div style={{ margin: "0 13px 10px", background: "#FEF3C7", border: "1px solid #F59E0B", borderRadius: 8, padding: "10px 12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                    <span style={{ fontSize: 16 }}>⚠️</span>
                    <div style={{ fontWeight: 800, fontSize: 12, color: "#92400E" }}>PRODÁVANÝ PRODUKT DOCHÁZÍ — pouze {item.qtyInStock} ks!</div>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button onClick={() => update(key, "stockAction", "keep", item)} style={{ flex: 1, padding: "7px 8px", borderRadius: 7, border: "1px solid #22C55E", background: "#F0FDF4", color: "#15803D", fontWeight: 700, fontSize: 11, cursor: "pointer" }}>
                      ✅ Zboží dorazí do týdne — nechat pozici
                    </button>
                    <button onClick={() => update(key, "stockAction", "free", item)} style={{ flex: 1, padding: "7px 8px", borderRadius: 7, border: "1px solid #FCA5A5", background: "#FEF2F2", color: "#DC2626", fontWeight: 700, fontSize: 11, cursor: "pointer" }}>
                      🔄 Zboží nedorazí — uvolnit pozici
                    </button>
                  </div>
                </div>
              )}
              {item.qtyInStock >= 0 && item.qtyInStock < 10 && p.stockAction === "keep" && (
                <div style={{ margin: "0 13px 10px", background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 8, padding: "8px 12px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span>✅</span>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#15803D" }}>Zboží dorazí — pozice rezervována</div>
                  </div>
                  <button onClick={() => update(key, "stockAction", null, item)} style={{ fontSize: 10, color: "#94A3B8", background: "none", border: "none", cursor: "pointer" }}>změnit</button>
                </div>
              )}
              {item.qtyInStock >= 0 && item.qtyInStock < 10 && p.stockAction === "free" && (
                <div style={{ margin: "0 13px 10px", background: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: 8, padding: "8px 12px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span>🔄</span>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#DC2626" }}>Pozice bude uvolněna pro jiný produkt</div>
                  </div>
                  <button onClick={() => update(key, "stockAction", null, item)} style={{ fontSize: 10, color: "#94A3B8", background: "none", border: "none", cursor: "pointer" }}>změnit</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 8, fontSize: 11, color: "#94A3B8", display: "flex", gap: 14 }}><span>📍 = zapsána pozice</span><span>✅ = zkontrolováno & přesunuto</span></div>
    </div>
  );
}

function ChangesTab({ items, hasPrevious, previousDate, currentDate, positions }) {
  const upgraded = useMemo(() => items.filter(i => i.change === "upgraded"), [items]);
  const downgraded = useMemo(() => items.filter(i => i.change === "downgraded"), [items]);
  const vacate = useMemo(() => Object.entries(positions)
    .filter(([key, p]) => p.position && !items.find(i => (i.id+"_"+(i.size||"")) === key && i.isTop40))
    .map(([key, p]) => ({ key, ...p, currentItem: items.find(i => (i.id+"_"+(i.size||"")) === key) })), [positions, items]);

  if (!hasPrevious && !vacate.length) return (
    <div style={{ textAlign: "center", padding: "60px 24px" }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>🕐</div>
      <div style={{ fontWeight: 700, fontSize: 16, color: "#1E293B" }}>Zatím nemáme předchozí report</div>
      <div style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>Příští týden uvidíte co se změnilo.</div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 900, margin: "0 0 4px", color: "#1E293B" }}>📈 Změny oproti minulému týdnu</h2>
        {hasPrevious && <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>{previousDate} → {currentDate}</p>}
      </div>

      {vacate.length > 0 && (
        <div>
          <div style={{ fontWeight: 800, fontSize: 12, color: "#D97706", letterSpacing: 1, marginBottom: 8 }}>🔔 UVOLNIT PALETOVOU POZICI ({vacate.length})</div>
          {vacate.map(p => (
            <div key={p.key} style={{ background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 10, padding: "11px 13px", display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
              <span>📍</span>
              <div style={{ flex: 1 }}><div style={{ fontWeight: 700, fontSize: 13, color: "#1E293B" }}>{p.itemName}{p.itemSize ? ` · ${p.itemSize}` : ""}</div><div style={{ fontSize: 11, color: "#64748B" }}>Pozice: <span style={{ fontFamily: "monospace", color: "#D97706", fontWeight: 700 }}>{p.position}</span> · Již není A+</div></div>
              {p.currentItem && <CatBadge cat={p.currentItem.category} />}
            </div>
          ))}
        </div>
      )}

      {hasPrevious && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div style={{ background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 12, padding: 14, textAlign: "center" }}>
              <div style={{ fontSize: 20 }}>📈</div>
              <div style={{ fontSize: 30, fontWeight: 900, color: "#16A34A" }}>{upgraded.length}</div>
              <div style={{ fontSize: 12, color: "#64748B" }}>Povýšeno</div>
            </div>
            <div style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: 12, padding: 14, textAlign: "center" }}>
              <div style={{ fontSize: 20 }}>📉</div>
              <div style={{ fontSize: 30, fontWeight: 900, color: "#DC2626" }}>{downgraded.length}</div>
              <div style={{ fontSize: 12, color: "#64748B" }}>Sníženo</div>
            </div>
          </div>

          {upgraded.length > 0 && (
            <div>
              <div style={{ fontWeight: 800, fontSize: 12, color: "#16A34A", letterSpacing: 1, marginBottom: 7 }}>📈 POVÝŠENO ({upgraded.length})</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 5, maxHeight: 220, overflowY: "auto" }}>
                {upgraded.map(item => (
                  <div key={item.id+(item.size||"")} style={{ background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 9, padding: "9px 13px", display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 3 }}><CatBadge cat={item.prevCategory} /><span style={{ color: "#16A34A", fontWeight: 900 }}>▲</span><CatBadge cat={item.category} /></div>
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700, fontSize: 13, color: "#1E293B", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</div><div style={{ fontSize: 11, color: "#94A3B8", fontFamily: "monospace" }}>{item.id}{item.size ? ` · ${item.size}` : ""}</div></div>
                    <div style={{ fontWeight: 900, color: "#16A34A", fontFamily: "monospace", flexShrink: 0 }}>{item.qtySold28D} ks</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {downgraded.length > 0 && (
            <div>
              <div style={{ fontWeight: 800, fontSize: 12, color: "#DC2626", letterSpacing: 1, marginBottom: 7 }}>📉 SNÍŽENO ({downgraded.length})</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 5, maxHeight: 220, overflowY: "auto" }}>
                {downgraded.map(item => (
                  <div key={item.id+(item.size||"")} style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: 9, padding: "9px 13px", display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 3 }}><CatBadge cat={item.prevCategory} /><span style={{ color: "#DC2626", fontWeight: 900 }}>▼</span><CatBadge cat={item.category} /></div>
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700, fontSize: 13, color: "#1E293B", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</div><div style={{ fontSize: 11, color: "#94A3B8", fontFamily: "monospace" }}>{item.id}{item.size ? ` · ${item.size}` : ""}</div></div>
                    <div style={{ fontWeight: 900, color: "#DC2626", fontFamily: "monospace", flexShrink: 0 }}>{item.qtySold28D} ks</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function FloorCTab({ items }) {
  const [filterCat, setFilterCat] = useState("all");
  const [search, setSearch] = useState("");
  const floorC = useMemo(() => items.filter(i => i.isFloorC), [items]);
  const counts = useMemo(() => { const c = {}; ["A+","A","B+","B","C+","C","D"].forEach(cat => { c[cat] = floorC.filter(i => i.category === cat).length; }); return c; }, [floorC]);
  const filtered = useMemo(() => {
    let list = floorC;
    if (filterCat !== "all") list = list.filter(i => i.category === filterCat);
    if (search.trim()) { const q = search.toLowerCase(); list = list.filter(i => i.id?.toLowerCase().includes(q) || i.name?.toLowerCase().includes(q) || i.ean?.toLowerCase().includes(q)); }
    return list.slice(0, 200);
  }, [floorC, filterCat, search]);

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 20, fontWeight: 900, margin: "0 0 4px", color: "#1E293B" }}>🏭 Patro C — 80 % objednávek</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>Těchto {floorC.length.toLocaleString()} SKU musí být v přízemí</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 6, marginBottom: 12 }}>
        {["A+","A","B+","B"].map(cat => (
          <div key={cat} style={{ background: CAT[cat].bg, border: `1px solid ${CAT[cat].border}`, borderRadius: 9, padding: "9px 5px", textAlign: "center" }}>
            <div style={{ fontSize: 16, fontWeight: 900, color: CAT[cat].color }}>{counts[cat]?.toLocaleString()}</div>
            <div style={{ marginTop: 3 }}><CatBadge cat={cat} /></div>
          </div>
        ))}
      </div>

      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 10, padding: "11px 14px", marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 5 }}>
          <span style={{ color: "#64748B", fontWeight: 700 }}>Pokrytí objednávek z patra C</span>
          <span style={{ color: "#4F46E5", fontWeight: 900 }}>~80 %</span>
        </div>
        <div style={{ height: 10, background: "#E2E8F0", borderRadius: 99, overflow: "hidden" }}>
          <div style={{ height: "100%", width: "80%", background: "linear-gradient(90deg, #22C55E, #4F46E5)", borderRadius: 99 }} />
        </div>
        <div style={{ fontSize: 11, color: "#94A3B8", marginTop: 5 }}>Zbývajících 20 % pokryje patro A a B</div>
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <div style={{ position: "relative", flex: 1 }}>
          <span style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", fontSize: 13 }}>🔍</span>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Hledat v patře C..."
            style={{ width: "100%", border: "1px solid #E2E8F0", borderRadius: 9, padding: "8px 11px 8px 30px", fontSize: 13, outline: "none", boxSizing: "border-box", background: "#F8FAFC" }} />
        </div>
        <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
          {["all","A+","A","B+","B"].map(f => (
            <button key={f} onClick={() => setFilterCat(f)} style={{ padding: "6px 8px", borderRadius: 7, border: "none", cursor: "pointer", fontWeight: 800, fontSize: 11, background: filterCat===f ? "#4F46E5" : "#F1F5F9", color: filterCat===f ? "#fff" : "#64748B" }}>{f==="all"?"VŠE":f}</button>
          ))}
        </div>
      </div>

      <div style={{ fontSize: 11, color: "#94A3B8", marginBottom: 7 }}>Zobrazeno {filtered.length} z {floorC.filter(i=>filterCat==="all"||i.category===filterCat).length.toLocaleString()}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: "50vh", overflowY: "auto" }}>
        {filtered.map(item => (
          <div key={item.id+(item.size||"")} style={{ display: "flex", alignItems: "center", gap: 7, padding: "7px 11px", background: "#fff", border: "1px solid #F1F5F9", borderRadius: 9 }}>
            <span style={{ fontSize: 11, color: "#CBD5E1", minWidth: 26, textAlign: "right" }}>#{item.rank}</span>
            <CatBadge cat={item.category} />
            <span style={{ fontFamily: "monospace", fontSize: 11, color: "#94A3B8", minWidth: 105, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.id}</span>
            <span style={{ fontSize: 13, color: "#1E293B", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</span>
            <span style={{ fontSize: 11, color: "#94A3B8", minWidth: 28 }}>{item.size}</span>
            {item.listedDaysAgo !== null && item.listedDaysAgo <= 30 && <span style={{ background: "#EFF6FF", color: "#2563EB", borderRadius: 4, fontSize: 9, fontWeight: 800, padding: "1px 5px", flexShrink: 0 }}>NOVÝ</span>}
            <span style={{ fontFamily: "monospace", fontSize: 12, fontWeight: 700, color: CAT[item.category]?.color, minWidth: 34, textAlign: "right" }}>{item.qtySold28D}</span>
            <span style={{ fontFamily: "monospace", fontSize: 11, color: "#94A3B8", minWidth: 40, textAlign: "right" }} title="Na skladě">{item.qtyInStock} ks</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function FloorBTab({ items }) {
  const [filterCat, setFilterCat] = useState("all");
  const [search, setSearch] = useState("");
  const floorB = useMemo(() => items.filter(i => i.category === "C+" || i.category === "C"), [items]);
  const counts = useMemo(() => ({
    "C+": floorB.filter(i => i.category === "C+").length,
    "C": floorB.filter(i => i.category === "C").length,
  }), [floorB]);

  const filtered = useMemo(() => {
    let list = floorB;
    if (filterCat !== "all") list = list.filter(i => i.category === filterCat);
    if (search.trim()) { const q = search.toLowerCase(); list = list.filter(i => i.id?.toLowerCase().includes(q) || i.name?.toLowerCase().includes(q) || i.ean?.toLowerCase().includes(q)); }
    return list.slice(0, 200);
  }, [floorB, filterCat, search]);

  const totalStock = useMemo(() => floorB.reduce((s, i) => s + (i.qtyInStock || 0), 0), [floorB]);

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 20, fontWeight: 900, margin: "0 0 4px", color: "#1E293B" }}>📦 Patro B — pomalé produkty</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>Kategorie C+ a C — {floorB.length.toLocaleString()} SKU · {totalStock.toLocaleString()} ks skladem</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
        <div style={{ background: CAT["C+"].bg, border: `1px solid ${CAT["C+"].border}`, borderRadius: 12, padding: "12px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: CAT["C+"].color }}>{counts["C+"].toLocaleString()}</div>
          <div style={{ marginTop: 4 }}><CatBadge cat="C+" /></div>
          <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 3 }}>Prodává se pomalu</div>
        </div>
        <div style={{ background: CAT["C"].bg, border: `1px solid ${CAT["C"].border}`, borderRadius: 12, padding: "12px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: CAT["C"].color }}>{counts["C"].toLocaleString()}</div>
          <div style={{ marginTop: 4 }}><CatBadge cat="C" /></div>
          <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 3 }}>0 ks za 28D</div>
        </div>
      </div>

      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 10, padding: "11px 14px", marginBottom: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 12, color: "#475569" }}>💡 Doporučení pro patro B</div>
        <div style={{ fontSize: 11, color: "#64748B", marginTop: 4 }}>C+ produkty se prodávají ale pomalu — patří do patra A nebo B. C produkty se neprodaly za 28D — zvažte přesun do patra A nebo slevu.</div>
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <div style={{ position: "relative", flex: 1 }}>
          <span style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", fontSize: 13 }}>🔍</span>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Hledat v patře B..."
            style={{ width: "100%", border: "1px solid #E2E8F0", borderRadius: 9, padding: "8px 11px 8px 30px", fontSize: 13, outline: "none", boxSizing: "border-box", background: "#F8FAFC" }} />
        </div>
        <div style={{ display: "flex", gap: 3 }}>
          {["all","C+","C"].map(f => (
            <button key={f} onClick={() => setFilterCat(f)} style={{ padding: "6px 10px", borderRadius: 7, border: "none", cursor: "pointer", fontWeight: 800, fontSize: 11, background: filterCat===f ? "#4F46E5" : "#F1F5F9", color: filterCat===f ? "#fff" : "#64748B" }}>{f==="all"?"VŠE":f}</button>
          ))}
        </div>
      </div>

      <div style={{ fontSize: 11, color: "#94A3B8", marginBottom: 7 }}>
        Zobrazeno {filtered.length} z {floorB.filter(i=>filterCat==="all"||i.category===filterCat).length.toLocaleString()}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: "50vh", overflowY: "auto" }}>
        {filtered.map(item => (
          <div key={item.id+(item.size||"")} style={{ display: "flex", alignItems: "center", gap: 7, padding: "7px 11px", background: "#fff", border: "1px solid #F1F5F9", borderRadius: 9 }}>
            <span style={{ fontSize: 11, color: "#CBD5E1", minWidth: 26, textAlign: "right" }}>#{item.rank}</span>
            <CatBadge cat={item.category} />
            {item.listedDaysAgo !== null && item.listedDaysAgo <= 30 && (
              <span style={{ background: "#EFF6FF", color: "#2563EB", borderRadius: 4, fontSize: 9, fontWeight: 800, padding: "1px 5px" }}>NOVÝ</span>
            )}
            <span style={{ fontFamily: "monospace", fontSize: 11, color: "#94A3B8", minWidth: 105, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.id}</span>
            <span style={{ fontSize: 13, color: "#1E293B", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</span>
            <span style={{ fontSize: 11, color: "#94A3B8", minWidth: 28 }}>{item.size}</span>
            <span style={{ fontFamily: "monospace", fontSize: 12, fontWeight: 700, color: CAT[item.category]?.color, minWidth: 34, textAlign: "right" }}>{item.qtySold28D}</span>
            <span style={{ fontFamily: "monospace", fontSize: 11, color: item.qtyInStock < 5 ? "#DC2626" : "#94A3B8", minWidth: 40, textAlign: "right" }}>{item.qtyInStock} ks</span>
          </div>
        ))}
      </div>
    </div>
  );
}


function DeadStockTab({ items }) {
  const [search, setSearch] = useState("");
  const dead = useMemo(() => items.filter(i => i.category === "D" && i.qtyInStock > 0), [items]);
  const slow = useMemo(() => items.filter(i => i.category === "C" && i.qtyInStock > 0), [items]);
  const totalDeadValue = useMemo(() => dead.reduce((s, i) => s + (i.qtyInStock * (i.sales180D > 0 ? 0 : 0)), 0), [dead]);
  const deadQty = useMemo(() => dead.reduce((s, i) => s + i.qtyInStock, 0), [dead]);
  const slowQty = useMemo(() => slow.reduce((s, i) => s + i.qtyInStock, 0), [slow]);

  const filtered = useMemo(() => {
    let list = [...dead];
    if (search.trim()) { const q = search.toLowerCase(); list = list.filter(i => i.id?.toLowerCase().includes(q) || i.name?.toLowerCase().includes(q)); }
    return list.slice(0, 200);
  }, [dead, search]);

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 20, fontWeight: 900, margin: "0 0 4px", color: "#1E293B" }}>☠️ Mrtvé zásoby</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>Produkty bez prodeje za 180 dní</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
        <div style={{ background: "#FFF1F2", border: "1px solid #FDA4AF", borderRadius: 12, padding: "14px", textAlign: "center" }}>
          <div style={{ fontSize: 24 }}>☠️</div>
          <div style={{ fontSize: 28, fontWeight: 900, color: "#E11D48" }}>{dead.length.toLocaleString()}</div>
          <div style={{ fontSize: 12, color: "#64748B" }}>SKU kategorie D</div>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#E11D48", marginTop: 4 }}>{deadQty.toLocaleString()} ks skladem</div>
        </div>
        <div style={{ background: "#F1F5F9", border: "1px solid #CBD5E1", borderRadius: 12, padding: "14px", textAlign: "center" }}>
          <div style={{ fontSize: 24 }}>💤</div>
          <div style={{ fontSize: 28, fontWeight: 900, color: "#64748B" }}>{slow.length.toLocaleString()}</div>
          <div style={{ fontSize: 12, color: "#64748B" }}>SKU kategorie C</div>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#64748B", marginTop: 4 }}>{slowQty.toLocaleString()} ks skladem</div>
        </div>
      </div>

      <div style={{ background: "#FFF1F2", border: "1px solid #FDA4AF", borderRadius: 10, padding: "11px 14px", marginBottom: 14 }}>
        <div style={{ fontWeight: 700, fontSize: 13, color: "#9F1239" }}>💡 Doporučení pro kategorii D</div>
        <div style={{ fontSize: 12, color: "#64748B", marginTop: 4 }}>Tyto produkty se neprodaly za 180+ dní. Zvažte: slevu, akci, výprodej nebo likvidaci. Uvolněte místo pro A+ a A produkty.</div>
      </div>

      <div style={{ position: "relative", marginBottom: 8 }}>
        <span style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", fontSize: 13 }}>🔍</span>
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Hledat v mrtvých zásobách..."
          style={{ width: "100%", border: "1px solid #E2E8F0", borderRadius: 9, padding: "8px 11px 8px 30px", fontSize: 13, outline: "none", boxSizing: "border-box", background: "#F8FAFC" }} />
      </div>

      <div style={{ fontSize: 11, color: "#94A3B8", marginBottom: 7 }}>Zobrazeno {filtered.length} z {dead.length.toLocaleString()} D produktů se zásobou</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: "50vh", overflowY: "auto" }}>
        {filtered.map(item => (
          <div key={item.id+(item.size||"")} style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 11px", background: "#FFF8F8", border: "1px solid #FEE2E2", borderRadius: 9 }}>
            <CatBadge cat="D" />
            <span style={{ fontFamily: "monospace", fontSize: 11, color: "#94A3B8", minWidth: 105, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.id}</span>
            <span style={{ fontSize: 13, color: "#1E293B", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</span>
            <span style={{ fontSize: 11, color: "#94A3B8", minWidth: 28 }}>{item.size}</span>
            <span style={{ fontFamily: "monospace", fontSize: 12, fontWeight: 700, color: "#E11D48", minWidth: 50, textAlign: "right" }}>{item.qtyInStock} ks</span>
            <span style={{ fontFamily: "monospace", fontSize: 11, color: "#94A3B8", minWidth: 50, textAlign: "right" }}>28D: {item.qtySold28D}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function FloorATab({ items, positions }) {
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState("all");
  const [filterMoved, setFilterMoved] = useState("all");

  const floorA = useMemo(() => 
    items.filter(i => (i.category === "D" || i.category === "C") && i.qtyInStock > 0)
      .sort((a, b) => {
        if (a.category !== b.category) return a.category === "D" ? -1 : 1;
        return b.qtyInStock - a.qtyInStock;
      }), [items]);

  const counts = useMemo(() => ({
    D: floorA.filter(i => i.category === "D").length,
    C: floorA.filter(i => i.category === "C").length,
    moved: floorA.filter(i => positions[i.id+"_"+(i.size||"")]?.moved).length,
  }), [floorA, positions]);

  const filtered = useMemo(() => {
    let list = floorA;
    if (filterCat !== "all") list = list.filter(i => i.category === filterCat);
    if (filterMoved === "done") list = list.filter(i => positions[i.id+"_"+(i.size||"")]?.moved);
    if (filterMoved === "todo") list = list.filter(i => !positions[i.id+"_"+(i.size||"")]?.moved);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(i => i.id?.toLowerCase().includes(q) || i.name?.toLowerCase().includes(q));
    }
    return list.slice(0, 200);
  }, [floorA, filterCat, filterMoved, search, positions]);

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 20, fontWeight: 900, margin: "0 0 4px", color: "#1E293B" }}>🏔️ Patro A — ležáci</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>Kategorie D a C — produkty které sem patří</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 14 }}>
        <div style={{ background: "#FFF1F2", border: "1px solid #FDA4AF", borderRadius: 12, padding: "10px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: "#E11D48" }}>{counts.D}</div>
          <CatBadge cat="D" />
          <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 3 }}>Mrtvé zásoby</div>
        </div>
        <div style={{ background: "#F1F5F9", border: "1px solid #CBD5E1", borderRadius: 12, padding: "10px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: "#64748B" }}>{counts.C}</div>
          <CatBadge cat="C" />
          <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 3 }}>Pomalé zásoby</div>
        </div>
        <div style={{ background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 12, padding: "10px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: "#16A34A" }}>{counts.moved}</div>
          <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 4 }}>✅ Přemístěno sem</div>
        </div>
      </div>

      <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 10, padding: "10px 14px", marginBottom: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 12, color: "#475569" }}>💡 Co s těmito produkty?</div>
        <div style={{ fontSize: 11, color: "#64748B", marginTop: 3 }}>
          <span style={{ color: "#E11D48", fontWeight: 700 }}>D (mrtvé zásoby)</span> — výprodej, sleva, likvidace. 
          <span style={{ color: "#64748B", fontWeight: 700 }}> C (pomalé)</span> — nechat v patře A, sledovat trendy.
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 140 }}>
          <span style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", fontSize: 13 }}>🔍</span>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Hledat..."
            style={{ width: "100%", border: "1px solid #E2E8F0", borderRadius: 9, padding: "8px 11px 8px 30px", fontSize: 13, outline: "none", boxSizing: "border-box", background: "#F8FAFC" }} />
        </div>
        <div style={{ display: "flex", gap: 3 }}>
          {["all","D","C"].map(f => (
            <button key={f} onClick={() => setFilterCat(f)} style={{ padding: "6px 10px", borderRadius: 7, border: "none", cursor: "pointer", fontWeight: 800, fontSize: 11, background: filterCat===f ? "#4F46E5" : "#F1F5F9", color: filterCat===f ? "#fff" : "#64748B" }}>{f==="all"?"VŠE":f}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 3 }}>
          {[["all","Vše"],["todo","⏳ Čeká"],["done","✅ Přemístěno"]].map(([v,l]) => (
            <button key={v} onClick={() => setFilterMoved(v)} style={{ padding: "6px 8px", borderRadius: 7, border: "none", cursor: "pointer", fontWeight: 700, fontSize: 11, background: filterMoved===v ? "#16A34A" : "#F1F5F9", color: filterMoved===v ? "#fff" : "#64748B" }}>{l}</button>
          ))}
        </div>
      </div>

      <div style={{ fontSize: 11, color: "#94A3B8", marginBottom: 7 }}>Zobrazeno {filtered.length} z {floorA.length.toLocaleString()}</div>

      <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: "52vh", overflowY: "auto" }}>
        {filtered.map(item => {
          const key = item.id + "_" + (item.size || "");
          const p = positions[key] || {};
          const isMoved = !!p.moved;
          return (
            <div key={key} style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 11px", background: isMoved ? "#F0FDF4" : item.category === "D" ? "#FFF8F8" : "#fff", border: `1px solid ${isMoved ? "#86EFAC" : item.category === "D" ? "#FCA5A5" : "#F1F5F9"}`, borderRadius: 9, opacity: isMoved ? 0.8 : 1 }}>
              <span style={{ fontSize: 14 }}>{isMoved ? "✅" : item.category === "D" ? "☠️" : "💤"}</span>
              <CatBadge cat={item.category} />
              <span style={{ fontFamily: "monospace", fontSize: 11, color: "#94A3B8", minWidth: 105, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.id}</span>
              <span style={{ fontSize: 13, color: isMoved ? "#94A3B8" : "#1E293B", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: isMoved ? "line-through" : "none" }}>{item.name}</span>
              <span style={{ fontSize: 11, color: "#94A3B8", minWidth: 28 }}>{item.size}</span>
              <span style={{ fontFamily: "monospace", fontSize: 11, fontWeight: 700, color: item.qtyInStock < 10 ? "#F59E0B" : "#94A3B8", minWidth: 40, textAlign: "right" }}>{item.qtyInStock} ks</span>
              {isMoved && p.lastMoved && <span style={{ fontSize: 9, color: "#94A3B8", minWidth: 50 }}>{p.lastMoved}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}


function RelocationTab({ items, positions, setPositions }) {
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState("all");
  const [filterDone, setFilterDone] = useState("todo");

  // Priority order: D first, then C, then C+, then B, then B+
  // Only show items WITH stock (0 ks = position already free)
  const allItems = useMemo(() => {
    const catOrder = { "D": 0, "C": 1, "C+": 2, "B": 3, "B+": 4, "A": 5, "A+": 6 };
    return [...items]
      .filter(i => i.category !== "A+" && i.category !== "A")
      .filter(i => i.qtyInStock > 0)
      .sort((a, b) => {
        const catDiff = (catOrder[a.category] || 9) - (catOrder[b.category] || 9);
        if (catDiff !== 0) return catDiff;
        return b.qtyInStock - a.qtyInStock; // within same category: most stock first
      });
  }, [items]);

  const idealZone = {
    "A+": { label: "PALETA", color: "#92400E", bg: "#FEF3C7" },
    "A":  { label: "PATRO C · Zlatá zóna", color: "#14532D", bg: "#DCFCE7" },
    "B+": { label: "PATRO C", color: "#1E40AF", bg: "#EFF6FF" },
    "B":  { label: "PATRO C nebo B", color: "#5B21B6", bg: "#F5F3FF" },
    "C+": { label: "PATRO B nebo A", color: "#9A3412", bg: "#FFF7ED" },
    "C":  { label: "PATRO A", color: "#475569", bg: "#F1F5F9" },
    "D":  { label: "LIKVIDACE", color: "#9F1239", bg: "#FFF1F2" },
  };

  function update(key, field, value, item) {
    setPositions(prev => {
      const updated = {
        ...prev,
        [key]: {
          ...prev[key],
          [field]: value,
          lastMoved: field === "moved" && value ? new Date().toLocaleDateString("cs-CZ") : prev[key]?.lastMoved,
          itemName: item.name,
          itemSize: item.size,
        }
      };
      save(SK.positions, updated);
      return updated;
    });
  }

  const filtered = useMemo(() => {
    let list = allItems;
    if (filterCat !== "all") list = list.filter(i => i.category === filterCat);
    if (filterDone === "todo") list = list.filter(i => !positions[i.id+"_"+(i.size||"")]?.moved);
    if (filterDone === "done") list = list.filter(i => positions[i.id+"_"+(i.size||"")]?.moved);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(i => i.id?.toLowerCase().includes(q) || i.name?.toLowerCase().includes(q) || i.ean?.toLowerCase().includes(q));
    }
    return list.slice(0, 150);
  }, [allItems, filterCat, filterDone, search, positions]);

  const stats = useMemo(() => ({
    total: allItems.length,
    done: allItems.filter(i => positions[i.id+"_"+(i.size||"")]?.moved).length,
    D: allItems.filter(i => i.category === "D").length,
    C: allItems.filter(i => i.category === "C").length,
    Cplus: allItems.filter(i => i.category === "C+").length,
  }), [allItems, positions]);

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 20, fontWeight: 900, margin: "0 0 4px", color: "#1E293B" }}>🔄 Přemístění zásob</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>Postupné přemísťování produktů na správná místa</p>
      </div>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 14 }}>
        <div style={{ background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 12, padding: "10px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: "#16A34A" }}>{stats.done}</div>
          <div style={{ fontSize: 10, color: "#94A3B8" }}>✅ Přemístěno</div>
        </div>
        <div style={{ background: "#F1F5F9", border: "1px solid #CBD5E1", borderRadius: 12, padding: "10px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: "#475569" }}>{stats.total - stats.done}</div>
          <div style={{ fontSize: 10, color: "#94A3B8" }}>⏳ Čeká</div>
        </div>
        <div style={{ background: "#FFF1F2", border: "1px solid #FDA4AF", borderRadius: 12, padding: "10px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: "#E11D48" }}>{stats.D}</div>
          <div style={{ fontSize: 10, color: "#94A3B8" }}>☠️ D → Patro A</div>
        </div>
      </div>

      {/* Progress bar */}
      <div style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 4 }}>
          <span style={{ color: "#64748B", fontWeight: 700 }}>Celkový postup</span>
          <span style={{ color: "#4F46E5", fontWeight: 900 }}>{stats.total > 0 ? Math.round(stats.done/stats.total*100) : 0} %</span>
        </div>
        <div style={{ height: 10, background: "#E2E8F0", borderRadius: 99, overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${stats.total > 0 ? (stats.done/stats.total*100) : 0}%`, background: "linear-gradient(90deg, #22C55E, #4F46E5)", borderRadius: 99, transition: "width 0.5s" }} />
        </div>
      </div>

      {/* Priority info */}
      <div style={{ background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 10, padding: "10px 14px", marginBottom: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 12, color: "#92400E", marginBottom: 4 }}>📋 Pořadí přemísťování</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {[["☠️ D", "#E11D48"], ["💤 C", "#64748B"], ["🔄 C+", "#EA580C"], ["📋 B", "#7C3AED"], ["📦 B+", "#2563EB"]].map(([label, color]) => (
            <span key={label} style={{ fontSize: 11, fontWeight: 700, color, background: "#fff", borderRadius: 6, padding: "2px 8px", border: `1px solid ${color}30` }}>{label}</span>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 150 }}>
          <span style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", fontSize: 13 }}>🔍</span>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Hledat produkt..."
            style={{ width: "100%", border: "1px solid #E2E8F0", borderRadius: 9, padding: "8px 11px 8px 30px", fontSize: 13, outline: "none", boxSizing: "border-box", background: "#F8FAFC" }} />
        </div>
        <div style={{ display: "flex", gap: 3 }}>
          {["all","D","C","C+","B","B+"].map(f => (
            <button key={f} onClick={() => setFilterCat(f)} style={{ padding: "6px 8px", borderRadius: 7, border: "none", cursor: "pointer", fontWeight: 800, fontSize: 11, background: filterCat===f ? "#4F46E5" : "#F1F5F9", color: filterCat===f ? "#fff" : "#64748B" }}>{f==="all"?"VŠE":f}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 3 }}>
          {[["todo","⏳ Čeká"],["done","✅ Hotovo"],["all","Vše"]].map(([v,l]) => (
            <button key={v} onClick={() => setFilterDone(v)} style={{ padding: "6px 8px", borderRadius: 7, border: "none", cursor: "pointer", fontWeight: 700, fontSize: 11, background: filterDone===v ? "#16A34A" : "#F1F5F9", color: filterDone===v ? "#fff" : "#64748B" }}>{l}</button>
          ))}
        </div>
      </div>

      <div style={{ fontSize: 11, color: "#94A3B8", marginBottom: 7 }}>
        Zobrazeno {filtered.length} z {allItems.filter(i => {
          if (filterCat !== "all" && i.category !== filterCat) return false;
          if (filterDone === "todo") return !positions[i.id+"_"+(i.size||"")]?.moved;
          if (filterDone === "done") return positions[i.id+"_"+(i.size||"")]?.moved;
          return true;
        }).length.toLocaleString()}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: "55vh", overflowY: "auto", paddingRight: 4 }}>
        {filtered.map(item => {
          const key = item.id + "_" + (item.size || "");
          const p = positions[key] || {};
          const isMoved = !!p.moved;
          const zone = idealZone[item.category];


          return (
            <div key={key} style={{
              background: isMoved ? "#F0FDF4" : item.category === "D" ? "#FFF8F8" : "#fff",
              border: `1px solid ${isMoved ? "#86EFAC" : item.category === "D" ? "#FCA5A5" : "#E2E8F0"}`,
              borderRadius: 10, padding: "10px 12px",
              display: "flex", alignItems: "center", gap: 8,
              opacity: isMoved ? 0.7 : 1,
            }}>
              {/* Checkbox */}
              <button onClick={() => update(key, "moved", !isMoved, item)} style={{
                width: 28, height: 28, borderRadius: 7, border: `2px solid ${isMoved ? "#16A34A" : "#CBD5E1"}`,
                background: isMoved ? "#16A34A" : "#fff", color: "#fff", fontSize: 14,
                cursor: "pointer", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
              }}>{isMoved ? "✓" : ""}</button>

              <CatBadge cat={item.category} />



              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: isMoved ? "#94A3B8" : "#1E293B", textDecoration: isMoved ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</div>
                <div style={{ fontSize: 10, color: "#94A3B8", fontFamily: "monospace" }}>{item.id}{item.size ? ` · ${item.size}` : ""}</div>
              </div>

              {/* Ideal zone */}
              <div style={{ background: zone.bg, borderRadius: 6, padding: "2px 7px", flexShrink: 0, textAlign: "center" }}>
                <div style={{ fontSize: 10, fontWeight: 800, color: zone.color }}>{zone.label}</div>
              </div>

              {/* Stock */}
              <div style={{ textAlign: "right", flexShrink: 0, minWidth: 36 }}>
                <div style={{ fontWeight: 900, fontSize: 14, color: item.qtyInStock < 10 ? "#F59E0B" : "#64748B" }}>{item.qtyInStock}</div>
                <div style={{ fontSize: 9, color: "#94A3B8" }}>ks</div>
              </div>

              {isMoved && p.lastMoved && (
                <div style={{ fontSize: 9, color: "#94A3B8", flexShrink: 0 }}>{p.lastMoved}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}


function SearchTab({ items, positions }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);

  function handleSearch() {
    if (!query.trim()) return;
    const q = query.trim().toLowerCase();
    setResults(items.filter(i => i.id?.toLowerCase().includes(q) || i.ean?.toLowerCase().includes(q) || i.name?.toLowerCase().includes(q)).slice(0, 10));
    setSearched(true);
  }

  const top = results[0];
  const catInfo = top ? CAT[top.category] : null;
  const savedPos = top ? positions[top.id+"_"+(top.size||"")] : null;

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 20, fontWeight: 900, margin: "0 0 4px", color: "#1E293B" }}>🔍 Najít produkt</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>Zadejte ID, EAN nebo název</p>
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        <input type="text" value={query} onChange={e => { setQuery(e.target.value); setSearched(false); }} onKeyDown={e => e.key==="Enter" && handleSearch()}
          placeholder="ID, EAN nebo název..." autoFocus
          style={{ flex: 1, border: "2px solid #E2E8F0", borderRadius: 11, padding: "13px 15px", fontSize: 14, outline: "none", fontFamily: "monospace" }} />
        <button onClick={handleSearch} style={{ padding: "13px 22px", borderRadius: 11, border: "none", background: "#4F46E5", color: "#fff", fontWeight: 900, fontSize: 14, cursor: "pointer" }}>NAJÍT</button>
      </div>

      {searched && !top && <div style={{ textAlign: "center", padding: "40px", color: "#94A3B8" }}><div style={{ fontSize: 36 }}>📦</div><div style={{ fontWeight: 700, marginTop: 6 }}>Produkt nenalezen</div></div>}

      {top && catInfo && (
        <div style={{ background: catInfo.bg, border: `2px solid ${catInfo.border}`, borderRadius: 14, padding: 18, marginBottom: 14 }}>
          <div style={{ textAlign: "center", padding: "12px 0 16px" }}>
            <div style={{ fontSize: 10, color: "#94A3B8", fontWeight: 700, letterSpacing: 2, marginBottom: 6 }}>KATEGORIE</div>
            <div style={{ fontSize: 64, fontWeight: 900, color: catInfo.color, lineHeight: 1 }}>{top.category}</div>
            <div style={{ fontSize: 18, marginTop: 4 }}>{catInfo.emoji}</div>
            {top.category === 'A+' && <div style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "#FEF3C7", border: "1px solid #FDE68A", borderRadius: 99, padding: "3px 12px", marginTop: 8 }}><span>🏆</span><span style={{ fontWeight: 800, fontSize: 12, color: "#92400E" }}>TOP {top.rank} · PALETA</span></div>}
            <div style={{ marginTop: 6 }}><ChangePill change={top.change} prevCategory={top.prevCategory} category={top.category} /></div>
          </div>

          <div style={{ background: catInfo.bg, border: `1px solid ${catInfo.border}`, borderRadius: 10, padding: "12px 14px", textAlign: "center", marginBottom: 10, filter: "brightness(0.95)" }}>
            <div style={{ fontWeight: 900, fontSize: 16, color: catInfo.color }}>{catInfo.zone}</div>
            <div style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>{catInfo.zoneDetail}</div>
          </div>

          {savedPos?.position && (
            <div style={{ background: "#EFF6FF", border: "1px solid #93C5FD", borderRadius: 9, padding: "9px 13px", display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <span>📍</span>
              <div style={{ flex: 1 }}><div style={{ fontWeight: 800, fontSize: 14, color: "#1D4ED8" }}>{savedPos.position}</div><div style={{ fontSize: 11, color: "#64748B" }}>Uložená pozice · {savedPos.lastSeen}</div></div>
              {savedPos.status === "done" && <span>✅</span>}
            </div>
          )}
          {top.category === "A+" && top.qtyInStock >= 0 && top.qtyInStock < 10 && (
            <div style={{ background: "#FEF3C7", border: "1px solid #F59E0B", borderRadius: 9, padding: "10px 13px", marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <span style={{ fontSize: 18 }}>⚠️</span>
                <div style={{ fontWeight: 800, fontSize: 13, color: "#92400E" }}>PRODÁVANÝ PRODUKT DOCHÁZÍ — pouze {top.qtyInStock} ks!</div>
              </div>
              <div style={{ fontSize: 11, color: "#92400E" }}>
                {savedPos?.stockAction === "keep" && "✅ Zboží dorazí do týdne — pozice rezervována"}
                {savedPos?.stockAction === "free" && "🔄 Pozice bude uvolněna pro jiný produkt"}
                {!savedPos?.stockAction && "Přejděte na Top 40 pro rozhodnutí o pozici"}
              </div>
            </div>
          )}

          <div style={{ background: "rgba(255,255,255,0.6)", borderRadius: 9, padding: "11px 13px" }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: "#1E293B", marginBottom: 3 }}>{top.name}</div>
            <div style={{ fontSize: 12, color: "#94A3B8", fontFamily: "monospace", marginBottom: 8 }}>{top.id}{top.size ? ` · ${top.size}` : ""} · {top.brand}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 7 }}>
              {[["Prodáno 28D", top.qtySold28D, catInfo.color], ["Na skladě", top.qtyInStock, "#1E293B"], [`Pořadí #${top.rank}`, "", "#94A3B8"]].map(([l, v, c]) => (
                <div key={l} style={{ textAlign: "center", background: "rgba(255,255,255,0.7)", borderRadius: 7, padding: "7px 4px" }}>
                  <div style={{ fontWeight: 900, fontSize: 16, color: c, fontFamily: "monospace" }}>{v || "—"}</div>
                  <div style={{ fontSize: 10, color: "#94A3B8" }}>{l}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {results.length > 1 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 14 }}>
          <div style={{ fontSize: 12, color: "#94A3B8", fontWeight: 700 }}>Další shody ({results.length-1})</div>
          {results.slice(1).map(item => (
            <button key={item.id+(item.size||"")} onClick={() => setResults([item, ...results.filter(r=>r!==item)])}
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 13px", background: "#fff", border: "1px solid #E2E8F0", borderRadius: 9, cursor: "pointer", textAlign: "left" }}>
              <CatBadge cat={item.category} />
              <span style={{ flex: 1, fontSize: 13, color: "#1E293B", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}{item.size ? ` · ${item.size}` : ""}</span>
              <span style={{ fontWeight: 900, color: CAT[item.category]?.color, fontFamily: "monospace" }}>{item.qtySold28D} ks</span>
            </button>
          ))}
        </div>
      )}

      {!searched && (
        <div>
          <div style={{ fontSize: 12, color: "#94A3B8", fontWeight: 700, marginBottom: 7 }}>🏆 TOP 10 NEJPRODÁVANĚJŠÍCH</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {items.slice(0, 10).map(item => (
              <button key={item.id+(item.size||"")} onClick={() => { setQuery(item.id); setResults([item]); setSearched(true); }}
                style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 11px", background: "#F8FAFC", border: "1px solid #F1F5F9", borderRadius: 9, cursor: "pointer", textAlign: "left" }}>
                <span style={{ fontSize: 11, color: "#CBD5E1", minWidth: 18 }}>#{item.rank}</span>
                <CatBadge cat={item.category} />
                <span style={{ flex: 1, fontSize: 13, color: "#1E293B", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}{item.size ? ` · ${item.size}` : ""}</span>
                <span style={{ fontWeight: 900, color: CAT[item.category]?.color, fontFamily: "monospace", fontSize: 12 }}>{item.qtySold28D}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const TABS = [
  { id: "import", label: "Import", icon: "📤" },
  { id: "top40", label: "Top 40", icon: "🏆" },
  { id: "changes", label: "Změny", icon: "📈" },
  { id: "floorc", label: "Patro C", icon: "🏭" },
  { id: "floorb", label: "Patro B", icon: "📦" },
  { id: "dead", label: "Mrtv. zásoby", icon: "☠️" },
  { id: "floora", label: "Patro A", icon: "🏔️" },
  { id: "relocation", label: "Přemístění", icon: "🔄" },
  { id: "search", label: "Hledat", icon: "🔍" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("import");
  const [currentItems, setCurrentItems] = useState(null);
  const [previousItems, setPreviousItems] = useState(null);
  const [currentDate, setCurrentDate] = useState(null);
  const [previousDate, setPreviousDate] = useState(null);
  const [positions, setPositions] = useState({});

  useEffect(() => {
    const curr = load(SK.current); const prev = load(SK.previous);
    const cD = load(SK.dateC); const pD = load(SK.dateP); const pos = load(SK.positions);
    if (curr) { setCurrentItems(curr); setCurrentDate(cD); }
    if (prev) { setPreviousItems(prev); setPreviousDate(pD); }
    if (pos) setPositions(pos);
  }, []);

  function handleImport(analyzed, dateStr) {
    if (currentItems) { setPreviousItems(currentItems); setPreviousDate(currentDate); save(SK.previous, currentItems); save(SK.dateP, currentDate); }
    setCurrentItems(analyzed); setCurrentDate(dateStr); save(SK.current, analyzed); save(SK.dateC, dateStr);
    setActiveTab("top40");
  }

  const itemsWithChanges = useMemo(() => {
    if (!currentItems) return null;
    return compareReports(currentItems, previousItems);
  }, [currentItems, previousItems]);

  const vacateCount = useMemo(() => {
    if (!itemsWithChanges) return 0;
    return Object.entries(positions).filter(([key, p]) => p.position && !itemsWithChanges.find(i => (i.id+"_"+(i.size||"")) === key && i.isTop40)).length;
  }, [positions, itemsWithChanges]);

  const deadCount = itemsWithChanges ? itemsWithChanges.filter(i => i.category === "D" && i.qtyInStock > 0).length : 0;
  const lowStockCount = itemsWithChanges ? itemsWithChanges.filter(i => i.category === "A+" && i.qtyInStock >= 0 && i.qtyInStock < 10).length : 0;
  const alertCount = itemsWithChanges ? itemsWithChanges.filter(i => i.change === "upgraded").length + vacateCount : 0;

  return (
    <div style={{ minHeight: "100vh", background: "#F8FAFC", fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}>
      <div style={{ position: "sticky", top: 0, zIndex: 100, background: "#fff", borderBottom: "1px solid #E2E8F0", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
        <div style={{ maxWidth: 700, margin: "0 auto", padding: "11px 14px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <div style={{ width: 34, height: 34, background: "#4F46E5", borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17 }}>🏭</div>
            <div>
              <div style={{ fontWeight: 900, fontSize: 14, color: "#1E293B", lineHeight: 1 }}>SKLADOVÝ NAVIGÁTOR</div>
              <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 2 }}>{currentDate ? `Aktuální: ${currentDate}` : "Nahrajte Sales Report"}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 7, alignItems: "center" }}>
            {alertCount > 0 && <button onClick={() => setActiveTab("changes")} style={{ background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 7, padding: "5px 9px", fontSize: 12, fontWeight: 700, color: "#92400E", cursor: "pointer" }}>🔔 {alertCount}</button>}
            {deadCount > 0 && <button onClick={() => setActiveTab("dead")} style={{ background: "#FFF1F2", border: "1px solid #FDA4AF", borderRadius: 7, padding: "5px 9px", fontSize: 12, fontWeight: 700, color: "#9F1239", cursor: "pointer" }}>☠️ {deadCount}</button>}
            {lowStockCount > 0 && <button onClick={() => setActiveTab("top40")} style={{ background: "#FEF3C7", border: "1px solid #F59E0B", borderRadius: 7, padding: "5px 9px", fontSize: 12, fontWeight: 700, color: "#92400E", cursor: "pointer" }}>⚠️ {lowStockCount}</button>}
            {itemsWithChanges && <button onClick={() => exportToExcel(itemsWithChanges)} style={{ background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 7, padding: "5px 9px", fontSize: 12, fontWeight: 700, color: "#15803D", cursor: "pointer" }}>📥 Excel</button>}
            <div style={{ display: "flex", alignItems: "center", gap: 5, background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 7, padding: "5px 9px" }}>
              <div style={{ width: 7, height: 7, borderRadius: "50%", background: "#22C55E" }} />
              <span style={{ fontSize: 10, fontWeight: 700, color: "#16A34A" }}>LIVE</span>
            </div>
          </div>
        </div>
        <div style={{ maxWidth: 700, margin: "0 auto", padding: "0 14px 11px", display: "flex", gap: 3 }}>
          {TABS.map(({ id, label, icon }) => (
            <button key={id} onClick={() => setActiveTab(id)} disabled={id !== "import" && !currentItems} style={{
              flex: 1, padding: "7px 3px", borderRadius: 9, border: "none", cursor: id !== "import" && !currentItems ? "not-allowed" : "pointer",
              background: activeTab === id ? "#4F46E5" : "#F1F5F9", color: activeTab === id ? "#fff" : id !== "import" && !currentItems ? "#CBD5E1" : "#64748B",
              fontWeight: 700, fontSize: 10, display: "flex", flexDirection: "column", alignItems: "center", gap: 1,
            }}>
              <span style={{ fontSize: 16 }}>{icon}</span><span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div style={{ maxWidth: 700, margin: "0 auto", padding: "18px 14px 80px" }}>
        {activeTab === "import" && <ImportTab onImport={handleImport} hasPrevious={!!previousItems} currentDate={currentDate} previousDate={previousDate} />}
        {activeTab === "top40" && itemsWithChanges && <Top40Tab items={itemsWithChanges} positions={positions} setPositions={setPositions} />}
        {activeTab === "changes" && itemsWithChanges && <ChangesTab items={itemsWithChanges} hasPrevious={!!previousItems} previousDate={previousDate} currentDate={currentDate} positions={positions} />}
        {activeTab === "floorc" && itemsWithChanges && <FloorCTab items={itemsWithChanges} />}
        {activeTab === "floorb" && itemsWithChanges && <FloorBTab items={itemsWithChanges} />}
        {activeTab === "dead" && itemsWithChanges && <DeadStockTab items={itemsWithChanges} />}
        {activeTab === "floora" && itemsWithChanges && <FloorATab items={itemsWithChanges} positions={positions} />}
        {activeTab === "relocation" && itemsWithChanges && <RelocationTab items={itemsWithChanges} positions={positions} setPositions={setPositions} />}
        {activeTab === "search" && itemsWithChanges && <SearchTab items={itemsWithChanges} positions={positions} />}
        {activeTab !== "import" && !currentItems && (
          <div style={{ textAlign: "center", padding: "60px 24px" }}>
            <div style={{ fontSize: 44 }}>📤</div>
            <div style={{ fontWeight: 700, fontSize: 15, color: "#1E293B", marginTop: 10 }}>Nejprve nahrajte Sales Report</div>
            <button onClick={() => setActiveTab("import")} style={{ marginTop: 14, padding: "9px 22px", background: "#4F46E5", color: "#fff", borderRadius: 9, border: "none", fontWeight: 800, cursor: "pointer", fontSize: 13 }}>ZPĚT NA IMPORT</button>
          </div>
        )}
      </div>
    </div>
  );
}
