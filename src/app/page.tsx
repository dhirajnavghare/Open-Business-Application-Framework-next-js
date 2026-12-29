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
  ShieldCheck,
  Sparkles,
  Truck,
} from "lucide-react";
import { INDUSTRY_PRESETS } from "@/core/config/presets";

export default function HomePage() {
  const modules = [
    {
      icon: ReceiptIndianRupee,
      title: "Billing & Mandi Patti",
      desc: "Create GST or non-GST bills in seconds, print A4/A5/80mm receipts, track payments, and attach a scannable authenticity QR code.",
    },
    {
      icon: Boxes,
      title: "Stock & Godown Tracking",
      desc: "Track items across godowns with batch and expiry alerts, upload item lists via CSV, and auto-deduct stock when bills are finalized.",
    },
    {
      icon: LayoutGrid,
      title: "Seats, Rooms & Plot Map",
      desc: "Visually see what is open, on hold, or booked—ideal for study halls, PG hostels, and land layouts—with zero double bookings.",
    },
    {
      icon: Truck,
      title: "Transport & LR / Bilty",
      desc: "Book 3-copy LRs, manage loading manifests, reconcile To-Pay cash, log trip expenses even offline, and confirm deliveries easily.",
    },
    {
      icon: MessageCircleMore,
      title: "WhatsApp Payment Reminders",
      desc: "See who owes what by overdue age and send polite English, Marathi, or Hindi reminders with one-tap payment links.",
    },
    {
      icon: Globe,
      title: "Customer Self-Service Portal",
      desc: "Give your buyers, brands, or brokers a clean portal to view only their bills, stock, bookings, or shipment status.",
    },
  ];

  const steps = [
    {
      num: "1",
      title: "Choose your business type",
      desc: "Start with a simple Billing app, a full C&F Godown portal, Transport desk, Study Hall, or Mandi setup.",
    },
    {
      num: "2",
      title: "Turn on only what you need",
      desc: "No confusing clutter from unused features. Turn extra tools on anytime without losing saved records.",
    },
    {
      num: "3",
      title: "Run daily work smoothly",
      desc: "Create bills, print receipts, check stock, and share updates comfortably from any phone, tablet, or computer.",
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white shadow-xs">
              OB
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-slate-900">
                <span className="sm:hidden">OBAF</span>
                <span className="hidden sm:inline">Open Business Application Framework (OBAF)</span>
              </div>
              <div className="text-[11px] text-slate-600">Business Workspace Platform</div>
            </div>
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/platform-admin"
              className="hidden rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 sm:inline-block"
            >
              Admin
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
            >
              Sign In <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
        <section className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3.5 py-1 text-xs font-semibold text-teal-900">
            <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Simple to use • Mobile-ready • Strongly protected
          </div>
          <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-950 sm:text-5xl leading-tight">
            One calm workspace for your entire business
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-700 sm:text-lg">
            Manage billing, stock, seat or plot bookings, transport LRs, payment reminders, and
            customer portals in one place—showing only the tools your business actually uses.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              href="/login"
              className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-teal-700 px-6 py-3 text-base font-semibold text-white shadow-sm hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
            >
              Sign In to Your Workspace <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/platform-admin/tenants/new"
              className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-base font-medium text-slate-800 hover:bg-slate-100"
            >
              <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" /> Platform Admin: Provision Tenant
            </Link>
          </div>
          <p className="mt-3 text-sm text-slate-600">
            Have an account from your business owner or admin? Click <strong>Sign In</strong> above.
          </p>
        </section>

        <section className="mt-14" aria-labelledby="how-it-works">
          <h2 id="how-it-works" className="text-xl font-bold text-slate-900">
            How it works in 3 simple steps
          </h2>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {steps.map((step) => (
              <div
                key={step.num}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white">
                  {step.num}
                </div>
                <h3 className="mt-3 text-base font-semibold text-slate-900">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{step.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-14" aria-labelledby="modules-heading">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="modules-heading" className="text-xl font-bold text-slate-900">
                Everything you can turn on
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Use one module or combine several—every team sees only what they need.
              </p>
            </div>
            <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700">
              {INDUSTRY_PRESETS.length} ready-made business templates
            </span>
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {modules.map((m) => (
              <div
                key={m.title}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-teal-300"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <m.icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="mt-3 text-base font-semibold text-slate-900">{m.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{m.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-14 rounded-2xl border border-teal-200 bg-teal-50/70 p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-teal-700 shadow-xs">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-teal-950">
                  Built-in privacy & bill authenticity
                </h2>
                <p className="mt-1 text-sm text-teal-900">
                  Sensitive tax IDs and contact details stay encrypted per business. Every finalized
                  bill and LR includes a QR code customers can scan to check it is genuine.
                </p>
              </div>
            </div>
            <Link
              href="/platform-admin/security"
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-4 py-2 text-sm font-medium text-teal-900 hover:bg-teal-100/50"
            >
              Security Details <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <details className="mt-10 rounded-xl border border-slate-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-semibold text-slate-800">
            For IT teams & developers: technical summary
          </summary>
          <div className="mt-4 grid gap-3 text-sm text-slate-700 sm:grid-cols-2">
            {[
              "Next.js 16.5 App Router + Drizzle ORM + MariaDB 10.11 / MySQL 8.4",
              "Runs on shared hosting (zero Redis, zero Chromium) or Docker VPS",
              "Dual-provider NIST FIPS 203/204/205 post-quantum cryptography",
              "Pure-JS PDF engine + native browser print with Devanagari fonts",
              "Safe RFC-4180 CSV import & tamper-evident SHA3-256 audit chain",
              "AGPL-3.0 open-source license (@obaf/*) with single-tenant lock mode",
            ].map((line) => (
              <div key={line} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                <span>{line}</span>
              </div>
            ))}
          </div>
        </details>
      </main>
    </div>
  );
}
