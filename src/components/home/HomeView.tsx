"use client";

import React, { useCallback, useEffect, useState } from "react";
import Nav from "@/components/nav/Nav";
import PullToReload from "@/components/nav/PullToReload";
import HomeDashboard from "@/components/home/HomeDashboard";
import NotesList from "@/components/noteslist/NotesList";
import TasksView from "@/components/tasks/TasksView";
import CommandPalette from "@/components/command/CommandPalette";
import VoiceCaptureDialog from "@/components/voice/VoiceCaptureDialog";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { modalActions } from "@/store/Modal";
import { ActiveTab, viewActions } from "@/store/View";
import { useMounted } from "@/lib/useMounted";
import { openNoteWithViewTransition } from "@/lib/noteViewTransition";
import {
  hasOpenModal,
  isEditableTarget,
  MORI_FOCUS_HOME_CAPTURE_EVENT,
  MORI_FOCUS_NOTES_SEARCH_EVENT,
  MORI_NEW_TASK_EVENT,
  MORI_VOICE_CAPTURE_EVENT,
} from "@/lib/shortcuts";

interface HomeViewProps {
  initialTab?: ActiveTab;
}

function getTabFromPathname(pathname: string): ActiveTab {
  if (pathname.startsWith("/tasks")) return "tasks";
  if (pathname.startsWith("/board") || pathname.startsWith("/notes")) return "notes";
  return "home";
}

function getPathForTab(tab: ActiveTab): string {
  if (tab === "tasks") return "/tasks";
  if (tab === "notes") return "/notes";
  return "/";
}

const HomeView: React.FC<HomeViewProps> = ({ initialTab }) => {
  const dispatch = useAppDispatch();
  const storeActiveTab = useAppSelector((state) => state.view.activeTab);
  const selectedTag = useAppSelector((state) => state.notes.selectedTag) || "All";
  const modalOpen = useAppSelector((state) => state.modal.open);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const mounted = useMounted();

  const activeTab: ActiveTab = mounted
    ? storeActiveTab
    : initialTab ?? storeActiveTab;

  const switchTab = useCallback(
    (tab: ActiveTab) => {
      if (tab === activeTab) return;
      dispatch(viewActions.setActiveTab(tab));
      if (typeof window !== "undefined") {
        const targetPath = getPathForTab(tab);
        if (window.location.pathname !== targetPath) {
          window.history.pushState({ tab }, "", targetPath);
        }
      }
    },
    [activeTab, dispatch]
  );

  // Initialize from prop or current pathname on mount, and handle deep-link quick capture
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const capture = params.get("capture");
      if (capture === "task" || capture === "note" || capture === "ask") {
        params.delete("capture");
        const nextSearch = params.toString();
        const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
        window.history.replaceState(window.history.state, "", cleanUrl);

        if (capture === "note") {
          dispatch(viewActions.setActiveTab("notes"));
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
          return;
        }

        dispatch(viewActions.setActiveTab("home"));
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent(MORI_FOCUS_HOME_CAPTURE_EVENT, {
              detail: { mode: capture },
            })
          );
        }, 120);
        return;
      }
    }

    if (initialTab) {
      dispatch(viewActions.setActiveTab(initialTab));
      return;
    }

    if (typeof window !== "undefined") {
      dispatch(viewActions.setActiveTab(getTabFromPathname(window.location.pathname)));
    }
  }, [dispatch, initialTab]);

  // Handle browser back / forward navigation
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window !== "undefined") {
        dispatch(viewActions.setActiveTab(getTabFromPathname(window.location.pathname)));
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [dispatch]);

  // Global keyboard shortcuts: Cmd/Ctrl+K (command palette), / (notes search), N (new note), T (new task)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;

      const key = e.key.toLowerCase();
      const hasPrimaryModifier = e.metaKey || e.ctrlKey;

      if (hasPrimaryModifier && !e.altKey && !e.shiftKey && key === "k") {
        if (modalOpen) return;
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (hasOpenModal(modalOpen)) return;

      if (hasPrimaryModifier || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === "/") {
        e.preventDefault();
        if (activeTab === "home") {
          window.dispatchEvent(new CustomEvent(MORI_FOCUS_HOME_CAPTURE_EVENT));
        } else {
          switchTab("notes");
          window.dispatchEvent(new CustomEvent(MORI_FOCUS_NOTES_SEARCH_EVENT));
        }
        return;
      }

      if (e.shiftKey) return;

      if (key === "n") {
        e.preventDefault();
        switchTab("notes");
        const defaultTag =
          selectedTag && selectedTag.toLowerCase() !== "all"
            ? `#${selectedTag.toLowerCase()}`
            : undefined;
        openNoteWithViewTransition(undefined, () => {
          dispatch(
            modalActions.showModal({
              data: {
                title: null,
                content: null,
                color: "#fbe89d",
                type: "text",
                tag: defaultTag,
              },
            })
          );
        });
        return;
      }

      if (key === "t") {
        e.preventDefault();
        switchTab("tasks");
        window.dispatchEvent(new CustomEvent(MORI_NEW_TASK_EVENT));
        return;
      }

      if (key === "v") {
        e.preventDefault();
        setVoiceOpen(true);
      }
    };

    const handleOpenVoice = () => {
      setVoiceOpen(true);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener(MORI_VOICE_CAPTURE_EVENT, handleOpenVoice);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(MORI_VOICE_CAPTURE_EVENT, handleOpenVoice);
    };
  }, [activeTab, dispatch, modalOpen, selectedTag, switchTab]);

  return (
    <main className="min-h-screen flex flex-col w-full">
      <PullToReload />
      <Nav initialTab={initialTab} />
      <div className="relative flex-1 w-full">
        {/* Home view panel */}
        <div
          className={`transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            activeTab === "home"
              ? "opacity-100 translate-y-0 visible"
              : "opacity-0 -translate-y-2 pointer-events-none absolute inset-x-0 top-0 invisible"
          }`}
        >
          <HomeDashboard onNavigateTab={switchTab} />
        </div>

        {/* Tasks view panel */}
        <div
          className={`transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            activeTab === "tasks"
              ? "opacity-100 translate-y-0 visible"
              : "opacity-0 translate-y-2 pointer-events-none absolute inset-x-0 top-0 invisible"
          }`}
        >
          <TasksView />
        </div>

        {/* Notes view panel */}
        <div
          id="view-notes"
          role="tabpanel"
          aria-labelledby="tab-notes"
          className={`transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            activeTab === "notes"
              ? "opacity-100 translate-y-0 visible"
              : "opacity-0 translate-y-2 pointer-events-none absolute inset-x-0 top-0 invisible"
          }`}
        >
          <NotesList />
        </div>
      </div>
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigateTab={switchTab}
      />
      <VoiceCaptureDialog
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
      />
    </main>
  );
};

export default HomeView;
