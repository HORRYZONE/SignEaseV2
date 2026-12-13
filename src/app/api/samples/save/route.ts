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
    const frames: Array<{ label: string; landmarks126: number[] }> = [];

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
                    landmarks126?: unknown;
                  };
                  if (
                    parsed.label &&
                    Array.isArray(parsed.landmarks126) &&
                    parsed.landmarks126.length === 126 &&
                    parsed.landmarks126.every(
                      (value) =>
                        typeof value === "number" && Number.isFinite(value),
                    )
                  ) {
                    frames.push({
                      label: parsed.label,
                      landmarks126: parsed.landmarks126 as number[],
                    });
                  }
                } catch {
                  // Ignore malformed or partially written landmark JSON.
                }
              }),
          );
        }),
    );
    return NextResponse.json({ frames });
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
    action?: "create_folder" | "save_sample";
    folderName?: unknown;
    index?: unknown;
    imageBase64?: unknown;
    landmarks126?: unknown;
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

  if (body.action !== "save_sample") {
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

  if (
    !Array.isArray(body.landmarks126) ||
    body.landmarks126.length !== 126 ||
    body.landmarks126.some(
      (value) => typeof value !== "number" || !Number.isFinite(value),
    )
  ) {
    return NextResponse.json(
      { error: "Landmarks must be a 126-number array." },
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
        capturedAt: new Date(timestamp).toISOString(),
        landmarks126: body.landmarks126,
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
