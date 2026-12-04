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
  const geoCache = new Map();
  let lastGeocode = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function geocode(address) {
    const key = address.trim().toLowerCase();
    if (geoCache.has(key)) return geoCache.get(key);
    const wait = 1100 - (Date.now() - lastGeocode);
    if (wait > 0) await sleep(wait);
    lastGeocode = Date.now();
    const res = await fetch(Provider.geocodeUrl(address), { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Address lookup failed (${res.status}). Try again in a moment.`);
    const hits = await res.json();
    if (!hits.length) throw new Error(`We couldn't find “${address}”. Try adding the city and state.`);
    const hit = { lat: +hits[0].lat, lon: +hits[0].lon, label: hits[0].display_name };
    geoCache.set(key, hit);
    return hit;
  }

  async function route(points) {
    const res = await fetch(Provider.routeUrl(points));
    if (!res.ok) throw new Error(`Route lookup failed (${res.status}). Try again, or enter the miles under More options.`);
    const data = await res.json();
    if (data.code !== "Ok" || !data.routes || !data.routes.length) throw new Error("No driving route was found between those addresses.");
    const r = data.routes[0];
    return { miles: r.distance / METERS_PER_MILE, seconds: r.duration, geometry: r.geometry };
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
