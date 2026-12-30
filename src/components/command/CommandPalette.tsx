"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@mui/material";
import {
  AddRounded,
  CheckCircleOutlineRounded,
  DarkModeOutlined,
  HomeOutlined,
  KeyboardArrowDownRounded,
  KeyboardArrowUpRounded,
  KeyboardCommandKeyRounded,
  KeyboardReturnRounded,
  KeyboardVoiceRounded,
  LightModeOutlined,
  SearchRounded,
  StickyNote2Outlined,
  TaskAltRounded,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { getNoteImages, NoteItem } from "@/store/Note";
import { modalActions } from "@/store/Modal";
import { taskActions } from "@/store/Task";
import { themeActions } from "@/store/Theme";
import { ActiveTab } from "@/store/View";
import {
  getEffectiveTaskSection,
  isTaskCompletedBeforeToday,
  RECURRENCE_LABELS,
} from "@/lib/dateTime";
import { triggerHaptic } from "@/lib/haptics";
import {
  MORI_FOCUS_HOME_CAPTURE_EVENT,
  MORI_NEW_TASK_EVENT,
  MORI_VOICE_CAPTURE_EVENT,
} from "@/lib/shortcuts";
import { stripScrapbookBlock } from "@/lib/scrapbookLayout";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigateTab: (tab: ActiveTab) => void;
}

interface PaletteItem {
  id: string;
  group: "Actions" | "Tasks" | "Notes";
  title: string;
  subtitle?: string;
  shortcut?: string;
  colorDot?: string;
  completed?: boolean;
  icon?: React.ReactNode;
  onSelect: () => void;
}

