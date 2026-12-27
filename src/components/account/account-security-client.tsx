"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/fields";
import { InlineHint } from "@/components/ui/ux";

export function AccountSecurityClient({
  userName,
  userEmail,
  role,
  twoFactorEnabled: initialTwoFactor,
}: {
  userName: string;
  userEmail: string;
  role: string;
  twoFactorEnabled: boolean;
}) {
  const [enabled, setEnabled] = useState(initialTwoFactor);
  const [password, setPassword] = useState("");
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [verifyCode, setVerifyCode] = useState("");
  const [busy, setBusy] = useState(false);

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await authClient.twoFactor.enable({ password });
      if (res.error) {
        toast.error(res.error.message || "Could not start two-factor setup.");
        return;
      }
      if (res.data.method !== "totp") {
        toast.info("OTP two-factor method is active on this server.");
        return;
      }
      setTotpUri(res.data.totpURI);
      setBackupCodes(res.data.backupCodes ?? []);
      setPassword("");
      toast.success("Two-factor secret generated. Scan or enter it in your authenticator app.");
    } catch {
      toast.error("Could not start two-factor setup.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await authClient.twoFactor.verifyTotp({ code: verifyCode.trim() });
      if (res.error) {
        toast.error(res.error.message || "Invalid 6-digit code. Try again.");
        return;
      }
      setEnabled(true);
      setTotpUri(null);
      setVerifyCode("");
      toast.success("Two-factor authentication is now ON for your account.");
    } catch {
      toast.error("Could not verify code.");
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await authClient.twoFactor.disable({ password });
      if (res.error) {
        toast.error(res.error.message || "Check your password and try again.");
        return;
      }
      setEnabled(false);
      setPassword("");
      setBackupCodes([]);
      toast.success("Two-factor authentication turned off.");
    } catch {
      toast.error("Could not disable two-factor authentication.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Your Account & Security</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your profile and add an extra 6-digit verification code when signing in.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 text-sm">
          <div>
            <div className="text-xs text-slate-500">Name</div>
            <div className="font-semibold text-slate-900">{userName}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Email</div>
            <div className="font-medium text-slate-900">{userEmail}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Role</div>
            <Badge variant="secondary" className="mt-0.5">{role}</Badge>
          </div>
          <div>
            <div className="text-xs text-slate-500">Two-Factor Login (2FA)</div>
            <Badge variant={enabled ? "success" : "warning"} className="mt-0.5">
              {enabled ? "Protected (ON)" : "Not enabled"}
            </Badge>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-teal-700" aria-hidden="true" />
            Two-Factor Authentication (Authenticator App)
          </CardTitle>
          <CardDescription>
            Works with Google Authenticator, Authy, 1Password, or any standard TOTP app.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!enabled && !totpUri && (
            <form onSubmit={handleEnable} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="tfa-pw">Confirm your current password</Label>
                <Input
                  id="tfa-pw"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password to start 2FA setup"
                />
              </div>
              <Button type="submit" disabled={busy}>
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {busy ? "Preparing..." : "Enable Two-Factor Authentication"}
              </Button>
            </form>
          )}

          {totpUri && (
            <div className="space-y-4">
              <InlineHint>
                Copy the setup link below into your authenticator app, then enter the 6-digit code it displays to finish turning on 2FA.
              </InlineHint>
              <div className="break-all rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                {totpUri}
              </div>
              {backupCodes.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <div className="text-xs font-semibold text-amber-900">Save these emergency backup codes somewhere safe:</div>
                  <div className="mt-2 grid grid-cols-2 gap-1 font-mono text-xs text-amber-950">
                    {backupCodes.map((c) => <span key={c}>{c}</span>)}
                  </div>
                </div>
              )}
              <form onSubmit={handleVerifyTotp} className="flex flex-wrap items-end gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="totp-code">6-digit code</Label>
                  <Input
                    id="totp-code"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    placeholder="123456"
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                    className="w-36 font-mono tracking-widest"
                  />
                </div>
                <Button type="submit" disabled={busy}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Confirm & Turn On
                </Button>
              </form>
            </div>
          )}

          {enabled && (
            <form onSubmit={handleDisable} className="space-y-3">
              <InlineHint>Two-factor authentication is active. Enter your password only if you want to turn it off.</InlineHint>
              <div className="space-y-1.5">
                <Label htmlFor="tfa-disable-pw">Current password</Label>
                <Input
                  id="tfa-disable-pw"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password to disable 2FA"
                />
              </div>
              <Button type="submit" variant="outline" disabled={busy}>
                <ShieldOff className="h-4 w-4 text-red-600" aria-hidden="true" /> Disable 2FA
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
