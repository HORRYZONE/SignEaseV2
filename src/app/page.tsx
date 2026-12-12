export default function Home() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-slate-950 px-6 text-white">
      <section className="w-full max-w-xl rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center shadow-2xl">
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
          SignEase V2
        </p>
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
          Real-Time Sign Language Interpreter
        </h1>
        <p className="mt-5 text-lg leading-8 text-slate-300">
          Next.js demo workspace is ready for MediaPipe and TensorFlow.js
          development.
        </p>
        <div className="mt-8 rounded-2xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm font-medium text-emerald-300">
          Setup complete
        </div>
      </section>
    </main>
  );
}