function stripNoteHtml(raw?: string | null): string {
  if (!raw) return "";
  return stripScrapbookBlock(raw)
    .replace(/<(?:br|\/div|\/p|\/li)\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigateTab,
}) => {
  const dispatch = useAppDispatch();
  const notes = useAppSelector((state) => state.notes.notes);
  const tasks = useAppSelector((state) => state.tasks.tasks);
  const isDarkMode = useAppSelector((state) => state.theme.isDarkMode);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleClose = () => {
    setQuery("");
    setActiveIndex(0);
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => clearTimeout(timer);
  }, [open]);

  const overdueTaskIds = useMemo(() => {
    const now = new Date();
    return tasks
      .filter(
        (t) =>
          !t.completed &&
          !isTaskCompletedBeforeToday(t, now) &&
          getEffectiveTaskSection(t, now) === "overdue"
      )
      .map((t) => t.id);
  }, [tasks]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const result: PaletteItem[] = [];

    const openNewNote = () => {
      dispatch(
        modalActions.showModal({
          data: {
            title: null,
            content: null,
            color: "#fbe89d",
            type: "text",
          },
        })
      );
    };

    const actionsList: PaletteItem[] = [
      {
        id: "action-voice-capture",
        group: "Actions",
        title: "Voice capture (speak to create note or tasks)",
        shortcut: "V",
        icon: <KeyboardVoiceRounded className="!text-[17px]" />,
        onSelect: () => {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent(MORI_VOICE_CAPTURE_EVENT));
          }, 40);
        },
      },
      {
        id: "action-quick-capture",
        group: "Actions",
        title: "Quick capture or ask AI",
        shortcut: "/",
        icon: <AddRounded className="!text-[17px]" />,
        onSelect: () => {
          onNavigateTab("home");
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent(MORI_FOCUS_HOME_CAPTURE_EVENT));
          }, 40);
        },
      },
      {
        id: "action-new-note",
        group: "Actions",
        title: "New note",
        shortcut: "N",
        icon: <AddRounded className="!text-[17px]" />,
        onSelect: () => {
          onNavigateTab("notes");
          openNewNote();
        },
      },
      {
        id: "action-new-task",
        group: "Actions",
        title: "New task",
        shortcut: "T",
        icon: <TaskAltRounded className="!text-[16px]" />,
        onSelect: () => {
          onNavigateTab("tasks");
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent(MORI_NEW_TASK_EVENT));
          }, 40);
        },
      },
      ...(overdueTaskIds.length > 0
        ? [
            {
              id: "action-move-overdue",
              group: "Actions" as const,
              title: `Move ${overdueTaskIds.length} overdue ${
                overdueTaskIds.length === 1 ? "task" : "tasks"
              } to Today`,
              icon: <CheckCircleOutlineRounded className="!text-[16px]" />,
              onSelect: () => {
                dispatch(taskActions.rescheduleTasksToToday(overdueTaskIds));
                onNavigateTab("tasks");
              },
            },
          ]
        : []),
      {
        id: "action-go-home",
        group: "Actions",
        title: "Go to Home",
        icon: <HomeOutlined className="!text-[16px]" />,
        onSelect: () => onNavigateTab("home"),
      },
      {
        id: "action-go-tasks",
        group: "Actions",
        title: "Go to Tasks",
        icon: <CheckCircleOutlineRounded className="!text-[16px]" />,
        onSelect: () => onNavigateTab("tasks"),
      },
      {
        id: "action-go-notes",
        group: "Actions",
        title: "Go to Notes",
        icon: <StickyNote2Outlined className="!text-[16px]" />,
        onSelect: () => onNavigateTab("notes"),
      },
      {
        id: "action-toggle-theme",
        group: "Actions",
        title: isDarkMode ? "Switch to Light mode" : "Switch to Dark mode",
        icon: isDarkMode ? (
          <LightModeOutlined className="!text-[16px]" />
        ) : (
          <DarkModeOutlined className="!text-[16px]" />
        ),
        onSelect: () => {
          dispatch(themeActions.setThemeMode(isDarkMode ? "light" : "dark"));
        },
      },
    ];

    const matchingActions = q
      ? actionsList.filter((a) => a.title.toLowerCase().includes(q))
      : actionsList.slice(0, overdueTaskIds.length > 0 ? 4 : 3);

    result.push(...matchingActions);

    // Tasks
    const matchingTasks = tasks
      .filter((t) => {
        if (!q) return !t.completed;
        const haystack = `${t.title} ${(t.tags ?? []).join(" ")} ${t.dueDisplay}`.toLowerCase();
        return haystack.includes(q);
      })
      .slice(0, q ? 6 : 4);

    for (const task of matchingTasks) {
      const metaParts = [task.dueDisplay];
      if (task.recurrence) metaParts.push(`↻ ${RECURRENCE_LABELS[task.recurrence]}`);
      if (task.tags?.length) metaParts.push(task.tags.join(" "));
      result.push({
        id: `task-${task.id}`,
        group: "Tasks",
        title: task.title,
        subtitle: metaParts.filter(Boolean).join(" · "),
        completed: task.completed,
        icon: <CheckCircleOutlineRounded className="!text-[16px]" />,
        onSelect: () => {
          onNavigateTab("tasks");
        },
      });
    }

    // Notes
    const matchingNotes = notes
      .filter((n) => {
        if (!q) return true;
        const plain = stripNoteHtml(n.content);
        const haystack = `${n.title || ""} ${plain} ${n.tag || ""}`.toLowerCase();
        return haystack.includes(q);
      })
      .slice(0, q ? 6 : 4);

    const openExistingNote = (note: NoteItem) => {
      const imgs = getNoteImages(note);
      dispatch(
        modalActions.showModal({
          data: {
            id: note.id,
            title: note.title,
            content: note.content,
            color: note.color || (imgs.length > 0 ? "#d4a373" : "#fbe89d"),
            type: note.type || (imgs.length > 0 ? "photo" : "text"),
            photoHeight: note.photoHeight,
            imageUrl: imgs[0] || null,
            images: imgs,
            date: note.date,
            time: note.time,
            tag: note.tag,
            pinned: note.pinned,
            createdAt: note.createdAt,
            updatedAt: note.updatedAt,
          },
        })
      );
    };

    for (const note of matchingNotes) {
      const plain = stripNoteHtml(note.content);
      const displayTitle =
        note.title?.trim() || plain.slice(0, 60) || "Untitled note";
      const subtitleParts: string[] = [];
      if (note.title?.trim() && plain) {
        subtitleParts.push(plain.slice(0, 65));
      }
      if (note.tag) subtitleParts.push(note.tag);

      result.push({
        id: `note-${note.id}`,
        group: "Notes",
        title: displayTitle,
        subtitle: subtitleParts.join(" · ") || note.date || undefined,
        colorDot: note.color || "#fbe89d",
        onSelect: () => openExistingNote(note),
      });
    }

    return result;
  }, [query, tasks, notes, isDarkMode, overdueTaskIds, dispatch, onNavigateTab]);

  const safeActiveIndex =
    items.length === 0 ? -1 : Math.min(activeIndex, items.length - 1);

  useEffect(() => {
    if (safeActiveIndex < 0) return;
    itemRefs.current[safeActiveIndex]?.scrollIntoView({ block: "nearest" });
  }, [safeActiveIndex]);

  const handleSelectItem = (item: PaletteItem) => {
    triggerHaptic("light");
    handleClose();
    item.onSelect();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = items[safeActiveIndex];
      if (target) handleSelectItem(target);
    } else if (e.key === "Escape") {
      e.preventDefault();
      handleClose();
    }
  };

  let lastGroup: string | null = null;

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      TransitionComponent={DialogTransition}
      transitionDuration={{ enter: 200, exit: 150 }}
      fullWidth
      maxWidth="sm"
      sx={{
        "& .MuiDialog-container": {
          alignItems: "flex-start",
          paddingTop: { xs: "8vh", sm: "13vh" },
        },
      }}
      PaperProps={{
        elevation: 0,
        className:
          "!m-3 sm:!m-4 !rounded-[24px] !p-0 !bg-white/95 dark:!bg-stone-900/95 !bg-none backdrop-blur-2xl backdrop-saturate-150 !border !border-stone-200/90 dark:!border-white/15 shadow-[0_24px_72px_rgba(24,24,27,0.22)] dark:shadow-[0_28px_80px_rgba(0,0,0,0.7)] !w-[calc(100%-24px)] sm:!w-full max-w-[560px] !overflow-hidden select-none",
      }}
    >
      {/* Search Header */}
      <div className="flex items-center gap-3 px-4 sm:px-5 h-13 sm:h-14 border-b border-stone-200/70 dark:border-white/[0.08]">
        <SearchRounded className="!text-[20px] text-stone-400 dark:text-stone-500 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search notes, tasks, or run an action..."
          className="flex-1 min-w-0 bg-transparent text-[15px] font-content text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
        />
        <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium text-stone-400 dark:text-stone-500 border border-stone-200/80 dark:border-white/[0.08] bg-stone-100/70 dark:bg-white/[0.04]">
          Esc
        </kbd>
      </div>

      {/* Results List */}
      <div className="max-h-[56vh] overflow-y-auto px-2 py-2">
        {items.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-[13px] font-medium text-stone-500 dark:text-stone-400">
              No matching notes, tasks, or actions
            </p>
          </div>
        ) : (
          items.map((item, idx) => {
            const showGroupHeader = item.group !== lastGroup;
            lastGroup = item.group;
            const isHighlighted = idx === safeActiveIndex;

            return (
              <React.Fragment key={item.id}>
                {showGroupHeader && (
                  <div className="px-3 pt-2.5 pb-1 text-[10.5px] font-bold tracking-wider uppercase text-stone-400 dark:text-stone-500">
                    {item.group}
                  </div>
                )}
                <button
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelectItem(item)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    isHighlighted
                      ? "bg-stone-900/[0.07] dark:bg-white/[0.1]"
                      : "hover:bg-stone-900/[0.04] dark:hover:bg-white/[0.06]"
                  }`}
                >
                  {item.colorDot ? (
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: item.colorDot }}
                      className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/20 shrink-0"
                    />
                  ) : (
                    <span className="text-stone-500 dark:text-stone-400 flex items-center justify-center shrink-0">
                      {item.icon}
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[13.5px] font-medium leading-snug truncate ${
                        item.completed
                          ? "line-through text-stone-400 dark:text-stone-500"
                          : "text-stone-900 dark:text-stone-100"
                      }`}
                    >
                      {item.title}
                    </p>
                    {item.subtitle && (
                      <p className="text-[11.5px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                        {item.subtitle}
                      </p>
                    )}
                  </div>

                  {item.shortcut && (
                    <kbd className="hidden sm:inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md text-[11px] font-medium text-stone-400 dark:text-stone-500 border border-stone-200/80 dark:border-white/[0.08] bg-stone-100/70 dark:bg-white/[0.04] shrink-0">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              </React.Fragment>
            );
          })
        )}
      </div>

      {/* Subtle Keyboard Footer */}
      <div className="hidden sm:flex items-center justify-between px-6 pt-2.5 pb-3 border-t border-stone-200/60 dark:border-white/[0.06] bg-stone-50/60 dark:bg-white/[0.02] text-[11.5px] font-medium text-stone-500 dark:text-stone-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1">
              <kbd className="inline-flex items-center justify-center w-6 h-6 rounded-full border border-stone-200/90 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] text-stone-600 dark:text-stone-300 shadow-[0_1px_0_rgba(0,0,0,0.04)]">
                <KeyboardArrowUpRounded className="!text-[15px]" />
              </kbd>
              <kbd className="inline-flex items-center justify-center w-6 h-6 rounded-full border border-stone-200/90 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] text-stone-600 dark:text-stone-300 shadow-[0_1px_0_rgba(0,0,0,0.04)]">
                <KeyboardArrowDownRounded className="!text-[15px]" />
              </kbd>
            </span>
            <span>Navigate</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="inline-flex items-center justify-center w-6 h-6 rounded-full border border-stone-200/90 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] text-stone-600 dark:text-stone-300 shadow-[0_1px_0_rgba(0,0,0,0.04)]">
              <KeyboardReturnRounded className="!text-[13px]" />
            </kbd>
            <span>Select</span>
          </span>
        </div>
        <div className="inline-flex items-center gap-1.5 font-sans">
          <kbd className="inline-flex items-center justify-center gap-1 h-6 px-2.5 rounded-full border border-stone-200/90 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] font-sans text-[11px] font-medium text-stone-600 dark:text-stone-300 shadow-[0_1px_0_rgba(0,0,0,0.04)]">
            <KeyboardCommandKeyRounded className="!text-[12px]" />
            <span>K</span>
          </kbd>
          <span className="text-stone-300 dark:text-stone-600">/</span>
          <kbd className="inline-flex items-center justify-center h-6 px-2.5 rounded-full border border-stone-200/90 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] font-sans text-[11px] font-medium text-stone-600 dark:text-stone-300 shadow-[0_1px_0_rgba(0,0,0,0.04)]">
            Ctrl K
          </kbd>
        </div>
      </div>
    </Dialog>
  );
};

export default CommandPalette;
