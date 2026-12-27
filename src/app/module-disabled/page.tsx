import Link from "next/link";
export const instant = false;
import { ShieldOff, ArrowLeft } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function ModuleDisabledPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string }>;
}) {
  const sp = await searchParams;
  const mod = sp.module ?? "requested";

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="items-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <ShieldOff className="h-6 w-6" />
          </div>
          <CardTitle className="mt-2">Module Disabled</CardTitle>
          <CardDescription>
            The <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-900">{mod}</code> module is not enabled for your current tenant blueprint.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-slate-500">
            Gate 3 (Module Layout Guard) and Gate 4 (Server Action Guard) block access
            immediately whenever a capability is switched OFF. No tenant data was dropped.
          </p>
          <div className="flex justify-center gap-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Workspace
            </Link>
            <Link
              href="/platform-admin"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Platform Admin
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
