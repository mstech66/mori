"use client";

import React from "react";
import {
  CheckBoxOutlined,
  Code,
  FlightTakeoffRounded,
  TableChartOutlined,
} from "@mui/icons-material";

export type SlashCommandId = "checklist" | "code" | "table" | "flight";

export interface SlashCommandItem {
  id: SlashCommandId;
  label: string;
  description: string;
  keywords: string[];
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: "checklist",
    label: "Checklist",
    description: "Track items with checkboxes",
    keywords: ["checklist", "todo", "task", "list", "check"],
  },
  {
    id: "code",
    label: "Code",
    description: "Capture a code snippet",
    keywords: ["code", "snippet", "fence", "pre"],
  },
  {
    id: "table",
    label: "Table",
    description: "Insert a 2×2 table",
    keywords: ["table", "grid", "rows", "columns"],
  },
  {
    id: "flight",
    label: "Flight",
    description: "Add a boarding-pass card",
    keywords: ["flight", "plane", "travel", "trip", "boarding", "airport", "ticket"],
  },
];

export function filterSlashCommands(query: string): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (cmd) =>
      cmd.label.toLowerCase().includes(q) ||
      cmd.keywords.some((kw) => kw.includes(q))
  );
}

interface SlashCommandMenuProps {
  menuRef: React.RefObject<HTMLDivElement>;
  commands: SlashCommandItem[];
  selectedIndex: number;
  top: number;
  left: number;
  isDark: boolean;
  onHoverIndex: (index: number) => void;
  onSelect: (commandId: SlashCommandId) => void;
}

/**
 * Floating slash-command palette for inserting rich blocks into a note.
 */
export function SlashCommandMenu({
  menuRef,
  commands,
  selectedIndex,
  top,
  left,
  isDark,
  onHoverIndex,
  onSelect,
}: SlashCommandMenuProps) {
  if (commands.length === 0) return null;

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Insert block"
      style={{ top, left }}
      className={`fixed z-[1600] w-60 p-1.5 rounded-2xl overflow-hidden border shadow-xl backdrop-blur-md ${
        isDark
          ? "bg-stone-900/95 border-white/15 text-white"
          : "bg-white/95 border-stone-900/10 text-stone-900 dark:bg-stone-900/95 dark:border-white/15 dark:text-stone-100"
      }`}
    >
      <div
        className={`px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider ${
          isDark ? "text-white/45" : "text-stone-400 dark:text-stone-500"
        }`}
      >
        Insert block
      </div>
      {commands.map((cmd, idx) => {
        const isSelected = idx === selectedIndex;
        const Icon =
          cmd.id === "checklist"
            ? CheckBoxOutlined
            : cmd.id === "code"
            ? Code
            : cmd.id === "flight"
            ? FlightTakeoffRounded
            : TableChartOutlined;
        return (
          <button
            key={cmd.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            onMouseEnter={() => onHoverIndex(idx)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(cmd.id);
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
              isSelected
                ? isDark
                  ? "bg-white/15 text-white"
                  : "bg-stone-900/[0.07] text-stone-900 dark:bg-white/15 dark:text-white"
                : isDark
                ? "text-white/85 hover:bg-white/10"
                : "text-stone-800 hover:bg-stone-900/[0.05] dark:text-stone-200 dark:hover:bg-white/10"
            }`}
          >
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                isDark
                  ? "bg-white/10 text-white"
                  : "bg-stone-900/[0.06] text-stone-700 dark:bg-white/10 dark:text-stone-200"
              }`}
            >
              <Icon className="!text-[16px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-semibold leading-tight">
                {cmd.label}
              </div>
              <div
                className={`text-[11px] leading-tight mt-0.5 truncate ${
                  isDark ? "text-white/55" : "text-stone-500 dark:text-stone-400"
                }`}
              >
                {cmd.description}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
