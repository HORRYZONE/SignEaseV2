export interface NormalizedHandFrame {
  landmarks126: number[];
  labelCount: number;
}

export function normalizeHandsForDataset(
  landmarksByHand: number[][][],
  handednessByHand: string[],
): NormalizedHandFrame {
  const result = new Array<number>(126).fill(0);

  landmarksByHand.forEach((handLandmarks, handIndex) => {
    if (handLandmarks.length !== 21) return;
    const handedness = handednessByHand[handIndex];
    const offset = handedness === "Left" ? 0 : handedness === "Right" ? 63 : 0;

    const wrist = handLandmarks[0];
    const shifted = handLandmarks.map((point) => [
      point[0] - wrist[0],
      point[1] - wrist[1],
      point[2] - wrist[2],
    ]);
    const scale = Math.max(
      ...shifted.map((point) => Math.hypot(point[0], point[1], point[2])),
      1e-6,
    );

    shifted.forEach((point, landmarkIndex) => {
      const target = offset + landmarkIndex * 3;
      result[target] = point[0] / scale;
      result[target + 1] = point[1] / scale;
      result[target + 2] = point[2] / scale;
    });
  });

  return {
    landmarks126: result,
    labelCount: landmarksByHand.length,
  };
}
