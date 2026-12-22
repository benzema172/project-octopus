import { armProgressAt, type GridPoint } from "./octopus-logo-motion";

type LogoPoint = {
  key: string;
  x: number;
  y: number;
  className: string;
  core: boolean;
  pulse: boolean;
  tentacleId: string | null;
  armProgress: number;
  color: string;
  glow: string;
  delay: string;
  duration: string;
};

type TentacleHandle = {
  id: string;
  x: number;
  y: number;
};

export const COLS = 50;
export const ROWS = 40;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function colorAt(x: number) {
  const t = clamp(x / (COLS - 1), 0, 1);
  const stops = [
    { t: 0, c: [255, 45, 134] },
    { t: 0.42, c: [138, 43, 226] },
    { t: 0.72, c: [30, 91, 255] },
    { t: 1, c: [0, 230, 209] }
  ];
  let a = stops[0];
  let b = stops[stops.length - 1];

  for (let index = 0; index < stops.length - 1; index += 1) {
    if (t >= stops[index].t && t <= stops[index + 1].t) {
      a = stops[index];
      b = stops[index + 1];
      break;
    }
  }

  const local = (t - a.t) / (b.t - a.t || 1);
  const mix = (left: number, right: number) => Math.round(left + (right - left) * local);
  const red = mix(a.c[0], b.c[0]);
  const green = mix(a.c[1], b.c[1]);
  const blue = mix(a.c[2], b.c[2]);

  return {
    solid: `rgb(${red}, ${green}, ${blue})`,
    glow: `rgba(${red}, ${green}, ${blue}, .42)`
  };
}

