export interface MotionPoint {
  time: number;
  handedness: string;
  indexX: number;
  indexY: number;
  pinkyX: number;
  pinkyY: number;
}

function pointAt(points: MotionPoint[], fraction: number): MotionPoint {
  const index = Math.min(
    points.length - 1,
    Math.floor((points.length - 1) * fraction),
  );
  return points[index];
}

export function detectMotionLetter(
  samples: MotionPoint[],
): "J" | "Z" | null {
  if (samples.length < 8) return null;

  const current = samples[samples.length - 1];
  const points = samples.filter(
    (point) =>
      point.handedness === current.handedness &&
      current.time - point.time <= 1600,
  );
  if (points.length < 8) return null;

  const duration = current.time - points[0].time;
  if (duration < 500) return null;

  const first = pointAt(points, 0.12);
  const second = pointAt(points, 0.4);
  const third = pointAt(points, 0.68);
  const last = pointAt(points, 0.92);

  const zFirstX = second.indexX - first.indexX;
  const zMiddleX = third.indexX - second.indexX;
  const zLastX = last.indexX - third.indexX;
  const zMiddleY = third.indexY - second.indexY;
  const zTotalY = last.indexY - first.indexY;

  if (
    Math.abs(zFirstX) > 0.16 &&
    Math.abs(zMiddleX) > 0.12 &&
    Math.abs(zLastX) > 0.14 &&
    Math.sign(zFirstX) === Math.sign(zLastX) &&
    Math.sign(zFirstX) !== Math.sign(zMiddleX) &&
    Math.abs(zMiddleY) > 0.1 &&
    Math.abs(zTotalY) > 0.08
  ) {
    return "Z";
  }

  const jFirst = pointAt(points, 0.12);
  const jMiddle = pointAt(points, 0.62);
  const jLast = pointAt(points, 0.92);
  const jMainX = jMiddle.pinkyX - jFirst.pinkyX;
  const jMainY = jMiddle.pinkyY - jFirst.pinkyY;
  const jHookX = jLast.pinkyX - jMiddle.pinkyX;
  const jHookY = jLast.pinkyY - jMiddle.pinkyY;

  if (
    Math.abs(jMainY) > 0.18 &&
    Math.abs(jMainY) > Math.abs(jMainX) * 1.15 &&
    Math.abs(jHookX) > 0.1 &&
    Math.abs(jHookY) < Math.abs(jMainY) * 0.65
  ) {
    return "J";
  }

  return null;
}
