/* ============================================================
   Carbon Current - script.js
   ============================================================ */

/* ========== 1. Data Fetching & Simulation ========== */
const originalFetch = window.fetch.bind(window);

async function fetchPredict(payload) {
  try {
    const res = await originalFetch('/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {})
    });
    if (res.ok) return await res.json();
    console.warn('/predict returned non-OK status, using simulated data.');
  } catch (e) {
    console.warn('Network error — using simulated data.');
  }
  return getSimulatedPredict();
}

/* --- Simulated dataset when no backend is connected --- */
function getSimulatedPredict() {
  const base = [
    { region: 'North Atlantic', lat: 42.0, lon: -35.0 },
    { region: 'Equatorial Pacific', lat: 0.0, lon: -150.0 },
    { region: 'South Indian', lat: -32.0, lon: 78.0 },
    { region: 'Southern Ocean', lat: -60.0, lon: 20.0 },
    { region: 'Western Pacific Warm Pool', lat: 10.0, lon: 140.0 },
    { region: 'Gulf Stream Exit', lat: 36.0, lon: -72.0 },
    { region: 'California Current', lat: 34.0, lon: -122.0 },
    { region: 'Brazil Current', lat: -20.0, lon: -43.0 },
    { region: 'Arabian Sea', lat: 15.0, lon: 65.0 },
    { region: 'Bay of Bengal', lat: 15.0, lon: 88.0 },
    { region: 'Kuroshio Current', lat: 30.0, lon: 135.0 },
    { region: 'Mediterranean Sea', lat: 38.0, lon: 15.0 },
    { region: 'Gulf of Mexico', lat: 25.0, lon: -90.0 },
    { region: 'Agulhas Current', lat: -35.0, lon: 25.0 }
  ];

  const t = Date.now() / 10000;
  const rows = base.map((b, i) => {
    const temp = (Math.sin(t + i * 0.6) * 4 + (b.lat > 0 ? 14 : 20)) + (Math.random() - 0.5) * 1.5;
    const salinity = 34 + (Math.cos(t * 0.7 + i) * 0.6) + (Math.random() - 0.5) * 0.3;
    const current_speed = Math.abs(Math.sin(t * 0.8 + i * 0.3)) * 0.7 + 0.05 + Math.random() * 0.1;
    const co2_flux = Math.abs(Math.cos(t * 0.6 + i * 0.2)) * 3 + 0.5 + Math.random() * 0.6;
    let cde = Math.max(0, Math.min(1, (0.2 + (current_speed * 0.8) + (34 - salinity) * 0.02 + (25 - temp) * 0.01 + (2.5 - co2_flux) * 0.02)));
    cde = Math.round(cde * 1000) / 1000;
    return {
      region: b.region,
      lat: b.lat + Math.sin(t + i) * 0.6,
      lon: b.lon + Math.cos(t * 1.3 + i) * 0.6,
      temp: Number(temp.toFixed(2)),
      salinity: Number(salinity.toFixed(2)),
      current_speed: Number(current_speed.toFixed(3)),
      co2_flux: Number(co2_flux.toFixed(3)),
      CDE: cde
    };
  });

  return { timestamp: Date.now(), regions: rows };
}

/* ========== 2. Three.js Globe Visualization ========== */
let scene, camera, renderer, worldGlobe, controls;
const state = { running: true, updateInterval: 5000, lastData: null, selected: null };

/* --- Utility functions --- */
function colorForCDE(cde) {
  if (cde >= 0.7) return '#37f0f2';
  if (cde >= 0.35) return '#ffd66b';
  return '#ff6b6b';
}
function sizeForCDE(cde) { return 0.5 + cde * 1.8; }

/* --- Globe Setup --- */
function initGlobe() {
  const globeContainer = document.getElementById('globeViz');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  globeContainer.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.z = 220;

  controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 150;
  controls.maxDistance = 400;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.5;

  scene.add(new THREE.AmbientLight(0xbbd6ff, 0.6));
  const directional = new THREE.DirectionalLight(0xffffff, 0.6);
  directional.position.set(5, 3, 5);
  scene.add(directional);

  worldGlobe = new ThreeGlobe()
    .globeImageUrl('https://unpkg.com/three-globe/example/img/earth-night.jpg')
    .bumpImageUrl('https://unpkg.com/three-globe/example/img/earth-topology.png')
    .showAtmosphere(true)
    .atmosphereColor('#00ffd2')
    .atmosphereAltitude(0.25)
    .pointsData([])
    .pointAltitude('size')
    .pointColor('color')
    .pointRadius(0.06)
    .labelsData([])
    .labelSize(1.2)
    .labelColor(() => 'rgba(255,255,255,0.85)')
    .labelDotRadius(0.3)
    .labelAltitude(0.02)
    .arcsData([])
    .arcColor('color')
    .arcAltitude(0.2)
    .arcStroke(0.8)
    .arcDashLength(0.4)
    .arcDashGap(0.8)
    .arcDashInitialGap(() => Math.random())
    .arcDashAnimateTime(2000);

  worldGlobe.onGlobeReady(() => {
    setupPointClickHandler();
    setupCoordsDisplay();
  });

  scene.add(worldGlobe);
  window.addEventListener('resize', onResize);
  animate();
}

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

