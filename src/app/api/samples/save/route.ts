import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

const samplesRoot = path.join(process.cwd(), "dataset", "samples");

function safeFolderName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 32) return null;
  if (!/^[a-zA-Z0-9 _.-]+$/.test(trimmed)) return null;
  if (trimmed === "." || trimmed === "..") return null;
  return trimmed.replace(/\s+/g, "_").replace(/\.{2,}/g, ".");
}

function resolveSampleFolder(folderName: string): string {
  const resolvedRoot = path.resolve(samplesRoot);
  const resolvedFolder = path.resolve(resolvedRoot, folderName);
  if (!resolvedFolder.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error("Invalid sample folder.");
  }
  return resolvedFolder;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.get("dataset") === "true") {
    await mkdir(samplesRoot, { recursive: true });
    const entries = await readdir(samplesRoot, { withFileTypes: true });
    const samples: Array<{
      label: string;
      mode: "static" | "motion";
      landmarksSequence: number[][];
    }> = [];

    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const folderPath = path.join(samplesRoot, entry.name);
          const files = await readdir(folderPath);
          await Promise.all(
            files
              .filter((file) => file.toLowerCase().endsWith(".json"))
              .map(async (file) => {
                try {
                  const content = await readFile(path.join(folderPath, file), "utf8");
                  const parsed = JSON.parse(content) as {
                    label?: string;
                    mode?: unknown;
                    landmarks126?: unknown;
                    landmarksSequence?: unknown;
                    wristPosition?: unknown;
                    wristPositions?: unknown;
                  };
                  if (!parsed.label) return;
                  if (
                    parsed.mode === "motion" &&
                    Array.isArray(parsed.landmarksSequence) &&
                    parsed.landmarksSequence.length >= 2 &&
                    parsed.landmarksSequence.every(
                      (frame) =>
                        Array.isArray(frame) &&
                        (frame.length === 126 ||
                          frame.length === 129 ||
                          frame.length === 132) &&
                        frame.every(
                          (value) =>
                            typeof value === "number" &&
                            Number.isFinite(value),
                        ),
                    )
                  ) {
                    samples.push({
                      label: parsed.label,
                      mode: "motion",
                      landmarksSequence: parsed.landmarksSequence as number[][],
                    });
                  } else if (
                    Array.isArray(parsed.landmarks126) &&
                    parsed.landmarks126.length === 126 &&
                    parsed.landmarks126.every(
                      (value) =>
                        typeof value === "number" && Number.isFinite(value),
                    )
                  ) {
                    samples.push({
                      label: parsed.label,
                      mode: "static",
                      landmarksSequence: [
                        [
                          ...(parsed.landmarks126 as number[]),
                          ...(Array.isArray(parsed.wristPositions) &&
                          parsed.wristPositions.length === 6 &&
                          parsed.wristPositions.every(
                            (value) =>
                              typeof value === "number" &&
                              Number.isFinite(value),
                          )
                            ? (parsed.wristPositions as number[])
                            : Array.isArray(parsed.wristPosition) &&
                                parsed.wristPosition.length === 3 &&
                                parsed.wristPosition.every(
                                  (value) =>
                                    typeof value === "number" &&
                                    Number.isFinite(value),
                                )
                              ? [...(parsed.wristPosition as number[]), 0, 0, 0]
                              : [0, 0, 0, 0, 0, 0]),
                        ],
                      ],
                    });
                  }
                } catch {
                  // Ignore malformed or partially written landmark JSON.
                }
              }),
          );
        }),
    );
    return NextResponse.json({ samples });
  }
  await mkdir(samplesRoot, { recursive: true });
  const entries = await readdir(samplesRoot, { withFileTypes: true });
  const counts: Record<string, number> = {};

  await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const folderPath = path.join(samplesRoot, entry.name);
        const files = await readdir(folderPath);
        counts[entry.name] = files.filter((file) => {
          const lower = file.toLowerCase();
          return lower.endsWith(".png") || lower.endsWith(".jpg");
        }).length;
      }),
  );

  return NextResponse.json({ counts });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    action?: "create_folder" | "save_sample" | "save_sequence";
    folderName?: unknown;
    index?: unknown;
    imageBase64?: unknown;
    landmarks126?: unknown;
    landmarksSequence?: unknown;
    wristPosition?: unknown;
    wristPositions?: unknown;
  };

  const folderName = safeFolderName(body.folderName);
  if (!folderName) {
    return NextResponse.json(
      { error: "Use 1-32 letters, numbers, spaces, dots, underscores, or hyphens." },
      { status: 400 },
    );
  }

  let folderPath: string;
  try {
    folderPath = resolveSampleFolder(folderName);
  } catch {
    return NextResponse.json(
      { error: "Invalid sample folder." },
      { status: 400 },
    );
  }

  await mkdir(folderPath, { recursive: true });

  if (body.action === "create_folder") {
    return NextResponse.json({
      folderName,
      folderPath: `dataset/samples/${folderName}`,
    });
  }

  if (body.action !== "save_sample" && body.action !== "save_sequence") {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  if (
    typeof body.imageBase64 !== "string" ||
    !body.imageBase64.startsWith("data:image/")
  ) {
    return NextResponse.json(
      { error: "A valid PNG or JPEG image is required." },
      { status: 400 },
    );
  }

  const isMotion = body.action === "save_sequence";
  const validStaticLandmarks =
    Array.isArray(body.landmarks126) &&
    body.landmarks126.length === 126 &&
    body.landmarks126.every(
      (value) => typeof value === "number" && Number.isFinite(value),
    );
  const validMotionSequence =
    Array.isArray(body.landmarksSequence) &&
    body.landmarksSequence.length >= 2 &&
    body.landmarksSequence.length <= 120 &&
    body.landmarksSequence.every(
      (frame) =>
        Array.isArray(frame) &&
        (frame.length === 126 ||
          frame.length === 129 ||
          frame.length === 132) &&
        frame.every(
          (value) => typeof value === "number" && Number.isFinite(value),
        ),
    );

  if ((isMotion && !validMotionSequence) || (!isMotion && !validStaticLandmarks)) {
    return NextResponse.json(
      {
        error: isMotion
          ? "Motion samples must contain 2-120 frames of 126, 129, or 132 finite values."
          : "Landmarks must be a 126-number array.",
      },
      { status: 400 },
    );
  }

  const index =
    typeof body.index === "number" &&
    Number.isInteger(body.index) &&
    body.index >= 1
      ? body.index
      : null;
  if (index === null) {
    return NextResponse.json({ error: "Invalid sample index." }, { status: 400 });
  }

  const imageMatch = body.imageBase64.match(/^data:image\/(png|jpeg);base64,/);
  if (!imageMatch) {
    return NextResponse.json(
      { error: "Only PNG or JPEG images are supported." },
      { status: 400 },
    );
  }

  const base64Data = body.imageBase64.slice(body.imageBase64.indexOf(",") + 1);
  if (base64Data.length > 8_000_000) {
    return NextResponse.json(
      { error: "Image payload is too large." },
      { status: 413 },
    );
  }

  const timestamp = Date.now();
  const paddedIndex = String(index).padStart(4, "0");
  const extension = imageMatch[1] === "png" ? "png" : "jpg";
  const baseName = `${folderName}_${timestamp}_${paddedIndex}`;
  const imagePath = path.join(folderPath, `${baseName}.${extension}`);
  const landmarkPath = path.join(folderPath, `${baseName}.json`);

  await writeFile(imagePath, Buffer.from(base64Data, "base64"));
  await writeFile(
    landmarkPath,
    JSON.stringify(
      {
        label: folderName,
        index,
        mode: isMotion ? "motion" : "static",
        capturedAt: new Date(timestamp).toISOString(),
        ...(isMotion
          ? { landmarksSequence: body.landmarksSequence }
          : {
              landmarks126: body.landmarks126,
              ...(Array.isArray(body.wristPositions) &&
              body.wristPositions.length === 6 &&
              body.wristPositions.every(
                (value) =>
                  typeof value === "number" && Number.isFinite(value),
              )
                ? { wristPositions: body.wristPositions }
                : {}),
            }),
      },
      null,
      2,
    ),
  );

  return NextResponse.json({
    saved: true,
    imageName: path.basename(imagePath),
    landmarkName: path.basename(landmarkPath),
  });
}