export function buildLogo() {
  const logoMap = new Map<string, { x: number; y: number; className: string }>();
  const tentacleDefs: TentacleHandle[] = [];
  const armPaths = new Map<string, readonly GridPoint[]>();

  function key(x: number, y: number) {
    return `${x},${y}`;
  }

  function addPoint(x: number, y: number, className = "") {
    const roundedX = Math.round(x);
    const roundedY = Math.round(y);

    if (roundedX < 0 || roundedX >= COLS || roundedY < 0 || roundedY >= ROWS) {
      return;
    }

    const pointKey = key(roundedX, roundedY);
    const existing = logoMap.get(pointKey);

    if (!existing) {
      logoMap.set(pointKey, { x: roundedX, y: roundedY, className });
      return;
    }

    if (className && !existing.className.includes(className)) {
      existing.className = `${existing.className} ${className}`.trim();
    }
  }

  function disc(cx: number, cy: number, radius: number, className = "") {
    const extent = Math.ceil(radius);

    for (let y = cy - extent; y <= cy + extent; y += 1) {
      for (let x = cx - extent; x <= cx + extent; x += 1) {
        if (Math.hypot(x - cx, y - cy) <= radius) {
          addPoint(x, y, className);
        }
      }
    }
  }

  function thickLine(x1: number, y1: number, x2: number, y2: number, radius: number, className = "") {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1) * 3;

    for (let step = 0; step <= steps; step += 1) {
      const progress = step / steps;
      disc(
        Math.round(x1 + (x2 - x1) * progress),
        Math.round(y1 + (y2 - y1) * progress),
        radius,
        className
      );
    }
  }

  function thickPoly(points: Array<[number, number]>, radius: number, className = "") {
    for (let index = 0; index < points.length - 1; index += 1) {
      thickLine(points[index][0], points[index][1], points[index + 1][0], points[index + 1][1], radius, className);
    }
  }

  const tentacleClass = (id: string) => `arm tentacle tentacle-${id}`;
  const mirrorX = (x: number) => COLS - 1 - x;

  // Nowa, zwarta maska głowy. Wszystkie współrzędne nadal trafiają w tę samą
  // siatkę 50 × 40, więc tło, animacja i kolorystyka ekranu pozostają bez zmian.
  const headRows: Array<[number, number, number]> = [
    [6, 22, 27],
    [7, 21, 28],
    [8, 19, 30],
    [9, 19, 30],
    [10, 17, 32],
    [11, 17, 32],
    [12, 16, 33],
    [13, 16, 33],
    [14, 15, 34],
    [15, 15, 34],
    [16, 15, 34],
    [17, 15, 34],
    [18, 15, 34],
    [19, 15, 34],
    [20, 15, 34],
    [21, 15, 34],
    [22, 15, 34],
    [23, 16, 33],
    [24, 17, 32],
    [25, 18, 31]
  ];
  const eyeCells = new Set(["21,14", "22,14", "21,15", "22,15", "27,14", "28,14", "27,15", "28,15"]);

  for (const [y, fromX, toX] of headRows) {
    for (let x = fromX; x <= toX; x += 1) {
      if (!eyeCells.has(`${x},${y}`)) {
        addPoint(x, y, "core");
      }
    }
  }

  const leftTentacles: Array<{ id: string; points: Array<[number, number]>; handle: [number, number] }> = [
    {
      id: "upper-left",
      points: [[17, 19], [14, 19], [12, 18], [10, 16], [7, 15], [5, 15], [4, 17], [4, 19], [6, 20], [7, 19]],
      handle: [7, 19]
    },
    {
      id: "middle-left",
      points: [[18, 22], [15, 22], [12, 24], [9, 26], [6, 26], [5, 24], [6, 22]],
      handle: [6, 22]
    },
    {
      id: "lower-left",
      points: [[20, 24], [18, 26], [16, 29], [14, 32], [11, 34], [9, 34], [8, 32]],
      handle: [8, 32]
    },
    {
      id: "bottom-left",
      points: [[23, 24], [23, 28], [22, 31], [20, 35], [19, 37], [20, 38]],
      handle: [20, 38]
    }
  ];

  for (const tentacle of leftTentacles) {
    thickPoly(tentacle.points, 1.5, tentacleClass(tentacle.id));
    armPaths.set(tentacle.id, tentacle.points);
    tentacleDefs.push({ id: tentacle.id, x: tentacle.handle[0], y: tentacle.handle[1] });

    const rightId = tentacle.id.replace("left", "right");
    const rightPoints = tentacle.points.map(([x, y]) => [mirrorX(x), y] as [number, number]);
    const rightHandle: [number, number] = [mirrorX(tentacle.handle[0]), tentacle.handle[1]];
    thickPoly(rightPoints, 1.5, tentacleClass(rightId));
    armPaths.set(rightId, rightPoints);
    tentacleDefs.push({ id: rightId, x: rightHandle[0], y: rightHandle[1] });
  }

  const sourcePoints = Array.from(logoMap.values());
  const minX = Math.min(...sourcePoints.map((point) => point.x));
  const maxX = Math.max(...sourcePoints.map((point) => point.x));
  const minY = Math.min(...sourcePoints.map((point) => point.y));
  const maxY = Math.max(...sourcePoints.map((point) => point.y));
  const targetCenterX = (COLS - 1) / 2;
  const targetCenterY = (ROWS - 1) / 2;
  const offsetX = Math.round(targetCenterX - (minX + maxX) / 2);
  const offsetY = Math.round(targetCenterY - (minY + maxY) / 2);

  const sortedPoints = sourcePoints
    .map((point) => ({
      ...point,
      x: point.x + offsetX,
      y: point.y + offsetY
    }))
    .filter((point) => point.x >= 1 && point.x <= COLS - 2 && point.y >= 1 && point.y <= ROWS - 2)
    .sort((a, b) => {
      const distanceA = Math.abs(a.x - targetCenterX) + Math.abs(a.y - targetCenterY);
      const distanceB = Math.abs(b.x - targetCenterX) + Math.abs(b.y - targetCenterY);
      return distanceA - distanceB;
    });

  const points = sortedPoints.map<LogoPoint>((point) => {
    const tentacleMatch = point.className.match(/tentacle-([a-z-]+)/);
    const tentacleId = tentacleMatch?.[1] ?? null;
    const color = colorAt(point.x);
    const distance = Math.hypot(point.x - targetCenterX, point.y - targetCenterY);

    return {
      key: `${point.x}-${point.y}`,
      x: point.x,
      y: point.y,
      className: point.className,
      core: point.className.includes("core"),
      pulse: (point.x * 7 + point.y * 11) % 5 === 0,
      tentacleId,
      armProgress: tentacleId && !point.className.includes("core") ? armProgressAt(point.x - offsetX, point.y - offsetY, armPaths.get(tentacleId) ?? []) : 0,
      color: color.solid,
      glow: color.glow,
      delay: `${(-((point.x * 0.085 + point.y * 0.12 + distance * 0.045))).toFixed(2)}s`,
      duration: `${(4.2 + ((point.x + point.y) % 7) * 0.17).toFixed(2)}s`
    };
  });

  const handles = tentacleDefs.map((handle) => ({
    id: handle.id,
    x: handle.x + offsetX,
    y: handle.y + offsetY
  }));

  return { points, handles };
}

