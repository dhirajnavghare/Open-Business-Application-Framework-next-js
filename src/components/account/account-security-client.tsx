"use client";

import React, { useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { CheckCircle2, Copy, KeyRound, Lock, ShieldCheck, ShieldOff } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/fields";
import { InlineHint } from "@/components/ui/ux";

const FRIENDLY_ROLES: Record<string, string> = {
  platform_admin: "Platform Admin",
  owner: "Owner",
  admin: "Manager",
  accountant: "Accountant",
  dispatcher: "Dispatcher",
  staff: "Staff",
  member: "Team Member",
  portal_client: "Client Portal",
  user: "User",
};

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
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [verifyCode, setVerifyCode] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 12) {
      toast.error("New password must be at least 12 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New password and confirmation do not match.");
      return;
    }
    setPwBusy(true);
    try {
      const res = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (res.error) {
        toast.error(res.error.message || "Could not change password. Verify your current password.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated. Other active sessions were signed out.");
    } catch {
      toast.error("Could not reach the server to change your password.");
    } finally {
      setPwBusy(false);
    }
  };

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied.`);
    } catch {
      toast.error(`Could not copy ${label.toLowerCase()}. Select and copy it manually.`);
    }
  };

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
      const uri = res.data.totpURI;
      setTotpUri(uri);
      setBackupCodes(res.data.backupCodes ?? []);
      setPassword("");
      const dataUrl = await QRCode.toDataURL(uri, { width: 196, margin: 1 }).catch(() => null);
      setQrDataUrl(dataUrl);
      toast.success("Two-factor secret generated. Scan the QR code in your authenticator app.");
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
      setQrDataUrl(null);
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
            <Badge variant="secondary" className="mt-0.5">{FRIENDLY_ROLES[role] ?? role}</Badge>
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
                  autoComplete="current-password"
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
                Scan this QR code (or copy the setup link) in your authenticator app, then enter the 6-digit code to finish turning on 2FA.
              </InlineHint>
              {qrDataUrl && (
                <div className="flex justify-center rounded-lg border border-slate-200 bg-white p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrDataUrl} alt="Two-factor authentication setup QR code" width={196} height={196} />
                </div>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="flex-1 break-all rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                  {totpUri}
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => void copyText("Setup link", totpUri)}>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy
                </Button>
              </div>
              {backupCodes.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-900">Save these emergency backup codes somewhere safe:</span>
                    <Button type="button" variant="outline" size="sm" onClick={() => void copyText("Backup codes", backupCodes.join("\n"))}>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy All
                    </Button>
                  </div>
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
                    autoComplete="one-time-code"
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
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setTotpUri(null);
                    setQrDataUrl(null);
                    setBackupCodes([]);
                    setVerifyCode("");
                  }}
                >
                  Cancel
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
                  autoComplete="current-password"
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

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5 text-teal-700" aria-hidden="true" />
            Change Password
          </CardTitle>
          <CardDescription>
            Use at least 12 characters. Updating your password signs out your other devices automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="pw-current">Current password</Label>
              <Input
                id="pw-current"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pw-new">New password</Label>
                <Input
                  id="pw-new"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 12 characters"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pw-confirm">Confirm new password</Label>
                <Input
                  id="pw-confirm"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                />
              </div>
            </div>
            <Button type="submit" disabled={pwBusy}>
              <Lock className="h-4 w-4" aria-hidden="true" />
              {pwBusy ? "Updating password..." : "Update Password"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
