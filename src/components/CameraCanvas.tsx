"use client";

import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeHandsForDataset } from "@/lib/sampleStorage";
import {
  LandmarkClassifier,
  type DatasetSample,
} from "@/lib/classifier";

type CameraStatus = "idle" | "requesting" | "active" | "error";
type TrackerStatus = "loading" | "ready" | "error";
type CaptureMode = "static" | "motion";

interface HandDebugInfo {
  label: string;
  confidence: number;
  landmarks: number;
}

interface LivePredictionView {
  label: string;
  confidence: number;
  motion: boolean;
}

function getCameraErrorMessage(error: unknown): string {
  if (!(error instanceof DOMException)) {
    return "Could not start the camera.";
  }

  switch (error.name) {
    case "NotAllowedError":
      return "Camera permission was denied. Allow camera access in your browser settings, then try again.";
    case "NotFoundError":
      return "No camera was found on this device.";
    case "NotReadableError":
      return "The camera is already in use by another application.";
    case "OverconstrainedError":
      return "The selected camera could not provide the requested video settings.";
    default:
      return "Could not start the camera.";
  }
}

function getNormalizedFrame(
  result: HandLandmarkerResult,
  facingMode: "user" | "environment",
): number[] {
  const handednessByHand = result.handedness.map(
    (categories) => categories[0]?.categoryName ?? "Unknown",
  );
  const landmarksByHand = result.landmarks.map((landmarks) =>
    landmarks.map((landmark) => [
      facingMode === "user" ? 1 - landmark.x : landmark.x,
      landmark.y,
      landmark.z,
    ]),
  );
  const normalized = normalizeHandsForDataset(
    landmarksByHand,
    handednessByHand,
  );
  const wristPositions = new Array<number>(6).fill(0);
  result.landmarks.forEach((landmarks, handIndex) => {
    const wrist = landmarks[0];
    if (!wrist) return;
    const handedness = handednessByHand[handIndex];
    const offset =
      handedness === "Right" ? 3 : handedness === "Left" ? 0 : handIndex * 3;
    wristPositions[offset] =
      facingMode === "user" ? 1 - wrist.x : wrist.x;
    wristPositions[offset + 1] = wrist.y;
    wristPositions[offset + 2] = wrist.z;
  });
  return [
    ...normalized.landmarks126,
    ...wristPositions,
  ];
}

function getHandThumbnail(
  video: HTMLVideoElement,
  result: HandLandmarkerResult,
): string | null {
  const firstHand = result.landmarks[0];
  if (!firstHand) return null;

  const width = video.videoWidth || 1280;
  const height = video.videoHeight || 720;
  const xs = firstHand.map((landmark) => landmark.x * width);
  const ys = firstHand.map((landmark) => landmark.y * height);
  const minX = Math.max(0, Math.min(...xs));
  const maxX = Math.min(width, Math.max(...xs));
  const minY = Math.max(0, Math.min(...ys));
  const maxY = Math.min(height, Math.max(...ys));
  const padding = Math.max(maxX - minX, maxY - minY) * 0.24;
  const cropX = Math.max(0, Math.floor(minX - padding));
  const cropY = Math.max(0, Math.floor(minY - padding));
  const cropRight = Math.min(width, Math.ceil(maxX + padding));
  const cropBottom = Math.min(height, Math.ceil(maxY + padding));
  const snapshot = document.createElement("canvas");
  snapshot.width = 256;
  snapshot.height = 256;
  const context = snapshot.getContext("2d");
  if (!context) return null;
  context.drawImage(
    video,
    cropX,
    cropY,
    Math.max(1, cropRight - cropX),
    Math.max(1, cropBottom - cropY),
    0,
    0,
    256,
    256,
  );
  return snapshot.toDataURL("image/jpeg", 0.88);
}

function appendRecognizedLabel(current: string, label: string): string {
  const text = label.replace(/_/g, " ").trim().toUpperCase();
  if (!text) return current;
  if (text.length === 1) return current + text;
  return `${current}${current && !current.endsWith(" ") ? " " : ""}${text} `;
}