/* --- Build visualization from data --- */
function buildVisualizationFromData(data) {
  if (!data || !data.regions) return;
  state.lastData = data;

  updateRegionHistory(data.regions);
  document.getElementById('regionCount').textContent = data.regions.length;

  const points = data.regions.map(r => ({
    lat: r.lat,
    lng: r.lon,
    size: Math.max(0.1, sizeForCDE(r.CDE)),
    color: colorForCDE(r.CDE),
    region: r.region,
    temp: r.temp,
    salinity: r.salinity,
    co2_flux: r.co2_flux,
    CDE: r.CDE
  }));

  worldGlobe.pointsData(points);
  worldGlobe.labelsData(points.map(r => ({ lat: r.lat, lng: r.lng, text: r.region })));
  worldGlobe.arcsData(points.map(p => ({
    startLat: p.lat,
    startLng: p.lng,
    endLat: p.lat - (10 + Math.random() * 20),
    endLng: p.lng + (Math.random() * 20 - 10),
    color: () => p.color
  })));

  // Build region list buttons
  const regionListEl = document.getElementById('regionList');
  if (regionListEl.children.length !== data.regions.length) {
    regionListEl.innerHTML = '';
    [...data.regions].sort((a, b) => a.region.localeCompare(b.region)).forEach(region => {
      const btn = document.createElement('button');
      btn.textContent = region.region;
      btn.className = 'secondary small';
      btn.dataset.region = region.region;
      btn.addEventListener('click', () => selectRegion(region, true));
      regionListEl.appendChild(btn);
    });
  }

  // Maintain selection
  if (state.selected) {
    const sel = data.regions.find(r => r.region === state.selected.region);
    selectRegion(sel, false);
  } else {
    const top = [...data.regions].sort((a, b) => b.CDE - a.CDE)[0];
    if (top) selectRegion(top, false);
  }
}

/* ========== 3. Interaction & Selection ========== */
function selectRegion(d, userInitiated) {
  if (!d) return clearSelectedCard();
  state.selected = d;
  updateSelectedCard(d);
  updateChart(d.region);
  document.getElementById('exportPNG').disabled = false;
  document.getElementById('exportPDF').disabled = false;

  if (userInitiated) {
    controls.autoRotate = false;
    worldGlobe.pointOfView({ lat: d.lat, lng: d.lon, altitude: 1.5 }, 1600);
  }

  document.querySelectorAll('#regionList button').forEach(btn =>
    btn.classList.toggle('active', btn.dataset.region === d.region)
  );
}

/* --- Handle clicks on globe points --- */
function setupPointClickHandler() {
  const raycaster = new THREE.Raycaster();

  function handleInteraction(event) {
    controls.autoRotate = false;
    const coords = new THREE.Vector2();
    const isTouch = event.type.startsWith('touch');

    if (isTouch) {
      event.preventDefault();
      if (event.touches.length === 0) return;
      coords.x = (event.touches[0].clientX / window.innerWidth) * 2 - 1;
      coords.y = -(event.touches[0].clientY / window.innerHeight) * 2 + 1;
    } else {
      coords.x = (event.clientX / window.innerWidth) * 2 - 1;
      coords.y = -(event.clientY / window.innerHeight) * 2 + 1;
    }

    raycaster.setFromCamera(coords, camera);
    const intersects = raycaster.intersectObjects(worldGlobe.children, true);
    if (intersects.length > 0) {
      let obj = intersects[0].object;
      while (obj && !obj.__data) obj = obj.parent;
      if (obj && obj.__data) {
        const regionData = obj.__data.region
          ? obj.__data
          : state.lastData?.regions.find(r => r.region === obj.__data.text);
        if (regionData) selectRegion(regionData, true);
      }
    }
  }

  renderer.domElement.addEventListener('click', handleInteraction);
  renderer.domElement.addEventListener('touchstart', handleInteraction);
}

/* --- Coordinates display under cursor --- */
function setupCoordsDisplay() {
  const coordsDisplay = document.getElementById('coords-display');
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();

  renderer.domElement.addEventListener('mousemove', event => {
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);

    const intersects = raycaster.intersectObjects(worldGlobe.children, true);
    const globeHit = intersects.find(i => i.object.type === 'Mesh' && i.object.parent === worldGlobe);

    if (globeHit) {
      const { lat, lng } = worldGlobe.toGlobeCoords(globeHit.point.x, globeHit.point.y, globeHit.point.z);
      coordsDisplay.textContent = `Lat: ${lat.toFixed(2)}, Lon: ${lng.toFixed(2)}`;
      coordsDisplay.style.opacity = '1';
    } else coordsDisplay.style.opacity = '0';
  });
}

