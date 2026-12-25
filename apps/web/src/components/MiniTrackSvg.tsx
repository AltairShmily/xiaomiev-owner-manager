interface MiniTrackSvgProps {
  points?: Array<[number, number]>;
  width?: number;
  height?: number;
}

export function MiniTrackSvg({ points, width = 108, height = 52 }: MiniTrackSvgProps) {
  if (!points || points.length < 2) {
    return (
      <div
        style={{
          width,
          height,
          borderRadius: 10,
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 11,
          color: 'var(--text-muted)',
          flexShrink: 0,
        }}
      >
        无轨迹
      </div>
    );
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [lng, lat] of points) {
    if (lng < minX) minX = lng;
    if (lng > maxX) maxX = lng;
    if (lat < minY) minY = lat;
    if (lat > maxY) maxY = lat;
  }

  const pad = 10;
  const spanX = Math.max(maxX - minX, 0.001);
  const spanY = Math.max(maxY - minY, 0.001);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;

  const project = ([lng, lat]: [number, number]): [number, number] => [
    offsetX + (lng - minX) * scale,
    height - (offsetY + (lat - minY) * scale),
  ];

  const mapped = points.map(project);
  const d = mapped
    .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const start = mapped[0];
  const end = mapped[mapped.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{
        borderRadius: 10,
        background: 'var(--bg-subtle)',
        border: '1px solid var(--border)',
        flexShrink: 0,
      }}
    >
      <path d={d} fill="none" stroke="#ff6900" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={start[0]} cy={start[1]} r="3.2" fill="#10b981" stroke="#fff" strokeWidth="1.2" />
      <circle cx={end[0]} cy={end[1]} r="3.2" fill="#ff6900" stroke="#fff" strokeWidth="1.2" />
    </svg>
  );
}
