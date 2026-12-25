import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Maximize2, Minimize2, Play, Pause, RotateCcw } from 'lucide-react';
import { useApp } from '../context/AppContext';

export interface MapTrackItem {
  id: string;
  points: Array<[number, number]>; // [lng, lat]
  startLabel?: string;
  endLabel?: string;
  color?: string;
  weight?: number;
  opacity?: number;
}

interface MapViewProps {
  tracks: MapTrackItem[];
  height?: number | string;
  className?: string;
  showEndpointsOnly?: boolean;
  enableReplay?: boolean;
}

const AMAP_TILE_URL =
  'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';

export function MapView({
  tracks,
  height = 380,
  className = '',
  showEndpointsOnly = false,
  enableReplay = false,
}: MapViewProps) {
  const { mapConfig } = useApp();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const replayMarkerRef = useRef<L.CircleMarker | null>(null);
  const replayTimerRef = useRef<number | null>(null);

  const [fullscreen, setFullscreen] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const replayIdxRef = useRef(0);

  useEffect(() => {
    if (!mapConfig.mapEnabled || !containerRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: false,
    }).setView([39.95, 116.45], 11);

    L.tileLayer(AMAP_TILE_URL, {
      subdomains: ['1', '2', '3', '4'],
      maxZoom: 18,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      if (replayTimerRef.current) window.clearInterval(replayTimerRef.current);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      replayMarkerRef.current = null;
    };
  }, [mapConfig.mapEnabled]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    if (replayTimerRef.current) {
      window.clearInterval(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    setReplaying(false);
    replayIdxRef.current = 0;
    replayMarkerRef.current = null;
    layer.clearLayers();

    const bounds = L.latLngBounds([]);
    let hasCoords = false;

    for (const t of tracks) {
      const valid = (t.points || []).filter(
        (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])
      );
      if (valid.length === 0) continue;
      const latlngs = valid.map(([lng, lat]) => [lat, lng] as [number, number]);

      if (!showEndpointsOnly && latlngs.length >= 2) {
        L.polyline(latlngs, {
          color: t.color || '#ff6900',
          weight: t.weight || 3,
          opacity: t.opacity ?? 0.85,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(layer);
      }

      for (const ll of latlngs) bounds.extend(ll);
      hasCoords = true;

      const start = latlngs[0];
      const end = latlngs[latlngs.length - 1];
      L.circleMarker(start, {
        radius: tracks.length === 1 ? 7 : 4,
        color: '#ffffff',
        weight: 2,
        fillColor: '#10b981',
        fillOpacity: 1,
      })
        .bindPopup(`<b>起点</b><br/>${t.startLabel || '出发地'}`)
        .addTo(layer);

      L.circleMarker(end, {
        radius: tracks.length === 1 ? 7 : 4,
        color: '#ffffff',
        weight: 2,
        fillColor: '#ff6900',
        fillOpacity: 1,
      })
        .bindPopup(`<b>终点</b><br/>${t.endLabel || '目的地'}`)
        .addTo(layer);
    }

    if (hasCoords && bounds.isValid()) {
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15 });
    }
  }, [tracks, showEndpointsOnly]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const t = setTimeout(() => map.invalidateSize(), 180);
    return () => clearTimeout(t);
  }, [fullscreen]);

  const singleTrackPts = tracks.length === 1 ? tracks[0].points : [];

  const startReplay = (reset = false) => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer || singleTrackPts.length < 2) return;

    if (reset) replayIdxRef.current = 0;
    if (replayTimerRef.current) window.clearInterval(replayTimerRef.current);

    if (!replayMarkerRef.current) {
      const p0 = singleTrackPts[0];
      replayMarkerRef.current = L.circleMarker([p0[1], p0[0]], {
        radius: 8,
        color: '#ffffff',
        weight: 3,
        fillColor: '#3b82f6',
        fillOpacity: 1,
      }).addTo(layer);
    }

    setReplaying(true);
    replayTimerRef.current = window.setInterval(() => {
      const idx = replayIdxRef.current;
      if (idx >= singleTrackPts.length) {
        if (replayTimerRef.current) window.clearInterval(replayTimerRef.current);
        replayTimerRef.current = null;
        setReplaying(false);
        replayIdxRef.current = 0;
        return;
      }
      const [lng, lat] = singleTrackPts[idx];
      replayMarkerRef.current?.setLatLng([lat, lng]);
      replayIdxRef.current = idx + 1;
    }, 90);
  };

  const pauseReplay = () => {
    if (replayTimerRef.current) {
      window.clearInterval(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    setReplaying(false);
  };

  if (!mapConfig.mapEnabled) {
    return (
      <div
        style={{
          height: typeof height === 'number' ? `${height}px` : height,
          borderRadius: 14,
          border: '1px dashed var(--border-strong)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          fontSize: 13,
        }}
      >
        地图展示已在「账户与设置」中关闭
      </div>
    );
  }

  return (
    <div
      className={`map-wrapper ${className} ${fullscreen ? 'fullscreen' : ''}`.trim()}
      style={className ? undefined : { height: typeof height === 'number' ? `${height}px` : height }}
    >
      <div ref={containerRef} className="map-canvas" />
      <div className="map-floating-bar">
        {enableReplay && singleTrackPts.length >= 2 && (
          <>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => (replaying ? pauseReplay() : startReplay(false))}
              title={replaying ? '暂停回放' : '轨迹回放'}
            >
              {replaying ? <Pause size={14} /> : <Play size={14} />}
              {replaying ? '暂停' : '回放'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => startReplay(true)}
              title="重新播放"
            >
              <RotateCcw size={14} />
            </button>
          </>
        )}
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setFullscreen((f) => !f)}
          title={fullscreen ? '退出全屏' : '全屏查看'}
        >
          {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          {fullscreen ? '退出' : '全屏'}
        </button>
      </div>
    </div>
  );
}
