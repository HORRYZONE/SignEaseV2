"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type CameraStatus = "idle" | "requesting" | "active" | "error";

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
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef(0);
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");

  const stopCamera = useCallback(() => {
    requestIdRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setStatus("idle");
    setErrorMessage("");
  }, []);

  const startCamera = useCallback(async (nextFacingMode = facingMode) => {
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
    } catch (error) {
      if (requestId !== requestIdRef.current) {
        return;
      }
      setStatus("error");
      setErrorMessage(getCameraErrorMessage(error));
    }
  }, [facingMode]);

  const flipCamera = useCallback(async () => {
    const nextFacingMode =
      facingMode === "user" ? "environment" : "user";
    setFacingMode(nextFacingMode);
    await startCamera(nextFacingMode);
  }, [facingMode, startCamera]);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <section className="mx-auto w-full max-w-4xl">
      <div className="overflow-hidden rounded-3xl border border-white/10 bg-black shadow-2xl">
        <div className="relative aspect-[4/3] w-full bg-slate-950 sm:aspect-video">
          <video
            ref={videoRef}
            className="h-full w-full object-cover"
            autoPlay
            muted
            playsInline
            aria-label="Live camera preview"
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
        </div>

        <div className="flex flex-col gap-3 border-t border-white/10 p-4 sm:flex-row">
          {status === "active" ? (
            <button
              type="button"
              onClick={stopCamera}
              className="flex-1 rounded-xl border border-red-400/30 bg-red-400/10 px-5 py-3 font-semibold text-red-200 transition hover:bg-red-400/20"
            >
              Stop Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startCamera()}
              disabled={status === "requesting"}
              className="flex-1 rounded-xl bg-cyan-400 px-5 py-3 font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-wait disabled:opacity-60"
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

      {errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200"
        >
          {errorMessage}
        </div>
      )}
    </section>
  );
}
