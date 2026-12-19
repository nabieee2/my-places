'use strict';
/* 지도 두 종류(카카오맵, OpenStreetMap)를 같은 방법으로 쓰게 해 주는 얇은 층. app.js보다 먼저 불러온다.
   createMap()이 돌려주는 것: view, center, zoom, fit, onTap, onZoom, sees, pin, dot, line, remove
   확대 단계는 OpenStreetMap 기준(클수록 자세함)으로 통일한다. */

// CARTO Positron은 API 키가 필요해져서, 같은 OSM 타일을 CSS로 연하게 만든 모양을 대신 제공한다
const MAP_STYLES = { kakao: '카카오맵', osm: '기본', soft: '연한 지도' };
/** 고른 지도. 카카오 키가 있으면 카카오맵이 기본이다 */
function mapStyle() {
  const saved = prefs.get('tiles', kakaoKey() ? 'kakao' : 'osm');
  return !Object.hasOwn(MAP_STYLES, saved) || (saved === 'kakao' && !kakaoKey()) ? 'osm' : saved;
}

/** 두 지점 사이의 직선거리(m) */
function metersBetween(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}

function createMap(id, lat, lng, zoom) {
  const el = document.getElementById(id);
  const className = el.className;
  if (mapStyle() === 'kakao' && window.kakao?.maps?.Map) {
    try { return kakaoMap(el, className, lat, lng, zoom); } catch (err) {
      console.error(err);
      return leafletMap(freshElement(el, className), className, lat, lng, zoom);
    }
  }
  return leafletMap(el, className, lat, lng, zoom);
}
/** 지도가 남긴 흔적이 없는 새 칸으로 바꾼다 */
function freshElement(el, className) {
  const next = document.createElement('div');
  next.id = el.id;
  next.className = className;
  el.replaceWith(next);
  return next;
}

function leafletMap(el, className, lat, lng, zoom) {
  const m = L.map(el, { zoomControl: false }).setView([lat, lng], zoom);
  m.attributionControl.setPrefix(false);
  // crossOrigin: 서비스 워커가 타일을 용량 낭비 없이 캐시하려면 CORS 응답이어야 한다
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
    crossOrigin: true,
    className: mapStyle() === 'soft' ? 'soft-tiles' : '',
  }).addTo(m);
  const ro = new ResizeObserver(() => m.invalidateSize({ animate: false }));
  ro.observe(el);
  const divIcon = (html, cls, round) => L.divIcon({ className: cls, html, iconSize: round ? [56, 56] : [32, 40], iconAnchor: round ? [28, 28] : [16, 39] });
  return {
    kind: 'osm',
    view: (la, ln, z) => { m.setView([la, ln], z, { animate: false }); },
    center: () => { const c = m.getCenter().wrap(); return { lat: c.lat, lng: c.lng }; },
    zoom: () => m.getZoom(),
    fit: (points, [top, right, bottom, left], maxZoom) => {
      m.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng])), { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom], maxZoom, animate: false });
    },
    onTap: (fn) => { m.on('click', (e) => { const p = e.latlng.wrap(); fn(p.lat, p.lng); }); },
    onZoom: (fn) => { m.on('zoomend', fn); },
    sees: (p) => m.getBounds().contains([p.lat, p.lng]),
    pin: (la, ln, { html, cls, title = '', onTap, round = false }) => { // round: 가운데가 그 자리에 놓이는 둥근 핀
      const marker = L.marker([la, ln], { icon: divIcon(html, cls, round), title, interactive: Boolean(onTap) }).addTo(m);
      if (onTap) marker.on('click', onTap);
      return { update: (nextHtml, nextCls) => marker.setIcon(divIcon(nextHtml, nextCls)), remove: () => marker.remove() };
    },
    dot: (la, ln) => {
      const d = L.circleMarker([la, ln], { radius: 7, color: '#fff', weight: 3, fillColor: '#171717', fillOpacity: 1, interactive: false }).addTo(m);
      return { remove: () => d.remove() };
    },
    line: (points, dashed) => {
      const l = L.polyline(points.map((p) => [p.lat, p.lng]), { color: '#171717', weight: 3, opacity: 0.7, dashArray: dashed ? '6 8' : null, interactive: false }).addTo(m);
      return { remove: () => l.remove() };
    },
    remove: () => { ro.disconnect(); m.remove(); if (el.isConnected) freshElement(el, className); },
  };
}

