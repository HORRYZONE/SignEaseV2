"use client";

import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import { useCallback, useEffect, useRef, useState } from "react";

type CameraStatus = "idle" | "requesting" | "active" | "error";
type TrackerStatus = "loading" | "ready" | "error";

interface HandDebugInfo {
  label: string;
  confidence: number;
  landmarks: number;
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

  const [status, setStatus] = useState<CameraStatus>("idle");
  const [trackerStatus, setTrackerStatus] =
    useState<TrackerStatus>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [trackerError, setTrackerError] = useState("");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [fps, setFps] = useState(0);
  const [hands, setHands] = useState<HandDebugInfo[]>([]);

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
    setStatus("idle");
    setErrorMessage("");
  }, [clearCanvas]);

  const drawTrackedHands = useCallback(
    (result: HandLandmarkerResult) => {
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
    async (nextFacingMode = facingMode) => {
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
            facingMode: { ideal: nextFacingMode },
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
        setStatus("active");
        await initializeTracker();
      } catch (error) {
        if (requestId !== requestIdRef.current) return;
        setStatus("error");
        setErrorMessage(getCameraErrorMessage(error));
      }
    },
    [facingMode, initializeTracker],
  );

  const flipCamera = useCallback(async () => {
    const nextFacingMode =
      facingMode === "user" ? "environment" : "user";
    facingModeRef.current = nextFacingMode;
    setFacingMode(nextFacingMode);
    await startCamera(nextFacingMode);
  }, [facingMode, startCamera]);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      landmarkerRef.current?.close();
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
            </div>
          )}
        </div>

        <div className="grid gap-3 border-t border-white/10 p-4 md:grid-cols-[1fr_auto]">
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