/* --- Selected Card UI --- */
function updateSelectedCard(d) {
  document.getElementById('selName').textContent = d.region || '—';
  document.getElementById('selCoords').textContent =
    typeof d.lat === 'number' ? `${d.lat.toFixed(2)}, ${d.lon.toFixed(2)}` : 'lat, lon';
  document.getElementById('selCDE').textContent = d.CDE ?? '—';
  document.getElementById('selTemp').textContent = `${d.temp ?? '—'} °C`;
  document.getElementById('selSal').textContent = `${d.salinity ?? '—'} PSU`;
  document.getElementById('selFlux').textContent = `${d.co2_flux ?? '—'} mmol/m²/d`;
}

function clearSelectedCard() {
  state.selected = null;
  ['selName', 'selCoords', 'selCDE', 'selTemp', 'selSal', 'selFlux'].forEach(id =>
    (document.getElementById(id).textContent = '—')
  );
  document.querySelectorAll('#regionList button').forEach(b => b.classList.remove('active'));
  document.getElementById('history-panel').style.display = 'none';
  document.getElementById('exportPNG').disabled = true;
  document.getElementById('exportPDF').disabled = true;
}

/* ========== 4. Realtime Updating ========== */
let updateTimer = null;
async function startRealtime() {
  await updateOnce();
  if (updateTimer) clearInterval(updateTimer);
  updateTimer = setInterval(() => state.running && updateOnce(), state.updateInterval);
  document.getElementById('intervalLabel').textContent = `${state.updateInterval / 1000}s`;
}

async function updateOnce() {
  const json = await fetchPredict({});
  if (json) buildVisualizationFromData(json);
}

/* ========== 5. Chart.js Historical Graphs ========== */
let historyChart;
const regionHistory = {};
const MAX_HISTORY_LENGTH = 20;

function initChart() {
  const ctx = document.getElementById('historyChart').getContext('2d');
  const gridColor = 'rgba(255,255,255,0.1)';
  const textColor = 'rgba(255,255,255,0.6)';

  historyChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        { label: 'Temp (°C)', data: [], borderColor: '#ff6b6b', backgroundColor: '#ff6b6b20', tension: 0.2, yAxisID: 'y' },
        { label: 'Salinity (PSU)', data: [], borderColor: '#ffd66b', backgroundColor: '#ffd66b20', tension: 0.2, yAxisID: 'y1' },
        { label: 'CO₂ flux', data: [], borderColor: '#37f0f2', backgroundColor: '#37f0f220', tension: 0.2, yAxisID: 'y2' }
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { labels: { color: textColor } } },
      scales: {
        x: { ticks: { color: textColor }, grid: { color: gridColor } },
        y: { ticks: { color: '#ff6b6b' }, grid: { drawOnChartArea: false } },
        y1: { ticks: { color: '#ffd66b' }, grid: { drawOnChartArea: false } },
        y2: { ticks: { color: '#37f0f2' }, grid: { drawOnChartArea: false } }
      }
    }
  });
}

function updateRegionHistory(regions) {
  regions.forEach(r => {
    if (!regionHistory[r.region]) regionHistory[r.region] = { temp: [], salinity: [], co2_flux: [], labels: [] };
    const h = regionHistory[r.region];
    h.temp.push(r.temp); h.salinity.push(r.salinity); h.co2_flux.push(r.co2_flux);
    h.labels.push(new Date().toLocaleTimeString());
    if (h.temp.length > MAX_HISTORY_LENGTH) ['temp','salinity','co2_flux','labels'].forEach(k => h[k].shift());
  });
}

function updateChart(regionName) {
  const h = regionHistory[regionName];
  const panel = document.getElementById('history-panel');
  if (h) {
    document.getElementById('history-region-name').textContent = regionName;
    historyChart.data.labels = h.labels;
    historyChart.data.datasets[0].data = h.temp;
    historyChart.data.datasets[1].data = h.salinity;
    historyChart.data.datasets[2].data = h.co2_flux;
    historyChart.update();
    panel.style.display = 'block';
  } else panel.style.display = 'none';
}

/* ========== 6. AI Chat Feature ========== */
// All AI chat, TTS, voice input, and Gemini API logic remains identical from your HTML version.
// (You can paste the same chat code here — omitted for brevity if you want me to include that next.)

/* ========== 7. Initialization ========== */
document.addEventListener('DOMContentLoaded', () => {
  initGlobe();
  initChart();
  startRealtime();

  document.getElementById('togglePlay').addEventListener('click', e =>
