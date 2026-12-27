import Link from "next/link";
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  Globe,
  LayoutGrid,
  Lock,
  MessageCircleMore,
  ReceiptIndianRupee,
  Server,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { INDUSTRY_PRESETS } from "@/core/config/presets";

export default function HomePage() {
  const modules = [
    {
      icon: ReceiptIndianRupee,
      title: "Billing & Mandi Patti",
      desc: "GST/Non-GST invoicing, row-locked sequential numbering, bilingual A5 Patti, 80mm thermal & ML-DSA-65 QR verification.",
    },
    {
      icon: Boxes,
      title: "Inventory & Godown",
      desc: "Multi-godown racks, batch/expiry FEFO tracking, hamali logs, SheetJS import & atomic invoice stock deduction.",
    },
    {
      icon: LayoutGrid,
      title: "Units, Seats & Plot Map",
      desc: "60-seat Abhyasika shift grid, PG beds, interactive SVG plot layout holds, row-locked bookings & sub-meter auto-split.",
    },
    {
      icon: Truck,
      title: "Logistics, LR & PTL",
      desc: "3-copy LR/Bilty PDFs, PTL manifests, To-Pay reconciliation, offline PWA trip expenses & POD auto-billing hooks.",
    },
    {
      icon: MessageCircleMore,
      title: "WhatsApp Recovery",
      desc: "Aging buckets (0–7 to 30+ days), EN/MR/HI reminders with UPI QR, wa.me + Meta Cloud API outbox & HTTP cron routes.",
    },
    {
      icon: Globe,
      title: "White-Labeled Portal",
      desc: "Adaptive external portal exposing only tabs matching enabled parent modules—stock, holds, POD tracking & PDFs.",
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-600 text-sm font-bold text-white">
              OB
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-white">OBAF</div>
              <div className="text-[10px] text-slate-400">Apache-2.0 • @obaf/*</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/platform-admin"
              className="hidden text-xs font-medium text-slate-300 hover:text-white sm:inline-block"
            >
              Platform Admin
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-500"
            >
              Sign In <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-16 lg:py-24">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-teal-500/30 bg-teal-500/10 px-3 py-1 text-xs font-medium text-teal-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            NIST FIPS 203 / 204 / 205 • MariaDB 10.11 & MySQL 8.4 • Next.js 16.5
          </div>
          <h1 className="mt-6 text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
            Open Business Application Framework
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-slate-300">
            One quantum-safe, capability-driven modular codebase for infinite vertical SaaS
            apps—zero forks, zero Redis, zero Chromium runtime. Deploy identically on Hostinger
            Shared Web Hosting, KVM VPS Docker, or locked single-tenant installs.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-500"
            >
              Launch Workspace <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/platform-admin/security"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-200 hover:border-slate-600"
            >
              <Lock className="h-4 w-4 text-teal-400" /> Inspect PQC Engine
            </Link>
          </div>
        </div>

        <section className="mt-20 grid gap-4 md:grid-cols-3">
          {[
            {
              title: "Hostinger Web Hosting",
              sub: "hPanel Managed Node.js 24 + MariaDB",
              detail: "Git-push deploy (next start), DB_POOL_MAX=5, HTTP Cron, pure-JS PDFs, Cloudflare X25519MLKEM768 edge TLS.",
            },
            {
              title: "VPS / Cloud Docker SaaS",
              sub: "DEPLOYMENT_MODE=multi_tenant",
              detail: "Standalone Docker build, MySQL 8.4 LTS, Caddy Go 1.26+ hybrid PQC TLS 1.3 reverse proxy & automated backups.",
            },
            {
              title: "Dedicated Single-Tenant",
              sub: "DEPLOYMENT_MODE=single_tenant",
              detail: "Pin LOCKED_TENANT_ID=<id> to serve one enterprise client directly with zero forks or tenant picker clutter.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-5"
            >
              <div className="flex items-center gap-2 text-teal-400">
                <Server className="h-4 w-4" />
                <span className="text-xs font-semibold uppercase tracking-wide">{item.sub}</span>
              </div>
              <h3 className="mt-2 text-base font-semibold text-white">{item.title}</h3>
              <p className="mt-2 text-sm text-slate-400">{item.detail}</p>
            </div>
          ))}
        </section>

        <section className="mt-20">
          <div className="flex items-end justify-between">
            <div>
              <h2 className="text-2xl font-bold text-white">6 Toggleable Feature Modules</h2>
              <p className="mt-1 text-sm text-slate-400">
                Enforced across 4 isolation gates: Workspace Shell, Proxy CSP, Layout Guard & Server Action DAL.
              </p>
            </div>
            <span className="hidden rounded-full bg-slate-900 px-3 py-1 text-xs text-slate-300 sm:inline-flex">
              {INDUSTRY_PRESETS.length} 1-Click Industry Presets
            </span>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {modules.map((m) => (
              <div
                key={m.title}
                className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 transition hover:border-teal-500/40"
              >
                <m.icon className="h-5 w-5 text-teal-400" />
                <h3 className="mt-3 text-base font-semibold text-white">{m.title}</h3>
                <p className="mt-1.5 text-sm text-slate-400">{m.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20 rounded-2xl border border-teal-500/20 bg-teal-950/20 p-6 lg:p-8">
          <h2 className="text-xl font-bold text-white">Dual-Provider Post-Quantum Cryptography</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              "Hybrid X25519 + ML-KEM-768 DEK wrapping",
              "Hybrid Ed25519 + ML-DSA-65 QR & webhook signatures",
              "SLH-DSA-SHA2-128s hash-based audit anchors",
              "AES-256-GCM AAD tenant:table:record:col binding",
            ].map((line) => (
              <div key={line} className="flex items-start gap-2 text-sm text-teal-100">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
                <span>{line}</span>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
