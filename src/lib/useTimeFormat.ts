"use client";

import { useState } from "react";
import { parseTimeString } from "@/lib/taskSchedule";

/**
 * Tracks 12h/24h display format for a time picker while syncing automatically
 * whenever an external non-empty `value` changes.
 */
export function useTimeFormat(value: string) {
  const [is24h, setIs24h] = useState(() => parseTimeString(value).is24h);
  const [prevValue, setPrevValue] = useState(value);

  if (value !== prevValue) {
    setPrevValue(value);
    if (value) {
      setIs24h(parseTimeString(value).is24h);
    }
  }

  return [is24h, setIs24h] as const;
}
