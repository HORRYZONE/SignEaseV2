import CameraCanvas from "@/components/CameraCanvas";

export default function Home() {
  return (
    <main className="min-h-[100dvh] bg-slate-950 px-4 py-8 text-white sm:px-6 sm:py-12">
      <header className="mx-auto mb-6 max-w-4xl">
        <p className="text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
          SignEase V2
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          Live Hand Tracking & Dataset Capture
        </h1>
      </header>
      <CameraCanvas />
    </main>
  );
}
