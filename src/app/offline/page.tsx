import Link from "next/link";
import { WifiOff } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <Card className="w-full max-w-md text-center shadow-md">
        <CardHeader className="items-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-700">
            <WifiOff className="h-7 w-7" aria-hidden="true" />
          </div>
          <CardTitle as="h1" className="mt-3 text-xl">You are offline</CardTitle>
          <CardDescription>
            Check your internet connection and try again to open your live workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href="/dashboard"
            className="inline-flex min-h-10 items-center justify-center rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Try Again
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
