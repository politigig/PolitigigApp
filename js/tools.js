/* Politigig campaign tools: gas money calculator + trip log */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const num1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  const num2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const METERS_PER_MILE = 1609.344;
  const MAX_STOPS = 8;

  // ---------- Map/route provider (swap here for Google Maps, Mapbox, etc.) ----------
  // Uses the free OpenStreetMap services. Nominatim allows at most 1 request per second
  // and does not allow search-as-you-type, so addresses are looked up only on "Calculate".
  const Provider = {
    geocodeUrl: (q) => "https://nominatim.openstreetmap.org/search?" +
      new URLSearchParams({ format: "jsonv2", limit: "1", countrycodes: "us", q }).toString(),
    routeUrl: (pts) => "https://router.project-osrm.org/route/v1/driving/" +
      pts.map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(";") + "?overview=full&geometries=geojson",
    tiles: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Routing <a href="https://project-osrm.org/">OSRM</a>'
  };
  // Address and route lookups are remembered on this device (localStorage), so trips that
  // were calculated before work again with no connection.
  const OFFLINE_MSG_NET = "You're offline, and this route hasn't been looked up on this device before. " +
    "Enter the one-way miles under More options, or try again when you're connected.";
  const OFFLINE_MSG_MODE = "Offline mode is on, and this route hasn't been looked up on this device before. " +
    "Enter the one-way miles under More options, or turn off Offline mode in Account.";
  let OFFLINE_MSG = OFFLINE_MSG_NET;
  const lookupStore = (key, max) => ({
    load() { try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) { return {}; } },
    get(k) { return this.load()[k]; },
    put(k, v) {
      const all = this.load(); delete all[k]; all[k] = v;
      const keys = Object.keys(all); keys.slice(0, Math.max(0, keys.length - max)).forEach((x) => delete all[x]); // keep the newest
      try { localStorage.setItem(key, JSON.stringify(all)); } catch (e) { /* storage full or unavailable */ }
    }
  });
  const geoCache = lookupStore("pg-geo-cache", 300);
  const routeCache = lookupStore("pg-route-cache", 100);
  let lastGeocode = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const offlineModeOn = () => !!(window.pgOfflineMode && window.pgOfflineMode());
  const isOffline = () => offlineModeOn() || (typeof navigator !== "undefined" && navigator.onLine === false);

  async function geocode(address) {
    const key = address.trim().toLowerCase().replace(/\s+/g, " ");
    const hit0 = geoCache.get(key);
    if (hit0) return hit0;
    if (isOffline()) { OFFLINE_MSG = offlineModeOn() ? OFFLINE_MSG_MODE : OFFLINE_MSG_NET; throw new Error(OFFLINE_MSG); }
    const wait = 1100 - (Date.now() - lastGeocode);
    if (wait > 0) await sleep(wait);
    lastGeocode = Date.now();
    let res;
    try { res = await fetch(Provider.geocodeUrl(address), { headers: { Accept: "application/json" } }); }
    catch (e) { throw new Error(OFFLINE_MSG); }
    if (!res.ok) throw new Error(`Address lookup failed (${res.status}). Try again in a moment.`);
    const hits = await res.json();
    if (!hits.length) throw new Error(`We couldn't find “${address}”. Try adding the city and state.`);
    const hit = { lat: +hits[0].lat, lon: +hits[0].lon, label: hits[0].display_name };
    geoCache.put(key, hit);
    return hit;
  }

  // keep at most ~300 points of the route line so saved routes stay small
  function slim(geometry) {
    const c = geometry.coordinates, step = Math.max(1, Math.ceil(c.length / 300));
    const out = c.filter((_, i) => i % step === 0);
    if (out[out.length - 1] !== c[c.length - 1]) out.push(c[c.length - 1]);
    return { type: "LineString", coordinates: out.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]) };
  }

  async function route(points) {
    const key = points.map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(";");
    const hit0 = routeCache.get(key);
    if (hit0) return hit0;
    if (isOffline()) { OFFLINE_MSG = offlineModeOn() ? OFFLINE_MSG_MODE : OFFLINE_MSG_NET; throw new Error(OFFLINE_MSG); }
    let res;
    try { res = await fetch(Provider.routeUrl(points)); }
    catch (e) { throw new Error(OFFLINE_MSG); }
    if (!res.ok) throw new Error(`Route lookup failed (${res.status}). Try again, or enter the miles under More options.`);
    const data = await res.json();
    if (data.code !== "Ok" || !data.routes || !data.routes.length) throw new Error("No driving route was found between those addresses.");
    const r = data.routes[0];
    const out = { miles: r.distance / METERS_PER_MILE, seconds: r.duration, geometry: slim(r.geometry) };
    routeCache.put(key, out);
    return out;
  }

  // ---------- Form ----------
  const form = $("#gasForm"), stopsEl = $("#gasStops"), errEl = $("#gasError"), resultEl = $("#gasResult");
  if (!form) return;

  function stopInputs() { return [...stopsEl.querySelectorAll("input")]; }
  function renumberStops() {
    stopInputs().forEach((inp, i) => {
      inp.id = `gasStop${i}`;
      inp.closest(".field").querySelector("label").textContent = `Stop ${i + 1}`;
      inp.closest(".field").querySelector("label").htmlFor = inp.id;
    });
    $("#gasAddStop").hidden = stopInputs().length >= MAX_STOPS;
  }
  $("#gasAddStop").addEventListener("click", () => {
    if (stopInputs().length >= MAX_STOPS) return;
    const div = document.createElement("div");
    div.className = "field stop-field";
    div.innerHTML = `<label></label><div class="stop-row"><input type="text" placeholder="Stop address">
      <button type="button" class="icon-btn" aria-label="Remove stop">✕</button></div>`;
    div.querySelector("button").onclick = () => { div.remove(); renumberStops(); };
    stopsEl.appendChild(div);
    renumberStops();
    div.querySelector("input").focus();
  });

  // remember vehicle settings on this device
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  };
  const saved = store.get("pg-gas-settings", {});
  ["Mpg", "Price", "Rate"].forEach((k) => { if (saved[k] != null && saved[k] !== "") $("#gas" + k).value = saved[k]; });

  function showError(msg) { errEl.textContent = msg; errEl.hidden = !msg; }
  const val = (id) => $(id).value.trim();
  const posNum = (id) => { const n = parseFloat($(id).value); return isFinite(n) && n > 0 ? n : null; };

  let lastCalc = null, map = null;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    const from = val("#gasFrom"), to = val("#gasTo");
    const stops = stopInputs().map((i) => i.value.trim()).filter(Boolean);
    const mpg = posNum("#gasMpg"), price = parseFloat($("#gasPrice").value);
    const trips = Math.max(1, Math.round(posNum("#gasTrips") || 1)), cars = Math.max(1, Math.round(posNum("#gasCars") || 1));
    const rate = parseFloat($("#gasRate").value), manual = posNum("#gasManual");
    const round = $("#gasRound").checked;
    if (!manual && (!from || !to)) return showError("Enter a starting address and a destination (or one-way miles under More options).");
    if (!mpg) return showError("Enter your vehicle's MPG.");
    if (!isFinite(price) || price < 0) return showError("Enter the price of gas per gallon.");
    store.set("pg-gas-settings", { Mpg: $("#gasMpg").value, Price: $("#gasPrice").value, Rate: $("#gasRate").value });

    const btn = $("#gasCalc");
    btn.disabled = true;
    let tripMiles, seconds = null, geometry = null, places = null;
    try {
      if (manual) {
        tripMiles = manual * (round ? 2 : 1);
      } else {
        const names = [from, ...stops, to];
        places = [];
        for (let i = 0; i < names.length; i++) {
          btn.textContent = `Finding address ${i + 1} of ${names.length}…`;
          places.push(await geocode(names[i]));
        }
        btn.textContent = "Calculating route…";
        const pts = round ? [...places, places[0]] : places;
        const r = await route(pts);
        tripMiles = r.miles; seconds = r.seconds; geometry = r.geometry;
      }
    } catch (err) {
      showError(err.message || "Something went wrong. Check your connection and try again.");
      if (err.message === OFFLINE_MSG) { const more = form.querySelector(".more"); if (more) more.open = true; }
      btn.disabled = false; btn.textContent = "Calculate gas cost";
      return;
    }
    btn.disabled = false; btn.textContent = "Calculate gas cost";

    const totalMiles = tripMiles * trips * cars;
    const gallons = totalMiles / mpg;
    const cost = gallons * price;
    const reimb = isFinite(rate) && rate > 0 ? totalMiles * rate : null;
    lastCalc = { date: new Date().toISOString().slice(0, 10), from: from || "(manual miles)", to: to || "", stops, round,
      tripMiles, trips, cars, totalMiles, gallons, cost, reimb, mpg, price };
    renderResult({ ...lastCalc, seconds, geometry, places, manual: !!manual });
  });

  function hm(sec) {
    const m = Math.round(sec / 60), h = Math.floor(m / 60);
    return h ? `${h} hr ${m % 60} min` : `${m} min`;
  }

  function renderResult(c) {
    const perTrip = c.tripMiles / c.mpg * c.price;
    resultEl.hidden = false;
    $("#gasSummary").innerHTML = `
      <div class="gas-total">
        <span class="gas-label">Estimated gas cost</span>
        <span class="gas-amount">${money.format(c.cost)}</span>
        <span class="gas-sub">${num1.format(c.totalMiles)} miles · ${num2.format(c.gallons)} gallons</span>
      </div>
      <div class="okx-stats gas-stats">
        <div><b>${num1.format(c.tripMiles)}</b><span>miles per trip${c.round ? " (round trip)" : ""}</span></div>
        <div><b>${money.format(perTrip)}</b><span>gas per trip, per vehicle</span></div>
        <div><b>${c.seconds != null ? hm(c.seconds) : "—"}</b><span>drive time per trip</span></div>
      </div>
      <ul class="gas-breakdown">
        <li><span>Trips × vehicles</span><b>${c.trips} × ${c.cars}</b></li>
        <li><span>Total miles</span><b>${num1.format(c.totalMiles)}</b></li>
        <li><span>Fuel (${num1.format(c.mpg)} MPG)</span><b>${num2.format(c.gallons)} gal</b></li>
        <li><span>Gas at ${money.format(c.price)}/gal</span><b>${money.format(c.cost)}</b></li>
        ${c.reimb != null ? `<li><span>Mileage reimbursement</span><b>${money.format(c.reimb)}</b></li>` : ""}
      </ul>`;
    const placesEl = $("#gasPlaces");
    placesEl.hidden = !c.places;
    placesEl.innerHTML = c.places ? c.places.map((p) => `<li>${esc(p.label)}</li>`).join("") : "";
    const save = $("#gasSave");
    save.disabled = false; save.textContent = "Add to trip log";
    save.onclick = () => { addTrip(lastCalc); save.disabled = true; save.textContent = "Added to trip log ✓"; };
    $("#gasMap").hidden = !c.places;
    if (c.places && window.L) drawMap(c);
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // one map for the life of the page; each calculation just replaces the route drawn on it
  let routeGroup = null;
  function drawMap(c) {
    if (!map) {
      map = L.map("gasMap", { scrollWheelZoom: false, attributionControl: true, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false });
      L.tileLayer(Provider.tiles, { maxZoom: 18, attribution: Provider.attribution }).addTo(map);
      routeGroup = L.layerGroup().addTo(map);
    }
    routeGroup.clearLayers();
    const line = L.geoJSON(c.geometry, { style: { color: getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#1b75bb", weight: 5, opacity: .85 } });
    routeGroup.addLayer(line);
    c.places.forEach((p, i) => {
      const label = i === 0 ? "Start" : i === c.places.length - 1 ? "Destination" : `Stop ${i}`;
      routeGroup.addLayer(L.circleMarker([p.lat, p.lon], { radius: 8, weight: 3, color: "#fff", fillColor: i === 0 ? "#3dc9a2" : "#26445e", fillOpacity: 1 }).bindTooltip(label));
    });
    map.invalidateSize();
    map.fitBounds(line.getBounds(), { padding: [24, 24], animate: false });
  }

  // ---------- Trip log (saved on this device) ----------
  const LOG_KEY = "pg-trip-log";
  function trips() { return store.get(LOG_KEY, []); }
  function addTrip(t) { const all = trips(); all.unshift({ ...t, id: Date.now() }); store.set(LOG_KEY, all); renderLog(); }
  function removeTrip(id) { store.set(LOG_KEY, trips().filter((t) => t.id !== id)); renderLog(); }

  function renderLog() {
    const el = $("#tripLog"), all = trips();
    if (!all.length) { el.innerHTML = '<p class="race-pending">No trips yet. Calculate a route and tap “Add to trip log” to keep a running total of campaign gas costs.</p>'; return; }
    const tot = all.reduce((a, t) => ({ miles: a.miles + t.totalMiles, cost: a.cost + t.cost, reimb: a.reimb + (t.reimb || 0) }), { miles: 0, cost: 0, reimb: 0 });
    el.innerHTML = `
      <div class="okx-stats gas-stats">
        <div><b>${all.length}</b><span>trips logged</span></div>
        <div><b>${num1.format(tot.miles)}</b><span>total miles</span></div>
        <div><b>${money.format(tot.cost)}</b><span>total gas</span></div>
      </div>
      ${tot.reimb ? `<p class="trip-reimb">Mileage reimbursement total: <b>${money.format(tot.reimb)}</b></p>` : ""}
      <ul class="trip-list">${all.map((t) => `
        <li><div><b>${esc(t.from)}${t.to ? " → " + esc(t.to) : ""}</b>
          <span>${esc(t.date)} · ${num1.format(t.totalMiles)} mi · ${t.trips} trip${t.trips > 1 ? "s" : ""} × ${t.cars} vehicle${t.cars > 1 ? "s" : ""}</span></div>
          <span class="trip-cost">${money.format(t.cost)}</span>
          <button type="button" class="icon-btn" data-del="${t.id}" aria-label="Delete trip">✕</button></li>`).join("")}</ul>
      <div class="trip-actions">
        <button type="button" class="btn btn-plain" id="tripExport">Export CSV</button>
        <button type="button" class="btn btn-plain" id="tripClear">Clear log</button>
      </div>`;
    el.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => removeTrip(+b.dataset.del)));
    $("#tripExport").onclick = exportCSV;
    $("#tripClear").onclick = () => { if (confirm("Delete every trip in the log on this device?")) { store.set(LOG_KEY, []); renderLog(); } };
  }

  function exportCSV() {
    const cols = ["date", "from", "to", "stops", "round", "tripMiles", "trips", "cars", "totalMiles", "mpg", "price", "gallons", "cost", "reimb"];
    const head = ["Date", "From", "To", "Stops", "Round trip", "Miles per trip", "Trips", "Vehicles", "Total miles", "MPG", "Gas price", "Gallons", "Gas cost", "Reimbursement"];
    const cell = (v) => { const s = Array.isArray(v) ? v.join(" | ") : typeof v === "number" ? (Math.round(v * 100) / 100).toString() : v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = [head.join(","), ...trips().map((t) => cols.map((c) => cell(t[c])).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `politigig-trip-log-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  renderLog();
  // Leaflet needs a size recalculation when the Tools tab becomes visible
  window.addEventListener("hashchange", () => { if (map && location.hash.startsWith("#/tools")) setTimeout(() => map.invalidateSize(), 100); });
})();

/* ---------- Tool switcher + instant calculators (canvassing, budget, mail) ---------- */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const money0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  const one = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  };
  const seg = $("#toolSeg");
  if (!seg) return;

  // ----- switcher -----
  function showTool(name) {
    seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", b.dataset.tool === name));
    document.querySelectorAll(".tool-panel").forEach((p) => { p.hidden = p.dataset.tool !== name; });
    store.set("pg-tool", name);
    if (name === "gas") window.dispatchEvent(new Event("resize")); // let the route map resize if it exists
  }
  seg.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) showTool(b.dataset.tool); });
  showTool(store.get("pg-tool", "gas"));

  // ----- shared helpers -----
  const n = (id) => { const v = parseFloat($(id).value); return isFinite(v) && v >= 0 ? v : null; };
  const pos = (id) => { const v = n(id); return v && v > 0 ? v : null; };
  function stat(label, value, sub) { return `<div><b>${value}</b><span>${label}${sub ? `<br>${sub}` : ""}</span></div>`; }
  function rows(list) { return `<ul class="gas-breakdown">${list.filter(Boolean).map(([k, v]) => `<li><span>${k}</span><b>${v}</b></li>`).join("")}</ul>`; }
  function hint(text) { return `<p class="calc-hint">${text}</p>`; }
  function hero(label, value, sub) {
    return `<div class="gas-total"><span class="gas-label">${label}</span><span class="gas-amount">${value}</span>${sub ? `<span class="gas-sub">${sub}</span>` : ""}</div>`;
  }
  function copyBtn(text) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn btn-plain btn-block calc-copy"; b.textContent = "Copy summary";
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(text); b.textContent = "Copied ✓"; }
      catch (e) { b.textContent = "Couldn't copy on this device"; }
      setTimeout(() => (b.textContent = "Copy summary"), 1800);
    };
    return b;
  }
  function wire(name, compute) {
    const card = document.querySelector(`[data-calc="${name}"]`);
    const inputs = [...card.querySelectorAll("input")];
    const saved = store.get(`pg-calc-${name}`, {});
    const isBox = (i) => i.type === "checkbox" || i.type === "radio";
    inputs.forEach((i) => { if (saved[i.id] != null) { if (isBox(i)) i.checked = !!saved[i.id]; else i.value = saved[i.id]; } });
    const run = () => {
      store.set(`pg-calc-${name}`, Object.fromEntries(inputs.map((i) => [i.id, isBox(i) ? i.checked : i.value])));
      compute();
    };
    inputs.forEach((i) => { i.addEventListener("input", run); i.addEventListener("change", run); });
    run();
  }
  function render(el, html, summary) {
    el.innerHTML = html;
    if (summary) el.appendChild(copyBtn(summary));
  }

  // ----- canvassing planner -----
  wire("canvass", () => {
    const el = $("#cvResult");
    const doors = pos("#cvDoors"), rate = pos("#cvRate"), shift = pos("#cvShift"), vols = pos("#cvVols"), days = pos("#cvDays"), contact = n("#cvContact");
    if (!doors || !rate) return render(el, hint("Enter how many doors you need to knock and how many doors a volunteer covers per hour."));
    const hours = doors / rate;
    const shifts = shift ? Math.ceil(hours / shift) : null;
    const perShift = shift ? rate * shift : null;
    const daysNeeded = shifts && vols ? Math.ceil(shifts / Math.round(vols)) : null;
    const volsNeeded = shifts && days ? Math.ceil(shifts / Math.round(days)) : null;
    const convos = contact != null && contact > 0 ? doors * Math.min(contact, 100) / 100 : null;
    const html = hero("Volunteer hours needed", int.format(Math.ceil(hours)), `${int.format(doors)} doors at ${one.format(rate)} doors per hour`) +
      `<div class="okx-stats gas-stats">
        ${stat("shifts needed", shifts != null ? int.format(shifts) : "—", shift ? `${one.format(shift)}-hour shifts` : "add shift length")}
        ${stat("days with your volunteers", daysNeeded != null ? int.format(daysNeeded) : "—", vols ? `${int.format(vols)} per day` : "add volunteers")}
        ${stat("volunteers per day", volsNeeded != null ? int.format(volsNeeded) : "—", days ? `to finish in ${int.format(days)} days` : "add a deadline")}
      </div>` +
      rows([
        perShift && ["Doors per shift", int.format(perShift)],
        vols && perShift && ["Doors per day (all volunteers)", int.format(perShift * Math.round(vols))],
        daysNeeded && days && ["Deadline check", daysNeeded <= days ? `On track (${int.format(days - daysNeeded)} days to spare)` : `Short by ${int.format(daysNeeded - days)} days`],
        convos != null && ["Expected conversations", int.format(convos)]
      ]);
    const summary = [`Canvassing plan: ${int.format(doors)} doors at ${one.format(rate)}/hour = ${int.format(Math.ceil(hours))} volunteer hours`,
      shifts != null && `${int.format(shifts)} shifts of ${one.format(shift)} hours`,
      daysNeeded != null && `${int.format(daysNeeded)} days with ${int.format(vols)} volunteers per day`,
      volsNeeded != null && `${int.format(volsNeeded)} volunteers per day to finish in ${int.format(days)} days`,
      convos != null && `about ${int.format(convos)} conversations`].filter(Boolean).join("; ") + ".";
    render(el, html, summary);
  });

  // ----- budget & cost per vote -----
  wire("budget", () => {
    const el = $("#bgResult");
    const budget = pos("#bgBudget"), turnout = pos("#bgTurnout"), cands = Math.max(2, Math.round(pos("#bgCands") || 2)), share = pos("#bgShare"), got = pos("#bgVotes");
    if (!turnout) return render(el, hint("Enter the number of votes you expect to be cast to find your win number."));
    const win = share ? Math.ceil(turnout * Math.min(share, 100) / 100) : Math.floor(turnout / 2) + 1;
    const perVote = budget ? budget / win : null;
    const html = hero("Win number", int.format(win), share ? `${one.format(share)}% of ${int.format(turnout)} votes` : `50% + 1 of ${int.format(turnout)} votes`) +
      `<div class="okx-stats gas-stats">
        ${stat("budget per needed vote", perVote != null ? money.format(perVote) : "—", budget ? "" : "add your budget")}
        ${stat("actual cost per vote", got && budget ? money.format(budget / got) : "—", got ? "" : "after the election")}
        ${stat("actual vote share", got ? one.format(got / turnout * 100) + "%" : "—", got ? (got >= win ? "reached win number" : `${int.format(win - got)} short`) : "")}
      </div>` +
      rows([
        budget && ["Budget", money0.format(budget)],
        ["Votes needed to win", int.format(win)],
        budget && share == null && cands > 2 && ["With " + cands + " candidates", "Fewer than 50% may win. Set a target share."],
        budget && ["Budget per 1,000 votes cast", money.format(budget / turnout * 1000)]
      ]);
    const summary = `Win number: ${int.format(win)} of ${int.format(turnout)} expected votes` +
      (perVote != null ? `; ${money.format(perVote)} of budget per needed vote` : "") +
      (got && budget ? `; actual cost per vote ${money.format(budget / got)}` : "") + ".";
    render(el, html, summary);
  });

  // ----- P2P texting (Politigig's published rates) -----
  // Source: https://politigig.com/p2p-texting/ (same rules as the estimator on that page). Update here if the rates change.
  const TEXT_RATES = { standard: 0.090, bulk: 0.080, bulkMin: 22500, perContact: 0.010, registration: 105, tenDlc: 10, campaignVerify: 95, localNumber: 0.25,
    quoteEmail: "hello@politigig.com" };
  wire("text", () => {
    const el = $("#txResult"), err = $("#txError");
    const raw = $("#txMessages").value.trim(), msgs = Number(raw);
    const managed = $("#txManaged").checked, buy = $("#txBuy").checked, reg = $("#txReg").checked;
    const craw = $("#txContacts").value.trim(), contacts = Number(craw);
    $("#txContactsField").hidden = !buy;
    const validMsgs = raw !== "" && Number.isSafeInteger(msgs) && msgs >= 1;
    const validContacts = !buy || (craw !== "" && Number.isSafeInteger(contacts) && contacts >= 1);
    if (!validMsgs || !validContacts) {
      err.textContent = !validMsgs ? "Enter a valid number of messages (at least 1)." : "Enter a valid number of phone contacts (at least 1).";
      err.hidden = false; return render(el, "");
    }
    err.hidden = true;
    const bulk = managed || msgs >= TEXT_RATES.bulkMin;
    const rate = bulk ? TEXT_RATES.bulk : TEXT_RATES.standard;
    const textCost = msgs * rate, contactCost = buy ? contacts * TEXT_RATES.perContact : 0, regCost = reg ? TEXT_RATES.registration : 0;
    const total = textCost + contactCost + regCost + TEXT_RATES.localNumber;
    const toBulk = !bulk ? TEXT_RATES.bulkMin - msgs : 0;
    const bulkTotal = !bulk ? TEXT_RATES.bulkMin * TEXT_RATES.bulk + contactCost + regCost + TEXT_RATES.localNumber : null;
    const html = hero("Estimated total", money.format(total), `${int.format(msgs)} messages at $${rate.toFixed(3)} each`) +
      rows([
        ["Applied rate", `$${rate.toFixed(3)} per message${bulk ? (managed ? " (full management)" : " (bulk 22,500+)") : " (standard)"}`],
        ["Text messaging", money.format(textCost)],
        ["Phone contact list", buy ? `${money.format(contactCost)} (${int.format(contacts)} × $${TEXT_RATES.perContact.toFixed(3)})` : "Using my own list"],
        ["Registration fees", reg ? `${money.format(regCost)} (10DLC $${TEXT_RATES.tenDlc} + Campaign Verify $${TEXT_RATES.campaignVerify})` : "$0.00 (already registered)"],
        ["Local sending number", money.format(TEXT_RATES.localNumber)],
        ["Cost per message, all-in", money.format(total / msgs)]
      ]) +
      (toBulk > 0 ? `<p class="tx-tip">Bulk pricing ($0.080) starts at 22,500 messages, ${int.format(toBulk)} more than this order. At 22,500 messages the estimate would be ${money.format(bulkTotal)}.</p>` : "") +
      `<p class="calc-hint">Estimates exclude unquoted fees, applicable taxes and payment processing charges. Contact list pricing depends on area and targeting. Registration approval isn't guaranteed and can take 2 days to 2 weeks. Final pricing is confirmed by Politigig.</p>`;
    const body = ["Hello Politigig,", "", "I would like a campaign texting quote.", "", "Text messages: " + int.format(msgs), "Applied rate: $" + rate.toFixed(3),
      "Full campaign management: " + (managed ? "Yes" : "No"), "Texting cost: " + money.format(textCost),
      "Phone Contact List: " + (buy ? int.format(contacts) + " contacts" : "Using my own list"), "Phone Contact List cost: " + money.format(contactCost),
      "Registration fees: " + money.format(regCost), "Local sending number: $0.25", "", "Estimated total: " + money.format(total), "", "Please contact me about next steps."].join("\n");
    const summary = `P2P texting estimate: ${int.format(msgs)} messages at $${rate.toFixed(3)} = ${money.format(textCost)}; contact list ${money.format(contactCost)}; registration ${money.format(regCost)}; local number $0.25; total ${money.format(total)}.`;
    render(el, html, summary);
    const q = document.createElement("a");
    q.className = "btn btn-primary btn-block tx-quote";
    q.href = `mailto:${TEXT_RATES.quoteEmail}?subject=${encodeURIComponent("Politigig Campaign Texting Quote")}&body=${encodeURIComponent(body)}`;
    q.textContent = "Request your campaign quote →";
    el.appendChild(q);
  });

  // ----- mailer & printing estimator -----
  wire("mail", () => {
    const el = $("#mlResult");
    const hh = pos("#mlHouseholds"), drops = Math.max(1, Math.round(pos("#mlDrops") || 1)), print = n("#mlPrint"), postage = n("#mlPostage");
    const handling = n("#mlHandling") || 0, setup = n("#mlSetup") || 0, list = n("#mlList") || 0, budget = pos("#mlBudget");
    if (!hh || print == null || postage == null) return render(el, hint("Enter households per drop, printing cost per piece and postage per piece."));
    const pieces = hh * drops;
    const perDrop = hh * (print + postage + handling) + setup;
    const total = perDrop * drops + list;
    const affordable = budget ? Math.floor(Math.max(0, budget - list) / perDrop) : null;
    const html = hero("Total mail program", money0.format(total), `${int.format(pieces)} pieces over ${drops} drop${drops > 1 ? "s" : ""}`) +
      `<div class="okx-stats gas-stats">
        ${stat("per drop", money0.format(perDrop))}
        ${stat("per piece, all-in", money.format(total / pieces))}
        ${stat("per household", money.format(total / hh), `${drops} piece${drops > 1 ? "s" : ""} each`)}
      </div>` +
      rows([
        ["Printing", money0.format(pieces * print)],
        ["Postage", money0.format(pieces * postage)],
        handling > 0 && ["Mail house / handling", money0.format(pieces * handling)],
        setup > 0 && ["Design & setup", money0.format(setup * drops)],
        list > 0 && ["Mailing list", money0.format(list)],
        budget && ["Drops your budget covers", `${int.format(affordable)}${affordable < drops ? ` (${drops - affordable} short)` : ""}`],
        budget && ["Left after this plan", budget - total >= 0 ? money0.format(budget - total) : `${money0.format(total - budget)} over budget`]
      ]);
    const summary = `Mail program: ${int.format(pieces)} pieces (${int.format(hh)} households × ${drops} drops) = ${money0.format(total)} total, ` +
      `${money0.format(perDrop)} per drop, ${money.format(total / pieces)} per piece.`;
    render(el, html, summary);
  });
})();
