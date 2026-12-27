"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-slate-100 p-6 text-slate-900 font-sans">
        <main className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-lg">
          <h1 className="text-xl font-bold text-slate-900">Something went wrong</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            The app hit an unexpected problem. Your saved records are safe. Click below to reload.
          </p>
          {error.digest && (
            <p className="mt-3 rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-700">
              Support reference: <code className="font-mono font-semibold">{error.digest}</code>
            </p>
          )}
          <button
            type="button"
            onClick={reset}
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Reload App
          </button>
        </main>
      </body>
    </html>
  );
}
