export const WIDGET_REGISTRY = Object.freeze([
  { id: 'weather', en: 'Weather', tr: 'Hava Durumu', sizes: ['medium', 'large'], core: true },
  { id: 'aqi', en: 'Air Quality', tr: 'Hava Kalitesi', sizes: ['small', 'medium'], core: true },
  { id: 'precipitation', en: 'Precipitation', tr: 'Yağış', sizes: ['small', 'medium'], core: true },
  { id: 'bambuPrinter', en: 'Bambu Lab A1', tr: 'Bambu Lab A1', sizes: ['medium', 'large'], core: false },
  { id: 'indoorHumidity', en: 'Indoor Humidity', tr: 'İç Mekân Nem', sizes: ['small', 'medium'], core: false },
  { id: 'indoorTemp', en: 'Indoor Temp', tr: 'İç Mekân Sıcaklık', sizes: ['small', 'medium'], core: false },
  { id: 'sunTimes', en: 'Sunrise & Sunset', tr: 'Gün Doğumu / Batımı', sizes: ['small', 'medium'], core: false },
  { id: 'hourly', en: 'Hourly Forecast', tr: 'Saatlik Tahmin', sizes: ['medium', 'large'], core: false },
  { id: 'markets', en: 'Favourite Markets', tr: 'Favori Piyasalar', sizes: ['medium', 'large'], core: false },
  { id: 'worldHeadlines', en: 'World Headlines', tr: 'Dünya Başlıkları', sizes: ['medium', 'large'], core: false },
  { id: 'techHeadlines', en: 'Tech Headlines', tr: 'Teknoloji Başlıkları', sizes: ['medium', 'large'], core: false },
  { id: 'serverHealth', en: 'Home Server Health', tr: 'Ev Sunucusu Sağlığı', sizes: ['small', 'medium'], core: false },
  { id: 'familyTasks', en: 'Family Tasks Shortcut', tr: 'Aile Görevleri Kısayolu', sizes: ['small', 'medium'], core: false },
  { id: 'calendar', en: 'Upcoming Events', tr: 'Yaklaşan Etkinlikler', sizes: ['small', 'medium'], core: false },
]);

export function toggleWidgetVisibility(layout, widgetId) {
  return (layout || []).map((w) => (w.id === widgetId ? { ...w, visible: !w.visible } : w));
}

export function moveWidget(layout, widgetId, delta) {
  const list = [...(layout || [])];
  const idx = list.findIndex((w) => w.id === widgetId);
  if (idx === -1) return list;
  const target = idx + delta;
  if (target < 0 || target >= list.length) return list;
  const [item] = list.splice(idx, 1);
  list.splice(target, 0, item);
  return list;
}

export function setWidgetSize(layout, widgetId, size) {
  const meta = WIDGET_REGISTRY.find((r) => r.id === widgetId);
  if (!meta || !meta.sizes.includes(size)) return layout;
  return (layout || []).map((w) => (w.id === widgetId ? { ...w, size } : w));
}
