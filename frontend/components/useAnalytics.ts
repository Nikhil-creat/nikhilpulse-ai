"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Analytics } from "@/lib/types";

export function useAnalytics(every = 15000) {
  const [data, setData] = useState<Analytics | null>(null);
  useEffect(() => {
    const load = () => void api.get<Analytics>("/api/analytics").then(setData).catch(() => {});
    load();
    const id = setInterval(load, every);
    return () => clearInterval(id);
  }, [every]);
  return data;
}
