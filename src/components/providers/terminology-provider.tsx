"use client";

import React, { createContext, useContext } from "react";
import type { TerminologyMap } from "@/db/schema/core";

const TerminologyContext = createContext<TerminologyMap>({});

export function TerminologyProvider({
  terminology,
  children,
}: {
  terminology: TerminologyMap;
  children: React.ReactNode;
}) {
  return (
    <TerminologyContext.Provider value={terminology}>
      {children}
    </TerminologyContext.Provider>
  );
}

export function useTerminology() {
  const dict = useContext(TerminologyContext);
  return {
    dict,
    t: (key: string, fallback: string) => {
      if (!Object.hasOwn(dict, key)) return fallback;
      const value = dict[key];
      return typeof value === "string" && value.trim().length > 0 ? value : fallback;
    },
  };
}
