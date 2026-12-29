"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { SearchInput } from "@/components/ui/ux";

export type PresetSummaryItem = {
  key: string;
  name: string;
  category: string;
  description: string;
  primaryColor: string;
  moduleLabels: string[];
};

export function PresetCatalogBrowser({ presets }: { presets: PresetSummaryItem[] }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(presets.map((p) => p.category))).sort()],
    [presets],
  );

  const q = search.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      presets.filter((p) => {
        if (category !== "All" && p.category !== category) return false;
        if (!q) return true;
        return `${p.name} ${p.category} ${p.description} ${p.moduleLabels.join(" ")}`.toLowerCase().includes(q);
      }),
    [presets, category, q],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={`Search ${presets.length} presets (e.g. Solar, Dal Mill, Jewellery, PG)...`}
          label="Search industry presets"
          className="sm:max-w-sm"
        />
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              aria-pressed={category === cat}
              className={`min-h-9 sm:min-h-8 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                category === cat
                  ? "bg-teal-700 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 py-8 text-center text-sm text-slate-600">
          No matching templates found. Try clearing the search or choosing <strong>All</strong>.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => (
            <Link
              key={p.key}
              href={`/platform-admin/tenants/new?preset=${encodeURIComponent(p.key)}`}
              className="rounded-lg border border-slate-200 p-3.5 transition hover:border-teal-500 hover:bg-teal-50/30"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: p.primaryColor }}
                  aria-hidden="true"
                />
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-teal-700">{p.category}</div>
              <p className="mt-1 text-xs text-slate-500 line-clamp-2">{p.description}</p>
              <div className="mt-2.5 flex flex-wrap gap-1">
                {p.moduleLabels.map((label) => (
                  <span
                    key={label}
                    className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                  >
                    {label}
                  </span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
