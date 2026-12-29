"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { authClient, signIn } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { safeRedirectPath } from "@/lib/utils";
import { Input, Label } from "@/components/ui/fields";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const nextPath = params.get("next") || "/dashboard";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [twoFactorStep, setTwoFactorStep] = useState(false);
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const completeLogin = () => {
    toast.success("Welcome back! Opening your workspace...");
    const target = safeRedirectPath(nextPath, "/dashboard");
    router.push(target);
    router.refresh();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setLoading(true);
    try {
      const res = await signIn.email({ email: email.trim(), password });
      if (res.error) {
        const friendly =
          res.error.status === 429
            ? "Too many attempts. Please wait a minute and try again."
            : "Email or password did not match. Please check and try again, or ask your admin to reset your password.";
        setErrorMessage(friendly);
        toast.error("Could not sign in");
        return;
      }
      if ((res.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
        setTwoFactorStep(true);
        setTwoFactorCode("");
        setUseBackupCode(false);
        return;
      }
      completeLogin();
    } catch {
      setErrorMessage(
        "Could not reach the server. Please check your internet connection and try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleTwoFactorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setLoading(true);
    try {
      const cleanCode = twoFactorCode.trim();
      const res = useBackupCode
        ? await authClient.twoFactor.verifyBackupCode({ code: cleanCode })
        : await authClient.twoFactor.verifyTotp({ code: cleanCode });
      if (res.error) {
        const friendly =
          res.error.status === 429
            ? "Too many verification attempts. Please wait and try again."
            : useBackupCode
              ? "Backup code did not match or was already used."
              : "Verification code did not match. Check your authenticator app and try again.";
        setErrorMessage(friendly);
        return;
      }
      completeLogin();
    } catch {
      setErrorMessage(
        "Could not reach the server. Please check your internet connection and try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="w-full max-w-md border-slate-200 shadow-lg">
      <CardHeader className="space-y-3 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-base font-bold text-white shadow-xs">
            OB
          </div>
          <div>
            <CardTitle as="h1" className="text-xl">
              {twoFactorStep ? "Two-factor verification" : "Sign in to OBAF"}
            </CardTitle>
            <CardDescription>
              {twoFactorStep
                ? useBackupCode
                  ? "Enter one of your recovery backup codes"
                  : "Enter the 6-digit code from your authenticator app"
                : "Open Business Application Framework"}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {twoFactorStep ? (
          <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {errorMessage}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="twoFactorCode">
                {useBackupCode ? "Backup Code" : "6-Digit Verification Code"}
              </Label>
              <Input
                id="twoFactorCode"
                name="twoFactorCode"
                type="text"
                required
                autoFocus
                autoComplete="one-time-code"
                inputMode={useBackupCode ? "text" : "numeric"}
                maxLength={useBackupCode ? 32 : 8}
                placeholder={useBackupCode ? "xxxxx-xxxxx" : "123456"}
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
              />
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {loading ? "Verifying..." : "Verify & Continue"}
            </Button>
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                className="font-medium text-teal-800 hover:underline underline-offset-2"
                onClick={() => {
                  setUseBackupCode((v) => !v);
                  setTwoFactorCode("");
                  setErrorMessage(null);
                }}
              >
                {useBackupCode ? "Use authenticator code instead" : "Use a backup code"}
              </button>
              <button
                type="button"
                className="text-slate-600 hover:text-slate-900 hover:underline underline-offset-2"
                onClick={() => {
                  setTwoFactorStep(false);
                  setTwoFactorCode("");
                  setErrorMessage(null);
                }}
              >
                Back to sign in
              </button>
            </div>
          </form>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate={false}>
          {errorMessage && (
            <div
              id="login-error-alert"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {errorMessage}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="email">Email Address</Label>
            <Input
              id="email"
              name="email"
              type="email"
              required
              autoFocus
              autoComplete="email"
              inputMode="email"
              placeholder="you@business.com"
              aria-invalid={Boolean(errorMessage)}
              aria-describedby={errorMessage ? "login-error-alert" : undefined}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                placeholder="Enter your password"
                aria-invalid={Boolean(errorMessage)}
                aria-describedby={errorMessage ? "login-error-alert" : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 sm:right-1.5 sm:h-8 sm:w-8"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            <Lock className="h-4 w-4" aria-hidden="true" />
            {loading ? "Signing in..." : "Sign In"}
            {!loading && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
          </Button>
        </form>
        )}

        <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-sm text-teal-950">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Your account is protected
          </div>
          <p className="mt-1 text-xs leading-relaxed text-teal-900">
            Accounts are created by your business admin so strangers cannot sign up. Need access
            or forgot your password? Contact your workspace admin.
          </p>
        </div>

        <div className="mt-5 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-950 hover:underline underline-offset-2"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to home
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-10">
      <Suspense fallback={<div className="text-sm text-slate-600">Loading sign-in form...</div>}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
