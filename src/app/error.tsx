"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("OBAF route error:", error.digest ?? error.message);
  }, [error]);

  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md text-center shadow-md">
        <CardHeader className="items-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-700">
            <AlertTriangle className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">
            Something did not load properly
          </h1>
          <CardDescription>
            Your saved data is safe. Please try reloading this screen.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error.digest && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
              Support reference: <code className="font-mono font-semibold">{error.digest}</code>
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" onClick={reset}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Try Again
            </Button>
            <Link
              href="/dashboard"
              className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back to Workspace
            </Link>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
