import Link from "next/link";
import { ShieldOff, ArrowLeft } from "lucide-react";
import { MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { getRequestSession } from "@/core/security/guard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const instant = false;

export default async function ModuleDisabledPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string }>;
}) {
  const sp = await searchParams;
  const raw = sp.module ?? "";
  const manifest = Object.hasOwn(MODULE_MANIFESTS, raw)
    ? MODULE_MANIFESTS[raw as ModuleKey]
    : null;
  const friendlyName = manifest?.shortName ?? "This feature";
  const { session } = await getRequestSession();
  const isPlatformAdmin =
    String((session?.user as { role?: string } | undefined)?.role ?? "") === "platform_admin";

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <Card className="w-full max-w-md text-center shadow-md">
        <CardHeader className="items-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <ShieldOff className="h-7 w-7" aria-hidden="true" />
          </div>
          <CardTitle as="h1" className="mt-3 text-xl">Module Disabled</CardTitle>
          <CardDescription className="mt-1">
            <strong>{friendlyName}</strong> is currently turned off for your workspace.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm leading-relaxed text-slate-600">
            None of your saved records were deleted. If you need this feature, ask your business
            administrator to turn it on in the workspace settings.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link
              href="/dashboard"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to My Workspace
            </Link>
            {isPlatformAdmin && (
              <Link
                href="/platform-admin"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Admin Settings
              </Link>
            )}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