export default function CameraCanvas() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const animationRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);
  const facingModeRef = useRef<"user" | "environment">("user");
  const frameCountRef = useRef(0);
  const fpsStartRef = useRef(0);
  const latestResultRef = useRef<HandLandmarkerResult | null>(null);
  const classifierRef = useRef<LandmarkClassifier | null>(null);
  const predictionCooldownRef = useRef(0);
  const sequenceHistoryRef = useRef<number[][]>([]);
  const lastSequenceSampleRef = useRef(0);
  const motionEmittedLabelRef = useRef<string | null>(null);
  const stableCandidateRef = useRef<{
    label: string;
    motion: boolean;
    startedAt: number;
    emitted: boolean;
  } | null>(null);
  const noHandSinceRef = useRef(0);

  const [status, setStatus] = useState<CameraStatus>("idle");
  const [trackerStatus, setTrackerStatus] =
    useState<TrackerStatus>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [trackerError, setTrackerError] = useState("");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [fps, setFps] = useState(0);
  const [hands, setHands] = useState<HandDebugInfo[]>([]);
  const [labelInput, setLabelInput] = useState("");
  const [activeFolder, setActiveFolder] = useState("");
  const [captureMode, setCaptureMode] = useState<CaptureMode>("static");
  const [captureCount, setCaptureCount] = useState(25);
  const [captureInterval, setCaptureInterval] = useState(120);
  const [captureProgress, setCaptureProgress] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [captureMessage, setCaptureMessage] = useState("");
  const [sampleCounts, setSampleCounts] = useState<Record<string, number>>({});
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [prediction, setPrediction] = useState<LivePredictionView | null>(null);
  const [trainingStatus, setTrainingStatus] = useState<
    "idle" | "training" | "ready" | "error"
  >("idle");
  const [trainingMessage, setTrainingMessage] = useState("");
  const [spelledOutput, setSpelledOutput] = useState("");
  const [pendingLetter, setPendingLetter] = useState("");
  const [pendingIsMotion, setPendingIsMotion] = useState(false);
  const [stableProgress, setStableProgress] = useState(0);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas
      .getContext("2d")
      ?.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  const stopCamera = useCallback(() => {
    requestIdRef.current += 1;
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    clearCanvas();
    setHands([]);
    setFps(0);
    setPrediction(null);
    setStatus("idle");
    setErrorMessage("");
  }, [clearCanvas]);

  const drawTrackedHands = useCallback(
    (result: HandLandmarkerResult) => {
      latestResultRef.current = result;
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;

      if (
        canvas.width !== video.videoWidth ||
        canvas.height !== video.videoHeight
      ) {
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
      }

      const context = canvas.getContext("2d");
      if (!context) return;
      context.clearRect(0, 0, canvas.width, canvas.height);

      const mirror = facingModeRef.current === "user";
      const width = canvas.width;
      const height = canvas.height;

      const pointPosition = (landmark: NormalizedLandmark) => ({
        x: (mirror ? 1 - landmark.x : landmark.x) * width,
        y: landmark.y * height,
      });

      const nextHands: HandDebugInfo[] = [];

      result.landmarks.forEach((landmarks, handIndex) => {
        const handedness = result.handedness?.[handIndex]?.[0];
        const label = handedness?.categoryName ?? "Unknown";
        const confidence = handedness?.score ?? 0;
        nextHands.push({
          label,
          confidence,
          landmarks: landmarks.length,
        });

        context.save();
        context.lineWidth = 3;
        context.strokeStyle =
          label === "Left" ? "#22d3ee" : "#a78bfa";

        HandLandmarker.HAND_CONNECTIONS.forEach((connection) => {
          const start = pointPosition(landmarks[connection.start]);
          const end = pointPosition(landmarks[connection.end]);
          context.beginPath();
          context.moveTo(start.x, start.y);
          context.lineTo(end.x, end.y);
          context.stroke();
        });

        landmarks.forEach((landmark, landmarkIndex) => {
          const point = pointPosition(landmark);
          context.beginPath();
          context.fillStyle =
            landmarkIndex === 0 ? "#f8fafc" : "#34d399";
          context.strokeStyle = "#020617";
          context.lineWidth = 1.5;
          context.arc(point.x, point.y, landmarkIndex === 0 ? 7 : 4.5, 0, Math.PI * 2);
          context.fill();
          context.stroke();
        });

        const wrist = pointPosition(landmarks[0]);
        context.fillStyle = "rgba(2, 6, 23, 0.82)";
        context.beginPath();
        context.roundRect(wrist.x - 38, wrist.y - 42, 76, 27, 8);
        context.fill();
        context.fillStyle = "#ffffff";
        context.font = "600 14px Arial";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(
          `${label} ${Math.round(confidence * 100)}%`,
          wrist.x,
          wrist.y - 28.5,
        );
        context.restore();
      });

      setHands(nextHands);
    },
    [],
  );

  const startTracking = useCallback(() => {
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
    }

    const trackFrames = () => {
      const video = videoRef.current;
      const landmarker = landmarkerRef.current;

      if (
        video &&
        landmarker &&
        streamRef.current &&
        video.readyState >= 2
      ) {
        try {
          const result = landmarker.detectForVideo(
            video,
            performance.now(),
          );
          drawTrackedHands(result);

          const nowForPrediction = performance.now();
          if (result.landmarks.length === 0) {
            sequenceHistoryRef.current = [];
            if (nowForPrediction - noHandSinceRef.current > 250) {
              stableCandidateRef.current = null;
              motionEmittedLabelRef.current = null;
              setPendingLetter("");
              setPendingIsMotion(false);
              setStableProgress(0);
            }
            if (noHandSinceRef.current === 0) {
              noHandSinceRef.current = nowForPrediction;
            }
          } else {
            noHandSinceRef.current = 0;
            if (nowForPrediction - lastSequenceSampleRef.current >= 100) {
              sequenceHistoryRef.current.push(
                getNormalizedFrame(result, facingModeRef.current),
              );
              if (sequenceHistoryRef.current.length > 30) {
                sequenceHistoryRef.current.shift();
              }
              lastSequenceSampleRef.current = nowForPrediction;
            }
          }

          if (
            classifierRef.current?.isReady &&
            sequenceHistoryRef.current.length > 0 &&
            nowForPrediction - predictionCooldownRef.current >= 150
          ) {
            predictionCooldownRef.current = nowForPrediction;
            const livePrediction = classifierRef.current.predict(
              sequenceHistoryRef.current,
            );
            if (livePrediction) {
              setPrediction(livePrediction);
              const label = livePrediction.label;
              if (livePrediction.motion) {
                if (
                  sequenceHistoryRef.current.length >= 20 &&
                  livePrediction.confidence >= 0.85
                ) {
                  if (motionEmittedLabelRef.current === label) {
                    setPendingLetter(label);
                    setPendingIsMotion(true);
                    setStableProgress(1);
                  } else {
                    let candidate = stableCandidateRef.current;
                    if (!candidate || candidate.label !== label || !candidate.motion) {
                      candidate = {
                        label,
                        motion: true,
                        startedAt: nowForPrediction,
                        emitted: false,
                      };
                      stableCandidateRef.current = candidate;
                    }
                    const progress = Math.min(
                      1,
                      (nowForPrediction - candidate.startedAt) / 600,
                    );
                    setPendingLetter(label);
                    setPendingIsMotion(true);
                    setStableProgress(progress);
                    if (progress >= 1 && !candidate.emitted) {
                      candidate.emitted = true;
                      motionEmittedLabelRef.current = label;
                      setSpelledOutput((current) =>
                        appendRecognizedLabel(current, label),
                      );
                    }
                  }
                } else {
                  if (livePrediction.confidence < 0.5) {
                    motionEmittedLabelRef.current = null;
                  }
                  stableCandidateRef.current = null;
                  setPendingLetter("");
                  setPendingIsMotion(false);
                  setStableProgress(0);
                }
              } else {
                motionEmittedLabelRef.current = null;
                const staticLetter = label.toUpperCase();
                if (
                  /^[A-Z]$/.test(staticLetter) &&
                  livePrediction.confidence >= 0.85
                ) {
                  let candidate = stableCandidateRef.current;
                  if (!candidate || candidate.label !== staticLetter || candidate.motion) {
                    candidate = {
                      label: staticLetter,
                      motion: false,
                      startedAt: nowForPrediction,
                      emitted: false,
                    };
                    stableCandidateRef.current = candidate;
                  }
                  const progress = Math.min(
                    1,
                    (nowForPrediction - candidate.startedAt) / 3000,
                  );
                  setPendingLetter(staticLetter);
                  setPendingIsMotion(false);
                  setStableProgress(progress);
                  if (progress >= 1 && !candidate.emitted) {
                    candidate.emitted = true;
                    setSpelledOutput((current) =>
                      appendRecognizedLabel(current, staticLetter),
                    );
                  }
                } else {
                  stableCandidateRef.current = null;
                  setPendingLetter("");
                  setPendingIsMotion(false);
                  setStableProgress(0);
                }
              }
            }
          }

          frameCountRef.current += 1;
          const now = performance.now();
          if (fpsStartRef.current === 0) {
            fpsStartRef.current = now;
          }
          const elapsed = now - fpsStartRef.current;
          if (elapsed >= 1000) {
            setFps(
              Math.round(
                (frameCountRef.current * 1000) / elapsed,
              ),
            );
            frameCountRef.current = 0;
            fpsStartRef.current = now;
          }
        } catch (error) {
          setTrackerStatus("error");
          setTrackerError(
            error instanceof Error
              ? error.message
              : "Hand tracking stopped unexpectedly.",
          );
        }
      }

      animationRef.current = requestAnimationFrame(trackFrames);
    };

    animationRef.current = requestAnimationFrame(trackFrames);
  }, [drawTrackedHands]);

  const initializeTracker = useCallback(async () => {
    if (landmarkerRef.current) {
      setTrackerStatus("ready");
      setTrackerError("");
      startTracking();
      return;
    }

    setTrackerStatus("loading");
    setTrackerError("");

    try {
      const vision = await FilesetResolver.forVisionTasks("/mediapipe");

      let landmarker: HandLandmarker;
      try {
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "/models/hand_landmarker.task",
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch {
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "/models/hand_landmarker.task",
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }

      landmarkerRef.current = landmarker;
      setTrackerStatus("ready");
      startTracking();
    } catch (error) {
      setTrackerStatus("error");
      setTrackerError(
        error instanceof Error
          ? error.message
          : "Could not initialize MediaPipe hand tracking.",
      );
    }
  }, [startTracking]);

  const startCamera = useCallback(
    async (
      nextFacingMode = facingMode,
      nextDeviceId = selectedCameraId,
    ) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("error");
        setErrorMessage(
          "Camera access is unavailable. Use Chrome or Safari over HTTPS or localhost.",
        );
        return;
      }

      const requestId = ++requestIdRef.current;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStatus("requesting");
      setErrorMessage("");

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: nextDeviceId
              ? { exact: nextDeviceId }
              : undefined,
            facingMode: nextDeviceId
              ? undefined
              : { ideal: nextFacingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (requestId !== requestIdRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const devices = await navigator.mediaDevices.enumerateDevices();
        setCameraDevices(devices.filter((device) => device.kind === "videoinput"));
        const activeDeviceId =
          stream.getVideoTracks()[0]?.getSettings().deviceId ?? "";
        if (activeDeviceId) setSelectedCameraId(activeDeviceId);
        setStatus("active");
        await initializeTracker();
      } catch (error) {
        if (requestId !== requestIdRef.current) return;
        setStatus("error");
        setErrorMessage(getCameraErrorMessage(error));
      }
    },
    [facingMode, initializeTracker, selectedCameraId],
  );

  const flipCamera = useCallback(async () => {
    const nextFacingMode =
      facingMode === "user" ? "environment" : "user";
    facingModeRef.current = nextFacingMode;
    setFacingMode(nextFacingMode);
    setSelectedCameraId("");
    await startCamera(nextFacingMode, "");
  }, [facingMode, startCamera]);

  const refreshSampleCounts = useCallback(async () => {
    try {
      const response = await fetch("/api/samples/save");
      if (!response.ok) return;
      const data = (await response.json()) as {
        counts: Record<string, number>;
      };
      setSampleCounts(data.counts);
    } catch {
      setSampleCounts({});
    }
  }, []);

  const trainFromSamples = useCallback(async () => {
    setTrainingStatus("training");
    setTrainingMessage("Loading saved landmarks...");

    try {
      const response = await fetch("/api/samples/save?dataset=true");
      if (!response.ok) {
        throw new Error("Could not load saved samples.");
      }
      const data = (await response.json()) as { samples: DatasetSample[] };
      if (data.samples.length < 2) {
        throw new Error("Collect samples from at least two folders first.");
      }

      classifierRef.current ??= new LandmarkClassifier();
      await classifierRef.current.train(data.samples, 40);
      setTrainingStatus("ready");
      setTrainingMessage(
        `Trained with ${data.samples.length} sequences across ${new Set(data.samples.map((sample) => sample.label)).size} labels.`,
      );
    } catch (error) {
      setTrainingStatus("error");
      setTrainingMessage(
        error instanceof Error ? error.message : "Training failed.",
      );
    }
  }, []);

  const captureBurst = useCallback(async () => {
    const trimmedLabel = labelInput.trim();
    if (!trimmedLabel) {
      setCaptureMessage("Enter text or a character first.");
      return;
    }
    if (status !== "active" || trackerStatus !== "ready") {
      setCaptureMessage("Start the camera and wait for hand tracking.");
      return;
    }
    if (capturing) return;

    setCapturing(true);
    setCaptureProgress(0);
    setCaptureMessage("");

    let folderName = trimmedLabel;
    try {
      const folderResponse = await fetch("/api/samples/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_folder",
          folderName: trimmedLabel,
        }),
      });
      const folderData = (await folderResponse.json()) as {
        folderName?: string;
        error?: string;
      };
      if (!folderResponse.ok) {
        setCapturing(false);
        setCaptureMessage(folderData.error ?? "Could not create the folder.");
        return;
      }
      folderName = folderData.folderName ?? trimmedLabel;
      setActiveFolder(folderName);
    } catch {
      setCapturing(false);
      setCaptureMessage("Could not contact the sample storage server.");
      return;
    }

    if (captureMode === "motion") {
      const landmarksSequence: number[][] = [];
      let thumbnail = "";
      const frameCount = 30;

      for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
        const result = latestResultRef.current;
        const video = videoRef.current;
        if (result?.landmarks.length && video) {
          landmarksSequence.push(
            getNormalizedFrame(result, facingModeRef.current),
          );
          thumbnail = getHandThumbnail(video, result) ?? thumbnail;
        }
        setCaptureProgress(landmarksSequence.length);
        if (frameIndex < frameCount - 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 100));
        }
      }

      if (landmarksSequence.length < 10 || !thumbnail) {
        setCapturing(false);
        setCaptureMessage(
          "Not enough hand tracking was captured. Keep your hand visible and try again.",
        );
        return;
      }

      try {
        const response = await fetch("/api/samples/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save_sequence",
            folderName,
            index: (sampleCounts[folderName] ?? 0) + 1,
            imageBase64: thumbnail,
            landmarksSequence,
          }),
        });
        const data = (await response.json()) as { error?: string };
        if (!response.ok) {
          throw new Error(data.error ?? "Could not save this motion sequence.");
        }
        setCaptureMessage(
          `Saved one 3-second motion sequence with ${landmarksSequence.length} tracked frames in "${folderName}".`,
        );
      } catch (error) {
        setCaptureMessage(
          error instanceof Error ? error.message : "Could not save the sequence.",
        );
      }

      setCapturing(false);
      await refreshSampleCounts();
      return;
    }

    let savedCount = 0;
    let saveError = "";
    for (let index = 1; index <= captureCount; index += 1) {
      const video = videoRef.current;
      const result = latestResultRef.current;
      if (!video || !result || result.landmarks.length === 0) {
        await new Promise((resolve) =>
          window.setTimeout(resolve, captureInterval),
        );
        continue;
      }

      const imageBase64 = getHandThumbnail(video, result);
      if (!imageBase64) continue;
      const modelFrame = getNormalizedFrame(result, facingModeRef.current);

      try {
        const response = await fetch("/api/samples/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save_sample",
            folderName,
            index,
            imageBase64,
            landmarks126: modelFrame.slice(0, 126),
            wristPositions: modelFrame.slice(126, 132),
          }),
        });
        if (!response.ok) {
          const data = (await response.json()) as { error?: string };
          throw new Error(data.error ?? `Sample ${index} failed to save.`);
        }
        savedCount += 1;
      } catch (error) {
        saveError =
          error instanceof Error ? error.message : `Sample ${index} failed.`;
      }

      setCaptureProgress(savedCount);
      if (index < captureCount) {
        await new Promise((resolve) =>
          window.setTimeout(resolve, captureInterval),
        );
      }
    }

    setCapturing(false);
    setCaptureProgress(savedCount);
    setCaptureMessage(
      `Captured ${savedCount} of ${captureCount} samples in "${folderName}".${saveError ? ` Last error: ${saveError}` : ""}`,
    );
    await refreshSampleCounts();
  }, [
    captureCount,
    captureInterval,
    capturing,
    captureMode,
    labelInput,
    refreshSampleCounts,
    sampleCounts,
    status,
    trackerStatus,
  ]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void refreshSampleCounts();
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [refreshSampleCounts]);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      landmarkerRef.current?.close();
      classifierRef.current?.dispose();
    };
  }, []);

  return (
    <section className="mx-auto w-full max-w-5xl">
      <div className="overflow-hidden rounded-3xl border border-white/10 bg-black shadow-2xl">
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-950 sm:aspect-video">
          <video
            ref={videoRef}
            className={`h-full w-full object-contain ${
              facingMode === "user" ? "-scale-x-100" : ""
            }`}
            autoPlay
            muted
            playsInline
            aria-label="Live camera preview with hand tracking"
          />
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-label="Detected hand landmark overlay"
          />

          {status !== "active" && (
            <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.12),transparent_55%),#020617] px-6 text-center">
              <div>
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-cyan-300/30 bg-cyan-300/10">
                  <svg
                    viewBox="0 0 24 24"
                    className="h-8 w-8 text-cyan-300"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    aria-hidden="true"
                  >
                    <path d="M14.5 5.5h-5L8 7H5.5A1.5 1.5 0 0 0 4 8.5v8A1.5 1.5 0 0 0 5.5 18h13a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 18.5 7H16l-1.5-1.5Z" />
                    <circle cx="12" cy="12.5" r="3.25" />
                  </svg>
                </div>
                <p className="text-lg font-semibold text-white">
                  {status === "requesting"
                    ? "Waiting for camera permission..."
                    : "Camera is not active"}
                </p>
                {status === "idle" && (
                  <p className="mt-2 text-sm text-slate-400">
                    SignEase will ask for access only when you start it.
                  </p>
                )}
              </div>
            </div>
          )}

          {status === "active" && trackerStatus === "loading" && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75">
              <p className="rounded-xl border border-cyan-300/20 bg-slate-950 px-4 py-3 text-sm font-semibold text-cyan-200">
                Loading hand tracking model...
              </p>
            </div>
          )}

          {status === "active" && trackerStatus === "ready" && (
            <div className="absolute left-3 top-3 rounded-xl border border-emerald-400/20 bg-slate-950/80 px-3 py-2 text-xs backdrop-blur">
              <p className="font-semibold text-emerald-300">TRACKING LIVE</p>
              <p className="mt-1 text-slate-300">{fps} FPS</p>
              {prediction && (
                <p className="mt-2 text-lg font-bold text-white">
                  {prediction.label} ·{" "}
                  {Math.round(prediction.confidence * 100)}%
                </p>
              )}
            </div>
          )}
        </div>

        <div className="grid gap-3 border-t border-white/10 p-4 md:grid-cols-[1fr_220px_auto]">
          {status === "active" ? (
            <button
              type="button"
              onClick={stopCamera}
              className="rounded-xl border border-red-400/30 bg-red-400/10 px-5 py-3 font-semibold text-red-200 transition hover:bg-red-400/20"
            >
              Stop Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startCamera()}
              disabled={status === "requesting"}
              className="rounded-xl bg-cyan-400 px-5 py-3 font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-wait disabled:opacity-60"
            >
              {status === "requesting"
                ? "Requesting Permission..."
                : "Enable Camera"}
            </button>
          )}

          {status === "active" && cameraDevices.length > 0 && (
            <label className="flex min-h-12 items-center rounded-xl border border-white/15 px-3">
              <span className="sr-only">Choose camera</span>
              <select
                value={selectedCameraId}
                onChange={(event) => {
                  const deviceId = event.target.value;
                  setSelectedCameraId(deviceId);
                  void startCamera(facingMode, deviceId);
                }}
                className="w-full bg-slate-950 text-sm text-white outline-none"
              >
                {cameraDevices.map((device, index) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `Camera ${index + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}

          {status === "active" && (
            <button
              type="button"
              onClick={() => void flipCamera()}
              className="rounded-xl border border-white/15 px-5 py-3 font-semibold text-white transition hover:bg-white/10"
            >
              Flip Camera
            </button>
          )}
        </div>
      </div>

      {status === "active" && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <DebugCard label="Hands detected" value={String(hands.length)} />
          <DebugCard label="Tracking FPS" value={String(fps)} />
          <DebugCard
            label="Tracker"
            value={
              trackerStatus === "ready"
                ? "Ready"
                : trackerStatus === "loading"
                  ? "Loading"
                  : "Error"
            }
          />
        </div>
      )}

      {hands.length > 0 && status === "active" && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {hands.map((hand, index) => (
            <div
              key={`${hand.label}-${index}`}
              className="rounded-2xl border border-white/10 bg-white/[0.04] p-4"
            >
              <p className="font-semibold text-white">
                Hand {index + 1}: {hand.label}
              </p>
              <p className="mt-1 text-sm text-slate-400">
                {hand.landmarks} landmarks -{" "}
                {Math.round(hand.confidence * 100)}% confidence
              </p>
            </div>
          ))}
        </div>
      )}

      <section
        aria-label="Spelling output"
        className="mt-4 rounded-3xl border border-emerald-400/20 bg-emerald-400/[0.05] p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-300">
              Spelling Output
            </p>
            <p className="mt-1 text-sm text-slate-400">
              Static signs confirm after 3 seconds. Motion signs are learned
              from recorded landmark sequences.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setSpelledOutput((current) => `${current} `)}
              className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white transition hover:bg-white/10"
              aria-label="Add space"
            >
              Space
            </button>
            <button
              type="button"
              onClick={() => setSpelledOutput((current) => current.slice(0, -1))}
              className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white transition hover:bg-white/10"
              aria-label="Delete last character"
            >
              Backspace
            </button>
            <button
              type="button"
              onClick={() => setSpelledOutput("")}
              className="rounded-lg border border-red-400/20 px-3 py-2 text-sm text-red-200 transition hover:bg-red-400/10"
            >
              Clear
            </button>
          </div>
        </div>

        <div
          aria-live="polite"
          className="mt-4 min-h-20 break-all rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-4 text-2xl font-semibold tracking-widest text-white sm:text-3xl"
        >
          {spelledOutput || (
            <span className="text-base font-normal tracking-normal text-slate-600">
              Confirmed letters will appear here...
            </span>
          )}
        </div>

        {pendingLetter && (
          <div className="mt-3">
            <div className="mb-1 flex justify-between text-sm text-slate-300">
              <span>
                {pendingIsMotion
                  ? `Checking motion: ${pendingLetter}`
                  : `Checking static sign: ${pendingLetter}`}
              </span>
              <span>
                {pendingIsMotion
                  ? `${Math.round(stableProgress * 0.6 * 10) / 10} / 0.6 sec`
                  : `${Math.round(stableProgress * 3)} / 3 sec`}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-emerald-400 transition-[width] duration-150"
                style={{ width: `${stableProgress * 100}%` }}
              />
            </div>
          </div>
        )}
      </section>

      <div className="mt-4 rounded-3xl border border-cyan-400/15 bg-white/[0.04] p-4 sm:p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-cyan-300">
              Dataset Samples
            </p>
            <h2 className="mt-1 text-xl font-bold text-white">
              Capture Poses or Motion
            </h2>
          </div>
          {activeFolder && (
            <p className="text-sm text-slate-300">
              Active: <span className="font-semibold text-emerald-300">{activeFolder}</span>
            </p>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-2 block text-sm text-slate-300">
              Text or character
            </span>
            <input
              value={labelInput}
              onChange={(event) => setLabelInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void captureBurst();
              }}
              maxLength={32}
              placeholder="Example: A, J, or thank you"
              className="h-12 w-full rounded-xl border border-white/15 bg-slate-950 px-4 text-white outline-none placeholder:text-slate-600 focus:border-cyan-400"
            />
          </label>

          <label className="block">
            <span className="mb-2 block text-sm text-slate-300">
              Sample type
            </span>
            <select
              value={captureMode}
              onChange={(event) =>
                setCaptureMode(event.target.value as CaptureMode)
              }
              className="h-12 w-full rounded-xl border border-white/15 bg-slate-950 px-3 text-white outline-none focus:border-cyan-400"
            >
              <option value="static">Static hand pose</option>
              <option value="motion">Moving sign / phrase</option>
            </select>
          </label>

          {captureMode === "static" ? (
            <>
              <label className="block">
                <span className="mb-2 block text-sm text-slate-300">
                  Burst size
                </span>
                <select
                  value={captureCount}
                  onChange={(event) =>
                    setCaptureCount(Number(event.target.value))
                  }
                  className="h-12 w-full rounded-xl border border-white/15 bg-slate-950 px-3 text-white outline-none focus:border-cyan-400"
                >
                  <option value={10}>10 shots</option>
                  <option value={25}>25 shots</option>
                  <option value={50}>50 shots</option>
                  <option value={100}>100 shots</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-2 block text-sm text-slate-300">
                  Shot interval
                </span>
                <select
                  value={captureInterval}
                  onChange={(event) =>
                    setCaptureInterval(Number(event.target.value))
                  }
                  className="h-12 w-full rounded-xl border border-white/15 bg-slate-950 px-3 text-white outline-none focus:border-cyan-400"
                >
                  <option value={80}>80 ms</option>
                  <option value={120}>120 ms</option>
                  <option value={200}>200 ms</option>
                  <option value={500}>500 ms</option>
                </select>
              </label>
            </>
          ) : (
            <div className="flex h-12 items-center rounded-xl border border-white/10 bg-slate-950 px-3 text-sm text-slate-300">
              3-second recording - complete the gesture while recording
            </div>
          )}
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void captureBurst()}
            disabled={capturing}
            className="h-12 rounded-xl bg-emerald-400 font-semibold text-slate-950 transition hover:bg-emerald-300 disabled:cursor-wait disabled:opacity-60"
          >
            {capturing
              ? captureMode === "motion"
                ? `Recording ${captureProgress}/30 frames...`
                : `Capturing ${captureProgress}/${captureCount}...`
              : captureMode === "motion"
                ? "Record Motion Sequence"
                : "Capture Multi-Shot"}
          </button>
          <button
            type="button"
            onClick={() => void trainFromSamples()}
            disabled={trainingStatus === "training"}
            className="h-12 rounded-xl border border-violet-400/30 bg-violet-400/10 font-semibold text-violet-200 transition hover:bg-violet-400/20 disabled:cursor-wait disabled:opacity-60"
          >
            {trainingStatus === "training"
              ? "Training..."
              : "Train & Enable Live Prediction"}
          </button>
        </div>

        {captureMessage && (
          <p
            className="mt-3 rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-200"
            role="status"
          >
            {captureMessage}
          </p>
        )}

        {trainingMessage && (
          <p
            className={`mt-3 rounded-xl border px-4 py-3 text-sm ${
              trainingStatus === "error"
                ? "border-red-400/30 bg-red-400/10 text-red-200"
                : trainingStatus === "ready"
                  ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
                  : "border-violet-400/30 bg-violet-400/10 text-violet-200"
            }`}
            role="status"
          >
            {trainingMessage}
          </p>
        )}

        {activeFolder && (
          <p className="mt-3 text-sm text-slate-400">
            Saved in this folder:{" "}
            <span className="font-semibold text-white">
              {sampleCounts[activeFolder] ?? 0}
            </span>{" "}
            images
          </p>
        )}
      </div>

      {(errorMessage || trackerError) && (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200"
        >
          {errorMessage || trackerError}
        </div>
      )}
    </section>
  );
}

function DebugCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
      <p className="text-xs uppercase tracking-wider text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-lg font-bold text-cyan-300">{value}</p>
    </div>
  );
}