function kakaoMap(el, className, lat, lng, zoom) {
  const k = window.kakao.maps;
  const at = (la, ln) => new k.LatLng(la, ln);
  // 카카오의 확대 단계는 반대로 1이 가장 자세하고 14가 가장 넓다
  const toLevel = (z) => Math.min(14, Math.max(1, 20 - Math.round(z)));
  el.classList.add('kakao-map');
  const m = new k.Map(el, { center: at(lat, lng), level: toLevel(zoom) });
  const ro = new ResizeObserver(() => { const c = m.getCenter(); m.relayout(); m.setCenter(c); });
  ro.observe(el);
  const overlay = (la, ln, content, options) => {
    const o = new k.CustomOverlay({ position: at(la, ln), content, xAnchor: 0.5, yAnchor: 0.5, zIndex: 1, ...options });
    o.setMap(m);
    return o;
  };
  return {
    kind: 'kakao',
    view: (la, ln, z) => { m.setLevel(toLevel(z)); m.setCenter(at(la, ln)); },
    center: () => { const c = m.getCenter(); return { lat: c.getLat(), lng: c.getLng() }; },
    zoom: () => 20 - m.getLevel(),
    fit: (points, padding, maxZoom) => {
      const bounds = new k.LatLngBounds();
      points.forEach((p) => bounds.extend(at(p.lat, p.lng)));
      m.setBounds(bounds, ...padding);
      if (m.getLevel() < toLevel(maxZoom)) m.setLevel(toLevel(maxZoom));
    },
    onTap: (fn) => { k.event.addListener(m, 'click', (e) => fn(e.latLng.getLat(), e.latLng.getLng())); },
    onZoom: (fn) => { k.event.addListener(m, 'zoom_changed', fn); },
    sees: (p) => m.getBounds().contain(at(p.lat, p.lng)),
    pin: (la, ln, { html, cls, title = '', onTap, round = false }) => {
      const node = document.createElement(onTap ? 'button' : 'div');
      const draw = (h, c) => { node.className = `${c} kakao-pin`; node.innerHTML = h; };
      draw(html, cls);
      if (onTap) {
        node.type = 'button';
        node.title = title;
        node.setAttribute('aria-label', title);
        node.onclick = onTap;
      } else node.style.pointerEvents = 'none';
      const o = overlay(la, ln, node, { yAnchor: round ? 0.5 : 0.975, zIndex: /\bselected\b/.test(cls) ? 10 : 1, clickable: Boolean(onTap) });
      return {
        update: (h, c) => { draw(h, c); o.setZIndex(/\bselected\b/.test(c) ? 10 : 1); },
        remove: () => o.setMap(null),
      };
    },
    dot: (la, ln) => {
      const node = document.createElement('div');
      node.className = 'kakao-dot';
      const o = overlay(la, ln, node, { zIndex: 5 });
      return { remove: () => o.setMap(null) };
    },
    line: (points, dashed) => {
      const l = new k.Polyline({ path: points.map((p) => at(p.lat, p.lng)), strokeWeight: 3, strokeColor: '#171717', strokeOpacity: 0.7, strokeStyle: dashed ? 'shortdash' : 'solid' });
      l.setMap(m);
      return { remove: () => l.setMap(null) };
    },
    remove: () => { ro.disconnect(); if (el.isConnected) freshElement(el, className); },
  };
}
