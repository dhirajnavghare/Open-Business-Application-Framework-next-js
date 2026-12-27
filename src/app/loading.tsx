export default function AppLoading() {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-label="Loading page"
      className="mx-auto w-full max-w-7xl space-y-6 p-4 lg:p-6"
    >
      <div className="space-y-2">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-200/80" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((k) => (
          <div key={k} className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-5">
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-3 h-7 w-20 rounded bg-slate-200" />
          </div>
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
      <span className="sr-only">Loading your workspace…</span>
    </main>
  );
}
