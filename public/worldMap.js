const SVG_NS = 'http://www.w3.org/2000/svg';

// Sadeleştirilmiş dünya kıta poligonları [lon, lat]
const WORLD_POLYGONS = [
  // Kuzey Amerika
  [[-168, 65], [-160, 71], [-140, 70], [-115, 70], [-95, 68], [-82, 62], [-78, 52], [-64, 52], [-55, 48], [-66, 44], [-75, 36], [-80, 26], [-84, 29], [-96, 28], [-98, 20], [-87, 15], [-79, 8], [-84, 10], [-94, 16], [-108, 24], [-116, 32], [-124, 41], [-130, 54], [-145, 60], [-162, 58]],
  // Grönland
  [[-52, 60], [-42, 60], [-20, 72], [-22, 82], [-48, 83], [-62, 76], [-56, 68]],
  // Güney Amerika
  [[-79, 9], [-68, 12], [-52, 4], [-35, -6], [-38, -16], [-48, -26], [-58, -36], [-66, -48], [-70, -55], [-75, -46], [-72, -30], [-76, -16], [-81, -4]],
  // Avrupa
  [[-10, 36], [-9, 43], [-2, 43], [-5, 48], [2, 51], [8, 54], [10, 59], [5, 61], [15, 69], [30, 70], [42, 66], [42, 48], [30, 46], [26, 41], [22, 37], [16, 40], [12, 44], [5, 43], [-5, 36]],
  // Birleşik Krallık & İrlanda (detaylı)
  [[-5.8, 50.1], [-1.0, 50.7], [1.7, 51.3], [1.6, 52.8], [0.0, 53.5], [-1.3, 55.6], [-2.0, 57.6], [-3.2, 58.6], [-5.2, 58.4], [-5.6, 56.5], [-4.8, 54.6], [-3.1, 53.4], [-4.6, 52.8], [-5.2, 51.6]],
  // Afrika
  [[-17, 15], [-14, 27], [-6, 35], [10, 37], [25, 32], [33, 31], [43, 12], [51, 11], [41, -4], [40, -16], [35, -26], [20, -34], [14, -22], [10, -4], [0, 5], [-12, 8]],
  // Asya
  [[27, 41], [42, 48], [42, 66], [68, 72], [105, 74], [140, 72], [174, 66], [160, 54], [142, 50], [132, 42], [122, 36], [120, 22], [108, 12], [100, 14], [104, 2], [96, 16], [86, 22], [77, 8], [68, 22], [58, 25], [48, 30], [36, 36]],
  // Japonya
  [[130, 31], [136, 34], [141, 38], [145, 44], [141, 44], [136, 36], [129, 33]],
  // Avustralya
  [[114, -22], [122, -16], [136, -12], [142, -12], [150, -22], [153, -28], [148, -38], [136, -34], [122, -34], [114, -30]],
];

const UK_COAST_POLYGONS = [
  // Büyük Britanya
  [
    [-5.7, 50.0], [-4.1, 50.3], [-2.5, 50.6], [-0.8, 50.8], [0.8, 50.9], [1.4, 51.3],
    [1.1, 51.6], [1.7, 52.5], [1.3, 52.9], [0.4, 52.9], [0.2, 53.5], [-0.1, 54.1],
    [-1.1, 54.6], [-1.5, 55.2], [-2.1, 55.8], [-2.6, 56.1], [-2.2, 56.8], [-1.8, 57.5],
    [-3.1, 57.7], [-3.1, 58.6], [-5.0, 58.5], [-5.6, 57.6], [-5.8, 56.7], [-5.0, 55.4],
    [-4.9, 54.7], [-3.6, 54.5], [-3.0, 53.4], [-4.1, 53.3], [-4.8, 52.8], [-5.2, 51.7],
    [-4.2, 51.5], [-3.2, 51.4], [-4.6, 51.1], [-5.2, 50.5],
  ],
  // İrlanda
  [
    [-6.0, 54.5], [-5.4, 54.5], [-5.8, 53.8], [-6.1, 53.3], [-6.3, 52.2], [-8.0, 51.8],
    [-9.8, 51.6], [-10.3, 52.2], [-9.2, 53.2], [-9.9, 53.9], [-8.4, 54.8], [-7.5, 55.3],
  ],
];

