/* Politigig app: routing, home, services, election results explorer */
(function () {
  "use strict";
  const M = window.ELECTIONS;
  const YEARS = M.years;
  const LATEST = YEARS[YEARS.length - 1];
  const state = { year: LATEST, level: "state", selected: null, data: null, mode: "pres", gov: null, ok: null };
  let pendingMode = null;
  const $ = (s) => document.querySelector(s);
  const fmt = d3.format(",");
  const pct = (x) => (x * 100).toFixed(1) + "%";
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  };

  $("#yr").textContent = new Date().getFullYear();

  // ---------- helpers ----------
  const marginOf = (v) => (v && v[2] ? (v[0] - v[1]) / v[2] : null);
  function marginLabel(m) {
    if (m == null) return "No data";
    return (m >= 0 ? "D+" : "R+") + Math.abs(m * 100).toFixed(1);
  }
  const partyColor = (m) => (m >= 0 ? "var(--dem)" : "var(--rep)");
  const stateEV = (year, fips) => M.electors[year][M.states[fips][1]];
  function nationalTotals(year) {
    return Object.values(state.data[year].states).reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]);
  }
  function closestStates(year, n) {
    return Object.entries(state.data[year].states).filter(([f]) => M.states[f])
      .map(([f, v]) => ({ f, v, m: marginOf(v) }))
      .sort((a, b) => Math.abs(a.m) - Math.abs(b.m)).slice(0, n);
  }

  // ---------- theme ----------
  const themeSeg = $("#themeSeg");
  function applyTheme(t) {
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    else document.documentElement.removeAttribute("data-theme");
    themeSeg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", b.dataset.theme === t));
    const dark = t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.querySelector('meta[name="theme-color"]').content = dark ? "#0b1220" : "#26445e";
  }
  let theme = store.get("pg-theme") || "system";
  applyTheme(theme);
  themeSeg.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    theme = b.dataset.theme; store.set("pg-theme", theme); applyTheme(theme); onThemeChange();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { applyTheme(theme); onThemeChange(); });

  // ---------- router ----------
  const VIEWS = ["home", "services", "results", "tools", "account"];
  const scrollMem = {};
  let current = null;
  // On desktop the app frame scrolls; on phones the window does.
  const desktopMQ = matchMedia("(min-width: 600px)");
  const scroller = () => (desktopMQ.matches ? document.getElementById("app") : document.scrollingElement);
  function route() {
    const [path, query] = (location.hash.replace(/^#\/?/, "") || "home").split("?");
    const view = VIEWS.includes(path) ? path : "home";
    if (current) scrollMem[current] = scroller().scrollTop;
    VIEWS.forEach((v) => { document.getElementById("view-" + v).hidden = v !== view; });
    document.querySelectorAll(".tabbar a").forEach((a) =>
      a.dataset.tab === view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
    $("#appbarTitle").textContent = document.getElementById("view-" + view).dataset.title;
    // Home shows the wordmark; other tabs show the mark plus the screen title
    $("#appbarWordmark").hidden = view !== "home";
    $("#appbarTitle").hidden = view === "home";
    $("#appbarMark").style.visibility = view === "home" ? "hidden" : "visible";
    const changed = current !== view;
    current = view;
    if (view !== "results") closeSheet();
    const qMode = query && (query.match(/mode=(pres|gov|ok)/) || [])[1];
    if (view === "results" && qMode) { if (state.data) setMode(qMode); else pendingMode = qMode; }
    if (query && query.includes("focus=close")) {
      requestAnimationFrame(() => $("#closeTitle").scrollIntoView({ block: "start" }));
    } else if (changed) {
      scroller().scrollTop = scrollMem[view] || 0;
    }
    if (view === "results" && state.data) requestAnimationFrame(() => { popChart && popChart.resize(); evChart && evChart.resize(); });
  }
  window.addEventListener("hashchange", route);
  // tapping the active tab scrolls to top, like native apps
  document.querySelectorAll(".tabbar a").forEach((a) => a.addEventListener("click", (e) => {
    if (a.dataset.tab === current && location.hash.startsWith("#/" + current)) { e.preventDefault(); scroller().scrollTo({ top: 0, behavior: "smooth" }); }
  }));

  // ---------- services ----------
  const SERVICES = [
    ["Campaign staffing", "Field, finance & comms staff", "Field directors, organizers, finance and communications staff, matched to your race and ready on short notice.",
      '<circle cx="12" cy="7" r="3"/><path d="M5 21a7 7 0 0 1 14 0"/>'],
    ["Canvassing & field", "Doors, phones and texts", "Door-knocking, phone and text banks, and voter registration drives, with shift tracking built in.",
      '<path d="M3 21h18M5 21V10l7-6 7 6v11M9 21v-6h6v6"/>'],
    ["Data & targeting", "Turnout and precinct targeting", "Historical results, turnout modeling and precinct targeting so every volunteer hour goes further.",
      '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'],
    ["Digital & creative", "Ads, social and video", "Ad creative, social, video and web from freelancers who know political compliance rules.",
      '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/>'],
    ["Polling & research", "Surveys and focus groups", "Surveys, focus groups and opposition research from experienced, vetted researchers.",
      '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>']
  ];
  $("#servicesList").innerHTML = SERVICES.map(([t, s, d, icon], i) => `
    <li>
      <button type="button" class="row-btn" aria-expanded="false" aria-controls="svc${i}">
        <span class="row-icon"><svg viewBox="0 0 24 24">${icon}</svg></span>
        <span class="row-text">${t}<small>${s}</small></span><span class="chev">›</span>
      </button>
      <div class="svc-desc" id="svc${i}">${d}</div>
    </li>`).join("");
  $("#servicesList").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const li = b.parentElement, open = !li.classList.contains("open");
    li.classList.toggle("open", open); b.setAttribute("aria-expanded", open);
  });

  // ---------- install prompt ----------
  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; $("#installRow").hidden = false; });
  $("#installBtn").addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $("#installRow").hidden = true;
  });

  // ---------- colors ----------
  let colorScale;
  function buildColors() {
    const dem = cssVar("--dem"), rep = cssVar("--rep"), neu = cssVar("--neutral");
    const interp = d3.interpolateRgbBasis([
      d3.color(rep).darker(0.9).formatHex(), rep, d3.interpolateLab(rep, neu)(0.62), neu,
      d3.interpolateLab(dem, neu)(0.62), dem, d3.color(dem).darker(0.9).formatHex()
    ]);
    // sqrt easing so narrow wins still read as a clear lean
    colorScale = (m) => {
      if (m == null) return cssVar("--line");
      const t = Math.sign(m) * Math.sqrt(Math.min(1, Math.abs(m) / 0.4));
      return interp((t + 1) / 2);
    };
    $("#legendBar").style.background = "linear-gradient(90deg," +
      d3.range(-1, 1.01, 0.1).map((t) => interp((t + 1) / 2)).join(",") + ")";
  }

  // ---------- controls ----------
  const yearSeg = $("#yearSeg");
  yearSeg.innerHTML = YEARS.map((y) => `<button type="button" role="radio" data-year="${y}" aria-checked="${y === state.year}">${y}</button>`).join("");
  yearSeg.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setYear(b.dataset.year); });
  $("#levelSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setLevel(b.dataset.level); });

  // ---------- race mode ----------
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const partyVar = (p) => (p === "D" ? "var(--dem)" : p === "R" ? "var(--rep)" : "var(--ink-3)");
  $("#modeSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setMode(b.dataset.mode); });
  function setMode(m) {
    state.mode = m;
    $("#view-results").dataset.mode = m;
    $("#modeSeg").querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", b.dataset.mode === m));
    closeSheet(); hideTip();
    if (m === "gov" && state.level !== "state") setLevel("state");
    resetInfo(); drawMap();
    if (m === "gov") renderGov();
    if (m === "ok") renderOK();
    if (m === "pres") requestAnimationFrame(() => { popChart && popChart.resize(); evChart && evChart.resize(); });
  }

  // Governor: signed margin, + = Democratic win, - = Republican win, null = other/pending
  function govMargin(st) {
    const r = state.gov && state.gov[st];
    if (!r || r.status === "pending" || !r.candidates.length) return null;
    const [a, b] = r.candidates;
    const m = (a.votes - (b ? b.votes : 0)) / r.total;
    return a.party === "D" ? m : a.party === "R" ? -m : null;
  }
  function govRows(r, max) {
    const cs = r.candidates.slice(0, max || 4);
    const rest = r.candidates.slice(max || 4).reduce((a, c) => a + c.votes, 0);
    const row = (label, n, c, won) => `
      <div class="bar-row" style="--c:${c}">
        <span class="label">${label}${won ? ' <span class="won">✓</span>' : ""}</span><span class="val">${pct(n / r.total)} · ${fmt(n)}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${(n / r.total) * 100}%"></div></div>
      </div>`;
    return cs.map((c) => row(`${esc(c.name)} (${esc(c.party || "?")})`, c.votes, partyVar(c.party), c.winner)).join("") +
      (rest > 0 ? row("Others", rest, "var(--ink-3)", false) : "");
  }
  function govStatusLabel(r) {
    return r.status === "unofficial" ? `${r.year} · Latest count` : r.status === "certified" ? `${r.year} · Final` : `${r.year} · Pending`;
  }

  function setYear(y) {
    state.year = y;
    yearSeg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", b.dataset.year === y));
    renderResults();
  }
  function setLevel(l) {
    state.level = l; state.selCounty = null;
    $("#levelSeg").querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", b.dataset.level === l));
    resetInfo(); drawMap();
  }

  // ---------- map ----------
  const svg = d3.select("#map");
  const gRoot = svg.append("g"), gUnits = gRoot.append("g"), gBorders = gRoot.append("g"), gHl = gRoot.append("g");
  const path = d3.geoPath();
  const W = 975, H = 610;
  const zoom = d3.zoom().scaleExtent([1, 14]).translateExtent([[0, 0], [W, H]])
    .on("zoom", (e) => gRoot.attr("transform", e.transform));
  svg.call(zoom).on("dblclick.zoom", null);
  $("#zoomIn").onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1.6);
  $("#zoomOut").onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1 / 1.6);
  $("#zoomReset").onclick = () => { svg.transition().duration(500).call(zoom.transform, d3.zoomIdentity); };

  let statesGeo, countiesGeo, stateMesh;
  function unitValue(d) {
    const yr = state.data[state.year];
    if (state.level === "county") return yr.counties[d.id] || yr.states[d.id.slice(0, 2)];
    return yr.states[d.id];
  }
  function drawMap() {
    if (!statesGeo) return;
    const feats = state.level === "county" ? countiesGeo : statesGeo;
    const sel = gUnits.selectAll("path.unit").data(feats, (d) => state.level + d.id);
    sel.exit().remove();
    sel.enter().append("path")
      .attr("class", "unit" + (state.level === "county" ? " county" : ""))
      .attr("d", path)
      .on("pointermove", onHover).on("pointerleave", hideTip).on("click", onTap)
      .merge(sel)
      .attr("fill", (d) => {
        if (state.mode === "gov") {
          const r = state.gov && state.gov[M.states[d.id] ? M.states[d.id][1] : ""];
          if (r && r.status !== "pending" && r.candidates.length && !["D", "R"].includes(r.candidates[0].party)) return cssVar("--ink-3");
          return colorScale(govMargin(M.states[d.id] ? M.states[d.id][1] : ""));
        }
        return colorScale(marginOf(unitValue(d)));
      });
    gBorders.selectAll("path").data(state.level === "county" ? [stateMesh] : []).join("path").attr("class", "state-border").attr("d", path);
    svg.attr("aria-label", state.mode === "gov" ? "Map of the most recent governor race in each state" : `Map of ${state.year} presidential results by ${state.level}`);
    drawHighlight();
  }
  function drawHighlight() {
    const f = state.selected && statesGeo ? statesGeo.filter((d) => d.id === state.selected) : [];
    // in county view, also outline the tapped county
    const c = state.level === "county" && state.selCounty && countiesGeo ? countiesGeo.filter((d) => d.id === state.selCounty) : [];
    gHl.selectAll("path").data([...f, ...c], (d) => d.id).join("path")
      .attr("class", (d) => (d.id.length === 5 ? "hl hl-county" : c.length ? "hl hl-soft" : "hl")).attr("d", path);
  }

  function unitTitle(d) {
    const st = M.states[d.id.slice(0, 2)];
    const isCounty = state.level === "county" && state.data[state.year].counties[d.id];
    if (!isCounty) return st[0];
    const name = d.properties.name, suffix = st[1] === "LA" ? " Parish" : st[1] === "AK" || /city$/i.test(name) ? "" : " County";
    return `${name}${suffix}, ${st[1]}`;
  }
  function voteRows(v) {
    const race = M.races[state.year];
    return `<div class="tt-row"><span class="sw" style="--c:var(--dem)"></span>${race.dem}<span class="v">${pct(v[0] / v[2])}</span></div>
      <div class="tt-row"><span class="sw" style="--c:var(--rep)"></span>${race.rep}<span class="v">${pct(v[1] / v[2])}</span></div>`;
  }
  const tip = $("#tooltip"), wrap = $("#mapWrap");
  function onHover(evt, d) {
    if (evt.pointerType !== "mouse") return;
    const v = unitValue(d);
    if (state.mode === "gov") {
      const st = M.states[d.id.slice(0, 2)], r = state.gov && state.gov[st[1]];
      tip.innerHTML = `<div class="tt-title">${st[0]}</div>` + (r && r.status !== "pending"
        ? r.candidates.slice(0, 2).map((c) => `<div class="tt-row"><span class="sw" style="--c:${partyVar(c.party)}"></span>${esc(c.name)}<span class="v">${pct(c.votes / r.total)}</span></div>`).join("") +
          `<div class="tt-margin">Governor · ${govStatusLabel(r)}</div>`
        : `<div class="tt-margin">Governor · ${r ? r.year + " results pending" : "No race"}</div>`);
    } else
    tip.innerHTML = `<div class="tt-title">${unitTitle(d)}</div>` +
      (v ? voteRows(v) + `<div class="tt-margin">${marginLabel(marginOf(v))} · ${fmt(v[2])} votes</div>` : '<div class="tt-margin">No data</div>');
    const r = wrap.getBoundingClientRect();
    tip.hidden = false;
    let x = evt.clientX - r.left + 14, y = evt.clientY - r.top + 14;
    if (x + tip.offsetWidth > r.width) x = Math.max(4, x - tip.offsetWidth - 28);
    if (y + tip.offsetHeight > r.height) y = Math.max(4, y - tip.offsetHeight - 28);
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function hideTip() { tip.hidden = true; }

  const mapInfo = $("#mapInfo");
  function resetInfo() { mapInfo.innerHTML = state.mode === "gov" ? "Tap a state to see its most recent governor's race. Light gray: results not posted yet. Dark gray: won by a third party." : "Tap a state to see its results. Pinch to zoom."; }
  function onTap(evt, d) {
    hideTip();
    const fips = d.id.slice(0, 2);
    state.selected = fips;
    state.selCounty = state.level === "county" && state.mode !== "gov" ? d.id : null;
    drawHighlight();
    if (state.level === "state" || state.mode === "gov") { openSheet(fips); return; }
    const v = unitValue(d);
    mapInfo.innerHTML = `<div class="mi-head"><b>${unitTitle(d)}</b><button type="button" data-open="${fips}">${M.states[fips][1]} details</button></div>` +
      (v ? voteRows(v) + `<div class="tt-margin">${marginLabel(marginOf(v))} · ${fmt(v[2])} votes</div>` : "No data");
  }
  mapInfo.addEventListener("click", (e) => { const b = e.target.closest("[data-open]"); if (b) openSheet(b.dataset.open); });

  function zoomToState(fips) {
    const f = statesGeo.find((d) => d.id === fips); if (!f) return;
    const [[x0, y0], [x1, y1]] = path.bounds(f);
    const k = Math.min(10, 0.85 / Math.max((x1 - x0) / W, (y1 - y0) / H));
    svg.transition().duration(650).call(zoom.transform,
      d3.zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
  }

  // ---------- bottom sheet ----------
  const sheet = $("#sheet"), backdrop = $("#sheetBackdrop");
  let stateChart;
  function openSheet(fips) {
    state.selected = fips; drawHighlight();
    renderSheet();
    sheet.hidden = false; backdrop.hidden = false;
    requestAnimationFrame(() => { sheet.classList.add("show"); backdrop.classList.add("show"); });
    sheet.querySelector(".sheet-body").scrollTop = 0;
    $("#sheetClose").focus({ preventScroll: true });
  }
  function closeSheet() {
    if (sheet.hidden) return;
    sheet.classList.remove("show"); backdrop.classList.remove("show");
    sheet.style.transform = "";
    setTimeout(() => { sheet.hidden = true; backdrop.hidden = true; }, 300);
  }
  $("#sheetClose").onclick = closeSheet;
  backdrop.onclick = closeSheet;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });
  // drag the grab handle down to dismiss
  (function () {
    const grab = $("#sheetGrab"); let y0 = null, dy = 0;
    grab.addEventListener("pointerdown", (e) => { y0 = e.clientY; dy = 0; sheet.classList.add("dragging"); grab.setPointerCapture(e.pointerId); });
    grab.addEventListener("pointermove", (e) => {
      if (y0 == null) return; dy = Math.max(0, e.clientY - y0);
      sheet.style.transform = `translate(-50%, ${dy}px)`;
    });
    const end = () => {
      if (y0 == null) return; y0 = null; sheet.classList.remove("dragging");
      if (dy > 90) closeSheet(); else sheet.style.transform = "";
    };
    grab.addEventListener("pointerup", end); grab.addEventListener("pointercancel", end);
  })();

  function renderSheet() {
    const fips = state.selected; if (!fips) return;
    $("#sheetPres").hidden = state.mode === "gov";
    $("#sheetNote").hidden = state.mode !== "gov";
    if (state.mode === "gov") {
      const st = M.states[fips], r = state.gov && state.gov[st[1]];
      $("#stateName").textContent = st[0];
      if (!r) {
        $("#stateEyebrow").textContent = "Governor";
        $("#stateBars").innerHTML = '<p class="race-pending">No governor election data.</p>';
        $("#sheetNote").textContent = "";
        return;
      }
      $("#stateEyebrow").textContent = `Governor · ${govStatusLabel(r)}`;
      $("#stateBars").innerHTML = r.status === "pending" || !r.candidates.length
        ? `<p class="race-pending">Results for the ${r.year} governor's race have not been posted yet.</p>`
        : govRows(r, 5);
      $("#sheetNote").innerHTML = (r.status === "unofficial" ? "Latest available count; totals can change until the state certifies them. " : "") +
        (r.source ? `Source: <a href="${r.source}" rel="noopener">Wikipedia</a>` : "");
      return;
    }
    const race = M.races[state.year];
    const v = state.data[state.year].states[fips];
    $("#stateName").textContent = M.states[fips][0];
    $("#stateEyebrow").textContent = `${state.year} · ${stateEV(state.year, fips)} electoral votes`;
    const row = (label, n, c) => `
      <div class="bar-row" style="--c:${c}">
        <span class="label">${label}</span><span class="val">${pct(n / v[2])} · ${fmt(n)}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${(n / v[2]) * 100}%"></div></div>
      </div>`;
    const other = v[2] - v[0] - v[1];
    $("#stateBars").innerHTML = row(race.dem + " (D)", v[0], "var(--dem)") + row(race.rep + " (R)", v[1], "var(--rep)") +
      (other > 0 ? row("Other candidates", other, "var(--ink-3)") : "");

    const ms = YEARS.map((y) => { const m = marginOf(state.data[y].states[fips]); return m == null ? null : +(m * 100).toFixed(1); });
    $("#sheetYears").innerHTML = YEARS.map((y, i) =>
      `<button type="button" data-year="${y}" aria-pressed="${y === state.year}"><b>${y}</b><span style="--c:${partyColor(ms[i])}"><i></i>${marginLabel(ms[i] / 100)}</span></button>`).join("");

    const dem = cssVar("--dem"), rep = cssVar("--rep");
    if (stateChart) stateChart.destroy();
    stateChart = new Chart($("#stateChart"), {
      type: "line",
      data: { labels: YEARS, datasets: [{
        label: "Margin", data: ms, borderColor: cssVar("--ink-3"), borderWidth: 2, tension: 0.25,
        pointRadius: YEARS.map((y) => (y === state.year ? 8 : 5)), pointHoverRadius: 9,
        pointBackgroundColor: ms.map((m) => (m >= 0 ? dem : rep)), pointBorderColor: cssVar("--surface"), pointBorderWidth: 2
      }] },
      options: baseOptions({
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => " " + marginLabel(c.parsed.y / 100) } } },
        scales: { y: { ticks: { callback: (t) => (t === 0 ? "Even" : (t > 0 ? "D+" : "R+") + Math.abs(t)) },
          grid: { color: (c) => (c.tick.value === 0 ? cssVar("--ink-3") : cssVar("--line")) } } },
        onClick: (e, els) => { if (els.length) setYear(YEARS[els[0].index]); }
      })
    });
  }
  $("#sheetYears").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setYear(b.dataset.year); });

  // ---------- charts ----------
  function deepMerge(a, b) {
    for (const k in b) {
      if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) && typeof b[k] !== "function") a[k] = deepMerge(a[k] || {}, b[k]);
      else a[k] = b[k];
    }
    return a;
  }
  function baseOptions(extra) {
    const ink2 = cssVar("--ink-2"), line = cssVar("--line");
    return deepMerge({
      responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "top", align: "start", labels: { color: ink2, usePointStyle: true, pointStyle: "rectRounded", boxWidth: 10, padding: 12 } },
        tooltip: { backgroundColor: cssVar("--surface"), titleColor: cssVar("--ink"), bodyColor: cssVar("--ink"), borderColor: line,
          borderWidth: 1, padding: 10, cornerRadius: 10, boxPadding: 4, usePointStyle: true }
      },
      scales: {
        x: { ticks: { color: ink2 }, grid: { display: false }, border: { color: line } },
        y: { ticks: { color: ink2 }, grid: { color: line }, border: { display: false } }
      }
    }, extra || {});
  }
  const winLine = {
    id: "winLine",
    afterDatasetsDraw(chart) {
      const y = chart.scales.y.getPixelForValue(270), { left, right } = chart.chartArea, ctx = chart.ctx;
      ctx.save(); ctx.strokeStyle = cssVar("--ink-3"); ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = cssVar("--ink-2"); ctx.font = "600 11px system-ui, sans-serif";
      ctx.textAlign = "right"; ctx.fillText("270 to win", right, y - 5); ctx.restore();
    }
  };

  let popChart, evChart;
  function renderCharts() {
    const dem = cssVar("--dem"), rep = cssVar("--rep"), surf = cssVar("--surface");
    const share = (y, i) => { const t = nationalTotals(y); return +((t[i] / t[2]) * 100).toFixed(2); };
    const rad = YEARS.map((y) => (y === state.year ? 7 : 4));
    const ds = (label, i, c) => ({ label, data: YEARS.map((y) => share(y, i)), borderColor: c, backgroundColor: c, borderWidth: 2,
      pointRadius: rad, pointHoverRadius: 8, pointBorderColor: surf, pointBorderWidth: 2, tension: 0.25 });
    if (popChart) popChart.destroy();
    popChart = new Chart($("#popChart"), {
      type: "line",
      data: { labels: YEARS, datasets: [ds("Democrat", 0, dem), ds("Republican", 1, rep)] },
      options: baseOptions({
        scales: { y: { suggestedMin: 44, suggestedMax: 54, ticks: { callback: (t) => t + "%" } } },
        plugins: { tooltip: { callbacks: {
          title: (c) => c[0].label + ": " + M.races[c[0].label].dem + " vs " + M.races[c[0].label].rep,
          label: (c) => ` ${c.dataset.label}: ${c.parsed.y.toFixed(1)}%` } } },
        onClick: (e, els) => { if (els.length) setYear(YEARS[els[0].index]); }
      })
    });
    const bar = (label, k, c) => ({ label, data: YEARS.map((y) => M.races[y].ev[k]),
      backgroundColor: YEARS.map((y) => (y === state.year ? c : d3.color(c).copy({ opacity: 0.5 }).formatRgb())),
      borderRadius: 4, borderSkipped: "start", categoryPercentage: 0.7, barPercentage: 0.9 });
    if (evChart) evChart.destroy();
    evChart = new Chart($("#evChart"), {
      type: "bar",
      data: { labels: YEARS, datasets: [bar("Democrat", "dem", dem), bar("Republican", "rep", rep)] },
      options: baseOptions({
        scales: { y: { min: 0, max: 400, ticks: { stepSize: 100 } } },
        plugins: { tooltip: { callbacks: {
          label: (c) => ` ${c.datasetIndex ? M.races[c.label].rep : M.races[c.label].dem}: ${c.parsed.y}`,
          footer: (c) => M.races[c[0].label].note || "" } } },
        onClick: (e, els) => { if (els.length) setYear(YEARS[els[0].index]); }
      }),
      plugins: [winLine]
    });
  }

  // ---------- summary, lists, table ----------
  function renderSummary() {
    const race = M.races[state.year], tot = nationalTotals(state.year), demWon = race.ev.dem > race.ev.rep;
    const card = (party, name, ev, votes, won, c) => `
      <div class="cand" style="--c:${c}">
        <div class="party"><span>${party}</span>${won ? '<span class="badge">✓ Won</span>' : ""}</div>
        <div class="name">${name}</div>
        <div class="ev">${ev}</div><div class="ev-label">electoral votes</div>
        <div class="pv">${pct(votes / tot[2])} of vote</div>
      </div>`;
    $("#summary").innerHTML = card("Democrat", race.dem, race.ev.dem, tot[0], demWon, "var(--dem)") +
      card("Republican", race.rep, race.ev.rep, tot[1], !demWon, "var(--rep)");
  }
  function renderLists() {
    $("#closeTitle").textContent = `Closest states in ${state.year}`;
    $("#closeList").innerHTML = closestStates(state.year, 8).map((r) =>
      `<li><button type="button" data-f="${r.f}"><span class="sw" style="--c:${partyColor(r.m)}"></span>${M.states[r.f][0]}
        <span class="m">${marginLabel(r.m)}</span><span class="chev">›</span></button></li>`).join("");
    const rows = Object.entries(state.data[state.year].states).filter(([f]) => M.states[f])
      .sort((a, b) => M.states[a[0]][0].localeCompare(M.states[b[0]][0]));
    $("#stateTable tbody").innerHTML = rows.map(([f, v]) =>
      `<tr data-f="${f}"><td>${M.states[f][0]}</td><td class="num">${pct(v[0] / v[2])}</td>
        <td class="num">${pct(v[1] / v[2])}</td><td class="num">${marginLabel(marginOf(v))}</td></tr>`).join("");
  }
  $("#closeList").addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (b) { zoomToState(b.dataset.f); openSheet(b.dataset.f); } });
  $("#stateTable").addEventListener("click", (e) => { const r = e.target.closest("[data-f]"); if (r) { zoomToState(r.dataset.f); openSheet(r.dataset.f); } });

  // ---------- home ----------
  function renderHome() {
    const y = LATEST, race = M.races[y], tot = nationalTotals(y), ev = race.ev;
    const total = ev.dem + ev.rep;
    $("#homeLatest").innerHTML = `
      <div class="latest-top"><strong>${y} Presidential</strong><span>View map ›</span></div>
      <div class="evbar"><div style="--c:var(--dem);width:${(ev.dem / total) * 100}%"></div><div style="--c:var(--rep);flex:1"></div><span class="mid"></span></div>
      <div class="ev270">270 to win</div>
      <div class="evlabels">
        <div><b>${ev.dem}</b>${race.dem}<br><small>${pct(tot[0] / tot[2])} of vote</small></div>
        <div class="r"><b>${ev.rep}</b>${race.rep}<br><small>${pct(tot[1] / tot[2])} of vote</small></div>
      </div>`;
    $("#homeChips").innerHTML = closestStates(y, 8).map((r) =>
      `<button type="button" class="chip" data-f="${r.f}"><div class="abbr"><i style="--c:${partyColor(r.m)}"></i>${M.states[r.f][1]}</div>
        <div class="nm">${M.states[r.f][0]}</div><div class="m">${marginLabel(r.m)}</div></button>`).join("");
  }
  $("#homeChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    if (state.year !== LATEST) setYear(LATEST);
    location.hash = "#/results";
    zoomToState(b.dataset.f); openSheet(b.dataset.f);
  });

  // ---------- governor panel ----------
  function renderGov() {
    const g = state.gov;
    if (!g) { $("#govSummary").innerHTML = '<p class="race-pending">Governor data could not be loaded.</p>'; $("#govPanel").innerHTML = ""; return; }
    const rows = Object.entries(g).map(([ab, r]) => ({ ab, r, name: Object.values(M.states).find((s) => s[1] === ab)[0],
      fips: Object.keys(M.states).find((f) => M.states[f][1] === ab), m: govMargin(ab) }));
    const done = rows.filter((x) => x.r.status !== "pending" && x.r.candidates.length);
    const by = (p) => done.filter((x) => x.r.candidates[0].party === p).length;
    const other = done.length - by("D") - by("R");
    const pending = rows.length - done.length;
    const n26 = rows.filter((x) => x.r.year === 2026), r26 = n26.filter((x) => x.r.status !== "pending" && x.r.candidates.length);
    $("#govSummary").innerHTML = `
      <div class="gov-counts">
        <div class="cand" style="--c:var(--dem)"><div class="party"><span>Democrat</span></div><div class="ev">${by("D")}</div><div class="ev-label">governor races won</div></div>
        <div class="cand" style="--c:var(--rep)"><div class="party"><span>Republican</span></div><div class="ev">${by("R")}</div><div class="ev-label">governor races won</div></div>
      </div>
      <div class="status-banner"><div>Each state's <b>most recent</b> governor's race. ${r26.length} of ${n26.length} races from Nov 3, 2026 have results posted.
        ${other ? ` ${other} won by another party.` : ""}${pending ? ` ${pending} pending.` : ""}</div></div>`;

    const close = r26.slice().sort((a, b) => Math.abs(a.m ?? 1) - Math.abs(b.m ?? 1)).slice(0, 8);
    const sorted = rows.slice().sort((a, b) => a.name.localeCompare(b.name));
    $("#govPanel").innerHTML = `
      <h3 class="group-title">Closest 2026 governor races</h3>
      <ul class="list close-list">${close.map((x) => `<li><button type="button" data-f="${x.fips}">
        <span class="sw" style="--c:${partyVar(x.r.candidates[0].party)}"></span>${x.name}
        <span class="m">${x.m == null ? esc(x.r.candidates[0].party) + " win" : marginLabel(x.m)}</span><span class="chev">›</span></button></li>`).join("") ||
        '<li class="race-pending" style="padding:14px">No 2026 results posted yet.</li>'}</ul>
      <h3 class="group-title">All states</h3>
      <div class="card table-card"><table>
        <thead><tr><th>State</th><th>Year</th><th>Winner</th><th class="num">Margin</th></tr></thead>
        <tbody>${sorted.map((x) => {
          const ok = x.r.status !== "pending" && x.r.candidates.length, w = ok ? x.r.candidates[0] : null;
          const mg = ok ? (x.r.candidates[1] ? (x.r.candidates[0].votes - x.r.candidates[1].votes) / x.r.total : 1) : null;
          return `<tr data-f="${x.fips}"><td>${x.name}</td><td>${x.r.year}</td>
            <td>${w ? `<span class="pd" style="--c:${partyVar(w.party)}"></span>${esc(w.name)}` : '<span class="race-pending">Pending</span>'}</td>
            <td class="num">${mg == null ? "—" : esc(w.party) + "+" + (mg * 100).toFixed(1)}</td></tr>`; }).join("")}</tbody>
      </table></div>
      <p class="fineprint">Governor results compiled from Wikipedia, which cites state election offices. 2026 results show the latest available count and can change until each state certifies them.</p>`;
  }
  $("#govPanel").addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (b) { zoomToState(b.dataset.f); openSheet(b.dataset.f); } });

  // ---------- Oklahoma 2026 panel ----------
  const OK_OFFICIAL = "https://results.okelections.gov/OKER/?elecDate=20261103";
  function raceCard(r) {
    const title = r.office + (r.district && !/District/.test(r.office) ? ` District ${r.district}` : "");
    const head = `<div class="race-head"><div><h4>${esc(title)}</h4>${r.subtitle ? `<div class="sub">${esc(r.subtitle)}</div>` : ""}</div>`;
    if (r.status === "measure") {
      const t = r.yes + r.no;
      const row = (label, n, c) => `<div class="bar-row" style="--c:${c}"><span class="label">${label}</span><span class="val">${pct(n / t)} · ${fmt(n)}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${(n / t) * 100}%"></div></div></div>`;
      return `<div class="race-card">${head}<span class="pill">${esc(r.outcome)}</span></div>
        ${row("Yes", r.yes, "var(--accent)")}${row("No", r.no, "var(--ink-3)")}
        ${r.source && /^http/.test(r.source) ? `<a class="race-src" href="${r.source}" rel="noopener">Source</a>` : ""}</div>`;
    }
    if (r.status === "outcome")
      return `<div class="race-card">${head}<span class="pill">${esc(r.outcome)}</span></div>
        <p class="race-pending">${r.note ? esc(r.note) : `Vote totals not yet available. <a href="${OK_OFFICIAL}" rel="noopener">Official results</a>`}</p></div>`;
    if (r.status !== "reported" || !r.candidates.length)
      return `<div class="race-card">${head}<span class="pill">Pending</span></div>
        <p class="race-pending">General election results have not been posted to our source yet. <a href="${OK_OFFICIAL}" rel="noopener">Official results</a></p></div>`;
    const w = r.candidates[0], m = r.candidates[1] ? (w.votes - r.candidates[1].votes) / r.total : 1;
    return `<div class="race-card">${head}<span class="pill">${esc(w.party)}+${(m * 100).toFixed(1)}</span></div>
      ${govRows(r, 4)}${r.source && /^http/.test(r.source) ? `<a class="race-src" href="${r.source}" rel="noopener">Source</a>` : r.source ? `<span class="race-src">Source: ${esc(r.source)}</span>` : ""}</div>`;
  }
  function chamberCard(ch) {
    const ds = ch.districts || [];
    const won = (p) => ds.filter((d) => (d.candidates.find((c) => c.winner) || {}).party === p).length;
    const R = won("R"), D = won("D"), O = ds.length - R - D;
    const line = (d) => {
      const w = d.candidates.find((c) => c.winner), opp = d.candidates.filter((c) => !c.winner);
      const tag = d.note || (d.unopposed ? "Unopposed" : opp.length ? "def. " + opp.map((c) => `${esc(c.name)} (${c.party})`).join(", ") : "");
      return `<li><span class="dn">${d.district}</span><div>${w ? `<span class="w"><span class="pd" style="--c:${partyVar(w.party)}"></span>${esc(w.name)} (${w.party})</span>` : "Undecided"}
        <div class="o">${tag}</div></div></li>`;
    };
    return `<div class="race-card"><div class="race-head"><h4>${esc(ch.chamber)}</h4><span class="pill">${ds.length} seats up</span></div>
      <div class="seat-tally"><div style="--c:var(--rep);flex:${R}"></div><div style="--c:var(--dem);flex:${D}"></div>${O ? `<div style="--c:var(--ink-3);flex:${O}"></div>` : ""}</div>
      <div class="seat-legend"><span><i style="--c:var(--rep)"></i>Republican ${R}</span><span><i style="--c:var(--dem)"></i>Democrat ${D}</span>${O ? `<span><i style="--c:var(--ink-3)"></i>Other/undecided ${O}</span>` : ""}</div>
      <details class="districts"><summary>All ${ds.length} districts</summary><ul class="district-list">${ds.map(line).join("")}</ul></details>
      ${ch.source ? `<a class="race-src" href="${ch.source}" rel="noopener">Source</a>` : ""}</div>`;
  }
  let okTab = "now", okRace = null, okCounty = null, okView = "margin", okOffice = null, okPlayTimer = null, okZoomT = null;
  function renderOK() {
    const el = $("#okPanel");
    stopOKPlay();
    el.innerHTML = `<div class="seg seg-full" id="okTabSeg" role="radiogroup" aria-label="Oklahoma view">
        <button type="button" role="radio" data-t="now" aria-checked="${okTab === "now"}">Nov 3, 2026</button>
        <button type="button" role="radio" data-t="past" aria-checked="${okTab === "past"}">Map</button>
        <button type="button" role="radio" data-t="local" aria-checked="${okTab === "local"}">Local</button>
      </div><div id="okBody"></div>`;
    if (okTab === "past") renderOKPast(); else if (okTab === "local") renderOKLocal(); else renderOKNow();
  }
  $("#okPanel").addEventListener("click", (e) => {
    const t = e.target.closest("#okTabSeg button");
    if (t) { okTab = t.dataset.t; renderOK(); return; }
    const off = e.target.closest("#okOfficeSeg button");
    if (off) { stopOKPlay(); okOffice = off.dataset.office; const rs = okRacesOf(okOffice); okRace = rs[rs.length - 1].id; renderOKPast(); return; }
    const yr = e.target.closest("#okYears button");
    if (yr) { stopOKPlay(); setOKRace(yr.dataset.race); return; }
    const vw = e.target.closest("#okViewSeg button");
    if (vw && !vw.disabled) { okView = vw.dataset.view; updateOKMap(); return; }
    if (e.target.closest("#okPlay")) { okPlayTimer ? stopOKPlay() : startOKPlay(); return; }
    const r = e.target.closest("[data-race]");
    if (r) { stopOKPlay(); const rr = okRaceById(r.dataset.race); okOffice = rr.office; okRace = rr.id; renderOKPast(); scrollToOKMap(); return; }
    const c = e.target.closest("[data-county]");
    if (c) { selectOKCounty(c.dataset.county, true); return; }
    const city = e.target.closest("[data-city-go]");
    if (city) { okCity = city.dataset.cityGo; okTab = "local"; renderOK(); scroller().scrollTop = 0; return; }
    if (e.target.closest("#okZoomIn")) okZoomBy(1.6);
    if (e.target.closest("#okZoomOut")) okZoomBy(1 / 1.6);
    if (e.target.closest("#okZoomReset")) okZoomReset();
  });

  // ---------- Oklahoma interactive map ----------
  const OK_OFFICES = ["President", "Governor", "U.S. Senate"];
  const OK_CITIES = [
    { city: "Oklahoma City", lon: -97.5164, lat: 35.4676, county: "40109" },
    { city: "Tulsa", lon: -95.9928, lat: 36.154, county: "40143" }
  ];
  const albers = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]); // same projection as the us-atlas albers files
  const okRaceById = (id) => state.okHist.races.find((r) => r.id === id);
  const okRacesOf = (office) => state.okHist.races.filter((r) => r.office === office).sort((a, b) => a.year - b.year);
  function okPrevRace(race) {
    const rs = okRacesOf(race.office), i = rs.findIndex((r) => r.id === race.id);
    return i > 0 ? rs[i - 1] : null;
  }
  const okName = (fips) => ((okFeatures().find((d) => d.id === fips) || {}).properties || {}).name || fips;
  function scrollToOKMap() { const m = document.getElementById("okMapCard"); if (m) m.scrollIntoView({ block: "start", behavior: "smooth" }); }

  function renderOKPast() {
    const H = state.okHist, el = $("#okBody");
    if (!H) { el.innerHTML = '<p class="race-pending">Past Oklahoma results could not be loaded.</p>'; return; }
    let race = okRaceById(okRace) || H.races[0];
    okRace = race.id; okOffice = race.office;
    const offices = OK_OFFICES.filter((o) => okRacesOf(o).length);
    const names = okFeatures().map((d) => d.properties.name).sort();
    el.innerHTML = `
      <div class="card okx-controls">
        <div class="seg seg-sm" id="okOfficeSeg" role="radiogroup" aria-label="Office">${offices.map((o) =>
          `<button type="button" role="radio" data-office="${esc(o)}" aria-checked="${o === okOffice}">${esc(o)}</button>`).join("")}</div>
        <div class="okx-timeline">
          <button type="button" class="okx-play" id="okPlay" aria-label="Play through the years">▶</button>
          <div class="okx-years" id="okYears" role="radiogroup" aria-label="Year"></div>
        </div>
        <div class="seg seg-sm" id="okViewSeg" role="radiogroup" aria-label="Map view">
          <button type="button" role="radio" data-view="margin">Margin</button>
          <button type="button" role="radio" data-view="shift">Shift</button>
          <button type="button" role="radio" data-view="turnout">Turnout</button>
        </div>
      </div>
      <div class="summary" id="okSummary"></div>
      <div class="card map-card okx-mapcard" id="okMapCard">
        <div class="map-head">
          <input type="search" id="okSearch" class="okx-search" list="okCountyList" placeholder="Find a county" aria-label="Find a county" autocomplete="off">
          <datalist id="okCountyList">${names.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
          <div class="map-tools">
            <button type="button" class="icon-btn" id="okZoomOut" aria-label="Zoom out">−</button>
            <button type="button" class="icon-btn" id="okZoomIn" aria-label="Zoom in">+</button>
            <button type="button" class="icon-btn" id="okZoomReset" aria-label="Reset map"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button>
          </div>
        </div>
        <h3 class="okx-maptitle" id="okMapTitle"></h3>
        <div class="map-wrap okx-wrap" id="okWrap">
          <svg id="okMap" role="img"></svg>
          <div class="tooltip" id="okTip" hidden></div>
        </div>
        <div class="legend okx-legend" id="okLegend" aria-hidden="true"></div>
        <p class="okx-hint">Tap a county for its full history · pinch or scroll to zoom · tap a <span class="okx-pin-dot"></span> city for local results</p>
      </div>
      <div id="okCountyPanel"></div>
      <details class="card okx-table"><summary>All 77 counties</summary><div class="table-scroll" id="okTable"></div></details>
      <div id="okYearList"></div>`;
    $("#okSearch").addEventListener("change", (e) => {
      const v = e.target.value.trim().toLowerCase().replace(/ county$/, "");
      const f = okFeatures().find((d) => d.properties.name.toLowerCase() === v);
      if (f) { selectOKCounty(f.id, false); okZoomTo(f.id); e.target.blur(); }
    });
    buildOKMap();
    updateOKMap();
  }

  function setOKRace(id) {
    okRace = id; const r = okRaceById(id); okOffice = r.office;
    updateOKMap();
  }

  function buildOKMap() {
    const feats = okFeatures(), svgEl = document.getElementById("okMap");
    if (!feats.length || !svgEl) return;
    const b = path.bounds({ type: "FeatureCollection", features: feats }), pad = 6;
    const [x0, y0, w, h] = [b[0][0] - pad, b[0][1] - pad, b[1][0] - b[0][0] + pad * 2, b[1][1] - b[0][1] + pad * 2];
    const svg = d3.select(svgEl).attr("viewBox", [x0, y0, w, h].join(" "));
    const root = svg.append("g").attr("class", "okx-root");
    root.append("g").attr("class", "okx-counties").selectAll("path").data(feats, (d) => d.id).join("path")
      .attr("class", "okc").attr("d", path)
      .on("pointermove", (e, d) => { if (e.pointerType === "mouse") showOKTip(e, d.id); })
      .on("pointerleave", () => { $("#okTip").hidden = true; })
      .on("click", (e, d) => { $("#okTip").hidden = true; selectOKCounty(d.id, false); });
    root.append("g").attr("class", "okx-labels").selectAll("text").data(feats, (d) => d.id).join("text")
      .attr("transform", (d) => `translate(${path.centroid(d)})`).text((d) => d.properties.name);
    root.append("g").attr("class", "okx-hl");
    const pins = root.append("g").attr("class", "okx-pins").selectAll("g").data(OK_CITIES).join("g")
      .attr("class", "okx-pin").attr("role", "button").attr("tabindex", 0)
      .attr("aria-label", (c) => `${c.city} local results`)
      .on("click", (e, c) => { e.stopPropagation(); okCity = c.city; okTab = "local"; renderOK(); scroller().scrollTop = 0; })
      .on("keydown", (e, c) => { if (e.key === "Enter") { okCity = c.city; okTab = "local"; renderOK(); } })
      .on("pointermove", (e, c) => { if (e.pointerType === "mouse") showOKCityTip(e, c); })
      .on("pointerleave", () => { $("#okTip").hidden = true; });
    const u = w / 100; // 1% of the map width, in map units
    pins.append("circle").attr("r", 2 * u);
    pins.append("circle").attr("class", "core").attr("r", 0.75 * u);
    pins.append("text").attr("x", 2.7 * u).attr("y", 1 * u).style("font-size", `${2.9 * u}px`).style("stroke-width", `${0.7 * u}px`).text((c) => c.city);
    const zoom = d3.zoom().scaleExtent([1, 8]).translateExtent([[x0, y0], [x0 + w, y0 + h]])
      .on("zoom", (e) => {
        okZoomT = e.transform; root.attr("transform", e.transform);
        const k = e.transform.k;
        root.select(".okx-labels").classed("show", k >= 2.2).selectAll("text").style("font-size", `${(3.1 * w / 100) / k}px`)
          .style("stroke-width", `${(0.5 * w / 100) / k}px`);
        root.selectAll(".okx-pin").attr("transform", (c) => `translate(${albers([c.lon, c.lat])}) scale(${1 / k})`);
      });
    svg.call(zoom).on("dblclick.zoom", null);
    svgEl.__zoom_behavior = zoom; svgEl.__box = [x0, y0, w, h];
    svg.call(zoom.transform, okZoomT || d3.zoomIdentity);
  }
  function okZoomBy(f) { const s = document.getElementById("okMap"); d3.select(s).transition().duration(300).call(s.__zoom_behavior.scaleBy, f); }
  function okZoomReset() { const s = document.getElementById("okMap"); d3.select(s).transition().duration(450).call(s.__zoom_behavior.transform, d3.zoomIdentity); }
  function okZoomTo(fips) {
    const s = document.getElementById("okMap"), f = okFeatures().find((d) => d.id === fips);
    if (!s || !f) return;
    const [[a, b], [c, d]] = path.bounds(f), [x0, y0, w, h] = s.__box;
    const k = Math.min(6, 0.45 / Math.max((c - a) / w, (d - b) / h));
    const cx = (a + c) / 2, cy = (b + d) / 2;
    d3.select(s).transition().duration(600).call(s.__zoom_behavior.transform,
      d3.zoomIdentity.translate(x0 + w / 2, y0 + h / 2).scale(k).translate(-cx, -cy));
  }

  // value + color for the current view
  function okValue(fips) {
    const race = okRaceById(okRace), v = race.counties[fips];
    if (!v) return null;
    if (okView === "turnout") return { v: v[2] };
    const m = marginOf(v);
    if (okView === "shift") { const p = okPrevRace(race), pv = p && p.counties[fips]; return pv ? { v: m - marginOf(pv) } : null; }
    return { v: m };
  }
  let okTurnoutScale = null;
  function okColor(fips) {
    const x = okValue(fips);
    if (!x) return cssVar("--line");
    if (okView === "turnout") return okTurnoutScale(x.v);
    if (okView === "shift") return colorScale(Math.max(-0.4, Math.min(0.4, x.v * 2.5)));
    return colorScale(x.v);
  }

  function updateOKMap() {
    const race = okRaceById(okRace); if (!race) return;
    const prev = okPrevRace(race);
    if (okView === "shift" && !prev) okView = "margin";
    // controls
    $("#okYears").innerHTML = okRacesOf(okOffice).map((r) =>
      `<button type="button" role="radio" data-race="${r.id}" aria-checked="${r.id === race.id}">${r.year}</button>`).join("");
    $("#okViewSeg").querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-checked", b.dataset.view === okView);
      b.disabled = b.dataset.view === "shift" && !prev;
      b.title = b.disabled ? `No earlier ${race.office} race to compare` : "";
    });
    $("#okPlay").disabled = okRacesOf(okOffice).length < 2;
    // statewide summary
    const st = race.state, demWon = st[0] > st[1];
    const won = (p) => Object.values(race.counties).filter((v) => (p === "D" ? v[0] > v[1] : v[1] > v[0])).length;
    $("#okSummary").innerHTML = [["Democrat", race.dem, st[0], "var(--dem)", demWon, won("D")], ["Republican", race.rep, st[1], "var(--rep)", !demWon, won("R")]].map(([p, n, v, c, w, cw]) => `
      <div class="cand" style="--c:${c}">
        <div class="party"><span>${p}</span>${w ? '<span class="badge">✓ Won</span>' : ""}</div>
        <div class="name">${esc(n)}</div>
        <div class="ev">${pct(v / st[2])}</div><div class="ev-label">${fmt(v)} votes</div>
        <div class="pv">${cw} of 77 counties</div>
      </div>`).join("");
    // map title + legend
    const viewName = { margin: "winning margin", shift: `shift since ${prev ? prev.year : ""}`, turnout: "votes cast" }[okView];
    $("#okMapTitle").textContent = `${race.year} ${race.office} · ${viewName}`;
    $("#okMap").setAttribute("aria-label", `Oklahoma ${race.year} ${race.office} by county, ${viewName}`);
    const totals = Object.values(race.counties).map((v) => v[2]);
    const lo = d3.min(totals), hi = d3.max(totals);
    const tInterp = d3.interpolateLab(cssVar("--surface-2"), cssVar("--primary"));
    okTurnoutScale = (n) => tInterp(0.12 + 0.88 * (Math.log(n) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)));
    const grad = $("#legendBar").style.background;
    $("#okLegend").innerHTML = okView === "turnout"
      ? `<span>${fmt(lo)}</span><div class="legend-bar" style="background:linear-gradient(90deg,${d3.range(0, 1.01, 0.1).map((t) => tInterp(0.12 + 0.88 * t)).join(",")})"></div><span>${fmt(hi)} votes</span>`
      : okView === "shift"
        ? `<span>Shift R+16</span><div class="legend-bar" style="background:${grad}"></div><span>D+16</span>`
        : `<span>R+40</span><div class="legend-bar" style="background:${grad}"></div><span>D+40</span>`;
    // recolor with a short transition (animates when playing through years)
    d3.select("#okMap").selectAll("path.okc").transition().duration(okPlayTimer ? 550 : 250)
      .attr("fill", (d) => okColor(d.id));
    drawOKHighlight();
    // table
    const rows = okCountyRows(race).map((c) => {
      const pv = prev && prev.counties[c.f], sh = pv ? marginOf(c.v) - marginOf(pv) : null;
      return `<tr data-county="${c.f}"${c.f === okCounty ? ' class="sel"' : ""}><td>${esc(c.name)}</td><td class="num">${pct(c.v[0] / c.v[2])}</td>
        <td class="num">${pct(c.v[1] / c.v[2])}</td><td class="num">${marginLabel(marginOf(c.v))}</td>
        <td class="num">${sh == null ? "—" : (sh >= 0 ? "D+" : "R+") + Math.abs(sh * 100).toFixed(1)}</td><td class="num">${fmt(c.v[2])}</td></tr>`;
    }).join("");
    $("#okTable").innerHTML = `<table><thead><tr><th>County</th><th class="num">Dem</th><th class="num">Rep</th><th class="num">Margin</th>
      <th class="num">Shift</th><th class="num">Votes</th></tr></thead><tbody>${rows}</tbody></table>`;
    renderOKCountyPanel();
    if (!okPlayTimer) $("#okYearList").innerHTML = okYearRaces(race.year);
    const chip = $("#okYears").querySelector('[aria-checked="true"]');
    if (chip) chip.scrollIntoView({ block: "nearest", inline: "center" });
  }

  function drawOKHighlight() {
    const f = okCounty ? okFeatures().filter((d) => d.id === okCounty) : [];
    d3.select("#okMap .okx-hl").selectAll("path").data(f).join("path").attr("class", "hl").attr("d", path);
    d3.select("#okMap").selectAll("path.okc").classed("dim", (d) => !!okCounty && d.id !== okCounty);
  }
  function selectOKCounty(fips, scroll) {
    okCounty = fips; drawOKHighlight(); renderOKCountyPanel();
    $("#okTable").querySelectorAll("tr[data-county]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.county === fips));
    if (scroll) { okZoomTo(fips); scrollToOKMap(); }
  }

  function okTipHTML(fips) {
    const race = okRaceById(okRace), v = race.counties[fips], x = okValue(fips);
    let line;
    if (!v) line = "No data";
    else if (okView === "turnout") line = `${fmt(v[2])} votes cast`;
    else if (okView === "shift") line = x ? `Shifted ${(x.v >= 0 ? "D+" : "R+") + Math.abs(x.v * 100).toFixed(1)} since ${okPrevRace(race).year}` : "No earlier race";
    else line = `${marginLabel(marginOf(v))} · ${fmt(v[2])} votes`;
    return `<div class="tt-title">${esc(okName(fips))} County</div>` + (v ? `
      <div class="tt-row"><span class="sw" style="--c:var(--dem)"></span>${esc(race.dem)}<span class="v">${pct(v[0] / v[2])}</span></div>
      <div class="tt-row"><span class="sw" style="--c:var(--rep)"></span>${esc(race.rep)}<span class="v">${pct(v[1] / v[2])}</span></div>` : "") +
      `<div class="tt-margin">${line}</div>`;
  }
  function placeOKTip(e, html) {
    const tip = $("#okTip"), r = $("#okWrap").getBoundingClientRect();
    tip.innerHTML = html; tip.hidden = false;
    let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
    if (x + tip.offsetWidth > r.width) x = Math.max(4, x - tip.offsetWidth - 28);
    if (y + tip.offsetHeight > r.height) y = Math.max(4, y - tip.offsetHeight - 28);
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function showOKTip(e, fips) { placeOKTip(e, okTipHTML(fips)); }
  function showOKCityTip(e, c) { placeOKTip(e, `<div class="tt-title">${esc(c.city)}</div><div class="tt-margin">Click for mayor and city council results</div>`); }

  let okHistChart = null;
  function renderOKCountyPanel() {
    const el = $("#okCountyPanel"); if (!el) return;
    if (okHistChart) { okHistChart.destroy(); okHistChart = null; }
    if (!okCounty) { el.innerHTML = ""; return; }
    const race = okRaceById(okRace), v = race.counties[okCounty], prev = okPrevRace(race);
    const pv = prev && prev.counties[okCounty], name = okName(okCounty);
    const hist = state.okHist.races.filter((r) => r.counties[okCounty]).sort((a, b) => b.year - a.year || a.office.localeCompare(b.office));
    const city = OK_CITIES.find((c) => c.county === okCounty);
    const sh = v && pv ? marginOf(v) - marginOf(pv) : null;
    const row = (label, n, tot, c) => `<div class="bar-row" style="--c:${c}"><span class="label">${label}</span><span class="val">${pct(n / tot)} · ${fmt(n)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(n / tot) * 100}%"></div></div></div>`;
    el.innerHTML = `
      <div class="card okx-county">
        <div class="race-head"><div><p class="eyebrow">${race.year} ${esc(race.office)}</p><h4 class="okx-cname">${esc(name)} County</h4></div>
          <button type="button" class="icon-btn" id="okCountyClose" aria-label="Clear county">✕</button></div>
        ${v ? row(esc(race.dem) + " (D)", v[0], v[2], "var(--dem)") + row(esc(race.rep) + " (R)", v[1], v[2], "var(--rep)") +
          (v[2] - v[0] - v[1] > 0 ? row("Others", v[2] - v[0] - v[1], v[2], "var(--ink-3)") : "") : '<p class="race-pending">No data for this race.</p>'}
        <div class="okx-stats">
          <div><b>${v ? marginLabel(marginOf(v)) : "—"}</b><span>margin</span></div>
          <div><b>${sh == null ? "—" : (sh >= 0 ? "D+" : "R+") + Math.abs(sh * 100).toFixed(1)}</b><span>${prev ? "shift since " + prev.year : "shift"}</span></div>
          <div><b>${v ? fmt(v[2]) : "—"}</b><span>votes cast</span></div>
        </div>
        ${city ? `<button type="button" class="btn btn-primary btn-block okx-citybtn" data-city-go="${esc(city.city)}">${esc(city.city)} mayor &amp; council results ›</button>` : ""}
        <h4 class="card-title okx-sub">How ${esc(name)} County has voted</h4>
        <div class="chart-box chart-sm"><canvas id="okHistChart" aria-label="${esc(name)} County margins over time"></canvas></div>
        <ul class="okx-history">${hist.map((r) => {
          const m = marginOf(r.counties[okCounty]);
          return `<li><button type="button" data-race="${r.id}" aria-pressed="${r.id === race.id}"><span class="y">${r.year}</span><span class="o">${esc(r.office)}</span>
            <span class="m" style="--c:${m >= 0 ? "var(--dem)" : "var(--rep)"}"><i></i>${marginLabel(m)}</span></button></li>`;
        }).join("")}</ul>
      </div>`;
    $("#okCountyClose").onclick = () => { okCounty = null; drawOKHighlight(); renderOKCountyPanel();
      $("#okTable").querySelectorAll("tr.sel").forEach((t) => t.classList.remove("sel")); };
    // history chart: one line per office, points colored by winning party
    const years = [...new Set(state.okHist.races.map((r) => r.year))].sort();
    const offColor = { President: cssVar("--ink"), Governor: cssVar("--accent"), "U.S. Senate": cssVar("--brand-blue") || cssVar("--primary") };
    const dem = cssVar("--dem"), rep = cssVar("--rep");
    const datasets = OK_OFFICES.filter((o) => okRacesOf(o).length).map((o) => {
      const data = years.map((y) => { const r = state.okHist.races.find((x) => x.office === o && x.year === y); const cv = r && r.counties[okCounty];
        return cv ? +(marginOf(cv) * 100).toFixed(1) : null; });
      return { label: o, data, spanGaps: true, borderColor: offColor[o], backgroundColor: offColor[o], borderWidth: 2, tension: 0.25,
        borderDash: o === "U.S. Senate" ? [5, 4] : [], pointRadius: data.map((d, i) => (d == null ? 0 : (years[i] === race.year && o === race.office ? 7 : 4))),
        pointBackgroundColor: data.map((d) => (d >= 0 ? dem : rep)), pointBorderColor: cssVar("--surface"), pointBorderWidth: 2 };
    });
    okHistChart = new Chart($("#okHistChart"), {
      type: "line", data: { labels: years, datasets },
      options: baseOptions({
        interaction: { mode: "nearest", intersect: false },
        plugins: {
          legend: { labels: { generateLabels: (ch) => ch.data.datasets.map((d, i) => ({ text: d.label, fillStyle: d.borderColor, strokeStyle: d.borderColor,
            lineWidth: 0, pointStyle: "rectRounded", hidden: !ch.isDatasetVisible(i), datasetIndex: i, fontColor: cssVar("--ink-2") })) } },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${marginLabel(c.parsed.y / 100)}` } } },
        scales: { y: { ticks: { callback: (t) => (t === 0 ? "Even" : (t > 0 ? "D+" : "R+") + Math.abs(t)) },
          grid: { color: (c) => (c.tick.value === 0 ? cssVar("--ink-3") : cssVar("--line")) } } },
        onClick: (e, els) => { if (!els.length) return; const el0 = els[0]; const o = datasets[el0.datasetIndex].label, y = years[el0.index];
          const r = state.okHist.races.find((x) => x.office === o && x.year === y); if (r) { stopOKPlay(); okOffice = o; setOKRace(r.id); } }
      })
    });
  }

  function startOKPlay() {
    const rs = okRacesOf(okOffice); if (rs.length < 2) return;
    let i = rs.findIndex((r) => r.id === okRace);
    if (i === rs.length - 1) i = -1;
    $("#okPlay").textContent = "❚❚"; $("#okPlay").setAttribute("aria-label", "Pause");
    const step = () => {
      i += 1;
      if (i >= rs.length) { stopOKPlay(); updateOKMap(); return; }
      okRace = rs[i].id; updateOKMap();
    };
    step();
    okPlayTimer = setInterval(step, 1500);
  }
  function stopOKPlay() {
    if (okPlayTimer) { clearInterval(okPlayTimer); okPlayTimer = null; }
    const b = document.getElementById("okPlay");
    if (b) { b.textContent = "▶"; b.setAttribute("aria-label", "Play through the years"); }
  }

  function okYearRaces(year) {
    const Y = state.okYears && state.okYears.years.find((y) => y.year === year);
    if (!Y || !Y.groups.length) return "";
    return `<h2 class="year-head">All ${year} results</h2>
      ${Y.groups.map((g) => `<h3 class="group-title">${esc(g.name)}</h3>${g.races.map(raceCard).join("")}`).join("")}
      <p class="fineprint">Compiled from Wikipedia, which cites the Oklahoma State Election Board. Presidential totals from the MIT Election Data and Science Lab.</p>`;
  }
  // ---------- Oklahoma local (municipal) elections ----------
  let okCity = null;
  function localCard(e) {
    const rounds = e.rounds.map((r) => {
      const rows = r.candidates.slice(0, 6).map((c) => {
        const won = e.winner && c.name === e.winner && r === e.rounds[e.rounds.length - 1];
        const color = e.partisan ? partyVar(c.party) : won ? "var(--accent)" : "var(--ink-3)";
        return `<div class="bar-row" style="--c:${color}">
          <span class="label">${esc(c.name)}${e.partisan && c.party ? ` (${esc(c.party)})` : ""}${won ? ' <span class="won">✓</span>' : ""}</span><span class="val">${pct(c.votes / r.total)} · ${fmt(c.votes)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${(c.votes / r.total) * 100}%"></div></div></div>`;
      }).join("");
      const rest = r.candidates.slice(6).reduce((a, c) => a + c.votes, 0);
      return `${e.rounds.length > 1 ? `<div class="round-label">${esc(r.label)}</div>` : ""}${rows}${rest ? `<div class="race-pending">+ ${fmt(rest)} votes for ${r.candidates.length - 6} others</div>` : ""}`;
    }).join("");
    return `<div class="race-card"><div class="race-head"><div><h4>${e.year} ${esc(e.office)}</h4>
        ${e.winner ? `<div class="sub">Winner: ${esc(e.winner)}</div>` : ""}</div><span class="pill">${e.partisan ? "Partisan" : "Nonpartisan"}</span></div>
      ${rounds}<a class="race-src" href="${e.source}" rel="noopener">Source</a></div>`;
  }
  function renderOKLocal() {
    const L = state.okLocal, el = $("#okBody");
    if (!L || !L.cities.length) { el.innerHTML = '<p class="race-pending">Local results could not be loaded.</p>'; return; }
    const city = L.cities.find((c) => c.city === okCity) || L.cities[0]; okCity = city.city;
    el.innerHTML = `
      <div class="seg seg-full" id="okCitySeg" role="radiogroup" aria-label="City">${L.cities.map((c) =>
        `<button type="button" role="radio" data-city="${esc(c.city)}" aria-checked="${c.city === city.city}">${esc(c.city)}</button>`).join("")}</div>
      <div class="status-banner"><div>Oklahoma City and Tulsa elect their mayors and councils in <b>nonpartisan</b> races; older races marked "Partisan" used party primaries. A candidate with a majority in the first round wins outright; otherwise the top two meet in a runoff or general election.</div></div>
      ${city.elections.map(localCard).join("")}
      <p class="fineprint">Compiled from Wikipedia, which cites the Oklahoma, Tulsa and Oklahoma County election boards. Local races Wikipedia doesn't cover (other cities, county offices, school boards) aren't included yet.</p>`;
  }
  $("#okPanel").addEventListener("click", (e) => {
    const b = e.target.closest("#okCitySeg button"); if (b) { okCity = b.dataset.city; renderOKLocal(); }
  });

  function okFeatures() { return countiesGeo ? countiesGeo.filter((d) => d.id.startsWith("40")) : []; }
  function okCountyRows(race) {
    const names = Object.fromEntries(okFeatures().map((d) => [d.id, d.properties.name]));
    return Object.entries(race.counties).map(([f, v]) => ({ f, v, name: names[f] || f }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  function renderOKNow() {
    const ok = state.ok, el = $("#okBody");
    if (!ok) { el.innerHTML = '<p class="race-pending">Oklahoma results could not be loaded.</p>'; return; }
    el.innerHTML = `
      <div class="status-banner"><div><b>November 3, 2026 general election.</b> ${esc(ok.statusNote)}
        <a href="${OK_OFFICIAL}" rel="noopener">Official results</a></div></div>
      ${ok.groups.map((g) => `<h3 class="group-title">${esc(g.name)}</h3>${g.races.map(raceCard).join("")}`).join("")}
      <h3 class="group-title">State legislature</h3>
      ${(ok.legislature || []).map(chamberCard).join("")}
      ${ok.judicialRetention && ok.judicialRetention.summary ? `<h3 class="group-title">Judicial retention</h3>
        <div class="race-card"><p class="race-pending" style="color:var(--ink-2)">${esc(ok.judicialRetention.summary)}</p>
        <a class="race-src" href="${ok.judicialRetention.source}" rel="noopener">Source</a></div>` : ""}
      <p class="fineprint">Compiled from Wikipedia, which cites the Oklahoma State Election Board's ${ok.status === "official" ? "official" : "unofficial"} results. Legislative results show winners only.</p>`;
  }

  function renderResults() {
    hideTip(); drawMap(); renderSummary(); renderCharts(); renderLists();
    if (!sheet.hidden && state.selected) renderSheet();
  }
  function onThemeChange() {
    buildColors();
    if (state.data) renderResults();
    if (state.mode === "gov") renderGov();
    if (state.mode === "ok") renderOK();
  }

  // ---------- remember where the person was (restored on next launch, works offline) ----------
  const UI_KEY = "pg-ui";
  const ui = store.get(UI_KEY) ? (() => { try { return JSON.parse(store.get(UI_KEY)); } catch (e) { return {}; } })() : {};
  function saveUI() {
    store.set(UI_KEY, JSON.stringify({ hash: location.hash, mode: state.mode, year: state.year, level: state.level,
      okTab, okRace, okView, okCounty, okCity }));
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveUI(); });
  window.addEventListener("pagehide", saveUI);
  window.addEventListener("hashchange", saveUI);
  if (ui.okTab) okTab = ui.okTab;
  if (ui.okRace) okRace = ui.okRace;
  if (ui.okView) okView = ui.okView;
  if (ui.okCounty) okCounty = ui.okCounty;
  if (ui.okCity) okCity = ui.okCity;
  if ((!location.hash || location.hash === "#") && ui.hash && /^#\/(home|services|results|tools|account)/.test(ui.hash)) {
    history.replaceState(null, "", ui.hash.split("?")[0]);
  }
  if (!/mode=/.test(location.hash) && ui.mode && ui.mode !== "pres") pendingMode = ui.mode;

  // ---------- Offline mode (switch in Account) + offline banner ----------
  const OFFLINE_KEY = "pg-offline-mode", SAVED_AT_KEY = "pg-saved-at";
  const offlineBar = $("#offlineBar"), offlineToggle = $("#offlineToggle"), savedStatus = $("#savedStatus"), savedUpdate = $("#savedUpdate");
  window.pgOfflineMode = () => store.get(OFFLINE_KEY) === "1";
  function tellWorker(msg) {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then((reg) => reg.active && reg.active.postMessage(msg)).catch(() => {});
  }
  function showOnline() {
    const mode = window.pgOfflineMode(), net = navigator.onLine;
    offlineBar.hidden = !mode && net;
    $("#offlineText").textContent = mode ? "Offline mode is on. Using only data saved on this device." :
      "You're offline. Showing results and tools saved on this device.";
    $("#offlineOff").hidden = !mode;
    offlineToggle.checked = mode;
    savedUpdate.disabled = mode || !net;
    savedUpdate.title = mode ? "Turn off Offline mode to update" : !net ? "Connect to the internet to update" : "";
  }
  function setOfflineMode(on) {
    store.set(OFFLINE_KEY, on ? "1" : "0");
    tellWorker({ type: "offline-mode", on });
    showOnline();
    window.dispatchEvent(new CustomEvent("pg-offline-mode", { detail: on }));
  }
  offlineToggle.addEventListener("change", () => setOfflineMode(offlineToggle.checked));
  $("#offlineOff").addEventListener("click", () => setOfflineMode(false));
  window.addEventListener("online", showOnline); window.addEventListener("offline", showOnline);

  // "Saved for offline": how much is stored, when it was last refreshed, and a button to refresh everything now
  async function showSaved(note) {
    let parts = [];
    try {
      const keys = await caches.keys(), name = keys.find((k) => k.startsWith("politigig-v"));
      if (name) parts.push(`${(await (await caches.open(name)).keys()).length} files`);
      else parts.push("Not saved yet. Open the app once with internet");
    } catch (e) { parts.push("Not available in this browser"); }
    try { const est = await navigator.storage.estimate(); if (est.usage) parts.push(`${(est.usage / 1048576).toFixed(1)} MB`); } catch (e) { /* unsupported */ }
    const at = store.get(SAVED_AT_KEY);
    if (at) parts.push(`updated ${new Date(+at).toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${new Date(+at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`);
    savedStatus.textContent = note || parts.join(" · ");
  }
  savedUpdate.addEventListener("click", () => {
    savedUpdate.disabled = true; savedStatus.textContent = "Updating saved data…";
    tellWorker({ type: "refresh" });
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data && e.data.type === "refreshed") {
        store.set(SAVED_AT_KEY, String(Date.now()));
        showSaved().then(() => { if (e.data.ok < e.data.total) savedStatus.textContent += ` (${e.data.total - e.data.ok} files couldn't update)`; });
        showOnline();
      }
    });
    navigator.serviceWorker.ready.then(() => { if (!store.get(SAVED_AT_KEY)) store.set(SAVED_AT_KEY, String(Date.now())); showSaved(); }).catch(() => {});
  }
  showOnline(); showSaved();
  if (window.pgOfflineMode()) tellWorker({ type: "offline-mode", on: true }); // keep the worker in sync
  // ask the browser not to clear the app's saved files and data when the device is low on space
  if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then((p) => p || navigator.storage.persist()).catch(() => {});

  // ---------- load ----------
  route();
  buildColors();
  const optional = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  Promise.all([fetch("data/results.json").then((r) => r.json()), fetch("data/counties-albers-10m.json").then((r) => r.json()),
    optional("data/governors.json"), optional("data/oklahoma-2026.json"), optional("data/oklahoma-history.json"), optional("data/oklahoma-years.json"), optional("data/oklahoma-local.json")])
    .then(([data, us, gov, ok, okHist, okYears, okLocal]) => {
      state.okLocal = okLocal;
      state.data = data; state.gov = gov; state.ok = ok; state.okHist = okHist; state.okYears = okYears;
      statesGeo = topojson.feature(us, us.objects.states).features;
      countiesGeo = topojson.feature(us, us.objects.counties).features;
      stateMesh = topojson.mesh(us, us.objects.states, (a, b) => a !== b);
      renderHome(); renderResults();
      const okTag = document.getElementById("okPromoTag");
      if (okTag && ok) okTag.textContent = `Nov 3, 2026 · ${ok.status === "official" ? "Official results" : "Unofficial"}`;
      if (ui.level === "county" && state.level !== "county") setLevel("county");
      if (ui.year && ui.year !== state.year && YEARS.includes(ui.year)) setYear(ui.year);
      if (pendingMode) { setMode(pendingMode); pendingMode = null; }
    })
    .catch((err) => {
      console.error(err);
      $("#homeLatest").innerHTML = '<div class="skeleton">Election data isn\'t saved on this device yet. Open the app once with an internet connection and it will work offline after that.</div>';
    });

  // Register the offline worker. In Offline mode, skip it: registering makes the browser check online for a newer version.
  if ("serviceWorker" in navigator && location.protocol !== "file:" && !window.pgOfflineMode()) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
