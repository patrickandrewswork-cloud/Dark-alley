/* The live location page a trusted contact opens from the text. */
export function viewerPage(id) {
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><title>Dark Alley live location</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<style>
  :root{color-scheme:dark;--bg:#0d1014;--card:#161b22;--ink:#eef2f6;--dim:#9aa6b2;--red:#ff4d4f;--green:#3ecf8e;--amber:#ffb020}
  *{box-sizing:border-box}html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);font:16px/1.4 -apple-system,system-ui,Segoe UI,Roboto,sans-serif}
  body{display:flex;flex-direction:column}
  header{padding:14px 16px calc(10px);border-bottom:1px solid #222a33}
  .badge{display:inline-block;font-weight:700;font-size:13px;letter-spacing:.04em;padding:4px 10px;border-radius:99px;background:var(--red);color:#fff}
  .badge.safe{background:var(--green);color:#06140d}.badge.test{background:#2a3440;color:var(--dim);margin-left:6px}
  h1{font-size:21px;margin:8px 0 2px}p{margin:2px 0;color:var(--dim)}
  #map{flex:1;min-height:280px}
  .bar{display:flex;gap:8px;padding:12px 16px calc(12px + env(safe-area-inset-bottom));border-top:1px solid #222a33;flex-wrap:wrap}
  .bar a{flex:1;min-width:130px;text-align:center;text-decoration:none;color:var(--ink);background:var(--card);border:1px solid #2a3440;border-radius:12px;padding:13px 10px;font-weight:600}
  .bar a.call{background:var(--red);border-color:var(--red);color:#fff}.bar a.nine{background:#fff;color:#000}
  .hide{display:none!important}
</style></head><body>
<header>
  <span class="badge" id="badge">ALERT</span><span class="badge test hide" id="test">TEST</span>
  <h1 id="title">Loading…</h1>
  <p id="sub"></p><p id="seen"></p>
</header>
<div id="map"></div>
<div class="bar">
  <a class="call hide" id="call" href="#">Call them</a>
  <a class="nine" href="tel:911">Call 911</a>
  <a id="apple" href="#" target="_blank" rel="noopener">Apple Maps</a>
  <a id="google" href="#" target="_blank" rel="noopener">Google Maps</a>
</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
(function(){
  var ID = ${JSON.stringify(id)};
  var $ = function(i){ return document.getElementById(i); };
  var map = null, dot = null, ring = null, path = null, first = true, timer = null;
  function ago(t){ var s = Math.round((Date.now()-t)/1000); if (s < 60) return s + ' seconds ago'; var m = Math.round(s/60); return m < 60 ? m + ' minute' + (m>1?'s':'') + ' ago' : new Date(t).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}); }
  function show(d){
    var safe = d.status !== 'active';
    $('badge').textContent = safe ? 'SAFE' : 'ALERT';
    $('badge').className = 'badge' + (safe ? ' safe' : '');
    $('test').classList.toggle('hide', !d.test);
    $('title').textContent = safe ? d.name + ' is safe' : d.name + ' may be in danger';
    var sub = safe ? 'The alert was cancelled ' + ago(d.endedAt) + '.' : d.type + '. Started ' + ago(d.startedAt) + '.';
    if (!safe && d.help) sub += d.help.mode === 'live' ? ' Emergency dispatch has been requested.' : ' (Practice dispatch only: no police were sent.)';
    $('sub').textContent = sub;
    if (d.phone) { $('call').href = 'tel:' + d.phone; $('call').textContent = 'Call ' + d.name; $('call').classList.remove('hide'); }
    var p = d.points[d.points.length-1];
    if (!p) { $('seen').textContent = 'Waiting for their first location…'; return; }
    $('seen').textContent = 'Last location ' + ago(p.t) + ' (within about ' + p.acc + ' m).';
    $('apple').href = 'https://maps.apple.com/?ll=' + p.lat + ',' + p.lng + '&q=' + encodeURIComponent(d.name);
    $('google').href = 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lng;
    if (!window.L) return;
    var ll = [p.lat, p.lng];
    if (!map) {
      map = L.map('map', { zoomControl: true }).setView(ll, 16);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
      path = L.polyline([], { color: '#ff4d4f', weight: 3, opacity: .6 }).addTo(map);
      ring = L.circle(ll, { radius: p.acc, color: '#ff4d4f', weight: 1, fillOpacity: .12 }).addTo(map);
      dot = L.circleMarker(ll, { radius: 9, color: '#fff', weight: 3, fillColor: '#ff4d4f', fillOpacity: 1 }).addTo(map);
    }
    path.setLatLngs(d.points.map(function(q){ return [q.lat, q.lng]; }));
    ring.setLatLng(ll).setRadius(p.acc); dot.setLatLng(ll);
    if (first) { map.setView(ll, 16); first = false; } else if (!map.getBounds().pad(-0.2).contains(ll)) map.panTo(ll);
  }
  function load(){
    fetch('/api/view/' + ID, { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(d){
      if (!d.ok) { $('title').textContent = d.error || 'This alert has ended.'; $('badge').classList.add('hide'); return; }
      show(d);
      timer = setTimeout(load, d.status === 'active' ? 5000 : 60000);
    }).catch(function(){ $('seen').textContent = 'Connection lost, retrying…'; timer = setTimeout(load, 8000); });
  }
  load();
})();
</script>
</body></html>`;
}