const UK_BOUNDS = { minLon: -3.4, maxLon: 1.4, minLat: 51.3, maxLat: 54.7 };
const WORLD_BOUNDS = { minLon: -180, maxLon: 180, minLat: -62, maxLat: 82 };

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function project(lon, lat, bounds, width, height) {
  const x = ((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * width;
  const y = ((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * height;
  return { x, y };
}

function polyPath(points, bounds, width, height) {
  return (
    points
      .map(([lon, lat], idx) => {
        const { x, y } = project(lon, lat, bounds, width, height);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );
}

export function renderLiveWorldMap({
  svg,
  mode = 'uk', // 'uk' | 'world'
  layers = { aircraft: true, earthquakes: true, iss: true },
  data,
  selectedKey = null,
  onSelect,
}) {
  if (!svg) return;
  const width = 640;
  const height = 340;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.replaceChildren();

  const bounds = mode === 'uk' ? UK_BOUNDS : WORLD_BOUNDS;

  // Grid çizgileri
  const gridGroup = svgEl('g', { class: 'map-grid' });
  const lonStep = mode === 'uk' ? 1 : 30;
  const latStep = mode === 'uk' ? 1 : 20;
  for (let lon = Math.ceil(bounds.minLon / lonStep) * lonStep; lon <= bounds.maxLon; lon += lonStep) {
    const p1 = project(lon, bounds.minLat, bounds, width, height);
    const p2 = project(lon, bounds.maxLat, bounds, width, height);
    gridGroup.appendChild(svgEl('line', { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }));
  }
  for (let lat = Math.ceil(bounds.minLat / latStep) * latStep; lat <= bounds.maxLat; lat += latStep) {
    const p1 = project(bounds.minLon, lat, bounds, width, height);
    const p2 = project(bounds.maxLon, lat, bounds, width, height);
    gridGroup.appendChild(svgEl('line', { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }));
  }
  svg.appendChild(gridGroup);

  // Kıtalar / kıyı şeridi
  const landGroup = svgEl('g', { class: 'map-land' });
  const polys = mode === 'uk' ? UK_COAST_POLYGONS : WORLD_POLYGONS;
  for (const poly of polys) {
    landGroup.appendChild(svgEl('path', { d: polyPath(poly, bounds, width, height) }));
  }
  svg.appendChild(landGroup);

  // Nottingham işaretçisi
  const nott = project(-1.1581, 52.9548, bounds, width, height);
  const nottGroup = svgEl('g', { class: 'map-nottingham' });
  if (mode === 'uk') {
    nottGroup.appendChild(svgEl('circle', { cx: nott.x, cy: nott.y, r: 34, class: 'map-range-ring' }));
    nottGroup.appendChild(svgEl('circle', { cx: nott.x, cy: nott.y, r: 68, class: 'map-range-ring' }));
  }
  nottGroup.appendChild(svgEl('circle', { cx: nott.x, cy: nott.y, r: mode === 'uk' ? 5 : 3.5, class: 'map-home-dot' }));
  const nottLabel = svgEl('text', {
    x: nott.x + 8,
    y: nott.y + 4,
    class: 'map-label',
  });
  nottLabel.textContent = 'Nottingham';
  nottGroup.appendChild(nottLabel);
  svg.appendChild(nottGroup);

  // Depremler (USGS)
  if (layers.earthquakes && Array.isArray(data?.earthquakes?.items)) {
    const qGroup = svgEl('g', { class: 'map-quakes' });
    for (const q of data.earthquakes.items) {
      if (q.lon < bounds.minLon || q.lon > bounds.maxLon || q.lat < bounds.minLat || q.lat > bounds.maxLat) {
        continue;
      }
      const p = project(q.lon, q.lat, bounds, width, height);
      const r = Math.max(4, Math.min(13, (q.magnitude || 2.5) * (mode === 'uk' ? 2.2 : 1.7)));
      const key = `quake:${q.id}`;
      const circle = svgEl('circle', {
        cx: p.x.toFixed(1),
        cy: p.y.toFixed(1),
        r: r.toFixed(1),
        class: `map-quake-dot${selectedKey === key ? ' is-selected' : ''}`,
      });
      circle.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onSelect) onSelect({ type: 'quake', key, item: q });
      });
      qGroup.appendChild(circle);
    }
    svg.appendChild(qGroup);
  }

  // Uçaklar (OpenSky)
  if (layers.aircraft && Array.isArray(data?.aircraft?.items)) {
    const aGroup = svgEl('g', { class: 'map-aircraft' });
    for (const plane of data.aircraft.items) {
      if (
        plane.lon < bounds.minLon ||
        plane.lon > bounds.maxLon ||
        plane.lat < bounds.minLat ||
        plane.lat > bounds.maxLat
      ) {
        continue;
      }
      const p = project(plane.lon, plane.lat, bounds, width, height);
      const key = `plane:${plane.id}`;
      const g = svgEl('g', {
        transform: `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) rotate(${plane.heading || 0})`,
        class: `map-plane${selectedKey === key ? ' is-selected' : ''}`,
      });
      const size = mode === 'uk' ? 6.5 : 4.5;
      g.appendChild(
        svgEl('polygon', {
          points: `0,${-size * 1.25} ${size * 0.85},${size} 0,${size * 0.45} ${-size * 0.85},${size}`,
        })
      );
      g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 12, fill: 'transparent' }));
      g.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onSelect) onSelect({ type: 'plane', key, item: plane });
      });
      aGroup.appendChild(g);
    }
    svg.appendChild(aGroup);
  }

  // ISS
  const iss = data?.iss?.data;
  if (layers.iss && iss) {
    if (iss.lon >= bounds.minLon && iss.lon <= bounds.maxLon && iss.lat >= bounds.minLat && iss.lat <= bounds.maxLat) {
      const p = project(iss.lon, iss.lat, bounds, width, height);
      const key = 'iss:25544';
      const g = svgEl('g', {
        class: `map-iss${selectedKey === key ? ' is-selected' : ''}`,
        transform: `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`,
      });
      g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 12, class: 'map-iss-halo' }));
      g.appendChild(svgEl('rect', { x: -11, y: -2.5, width: 22, height: 5, rx: 1.5, class: 'map-iss-panel' }));
      g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 4.5, class: 'map-iss-core' }));
      const label = svgEl('text', { x: 13, y: 4, class: 'map-iss-label' });
      label.textContent = 'ISS';
      g.appendChild(label);
      g.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onSelect) onSelect({ type: 'iss', key, item: iss });
      });
      svg.appendChild(g);
    }
  }
}
