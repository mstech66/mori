"use client";

import React, { useCallback, useEffect, useRef } from "react";
import Nav from "@/components/nav/Nav";
import PullToReload from "@/components/nav/PullToReload";
import HomeDashboard from "@/components/home/HomeDashboard";
import NotesList from "@/components/noteslist/NotesList";
import TasksView from "@/components/tasks/TasksView";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { modalActions } from "@/store/Modal";
import { ActiveTab, viewActions } from "@/store/View";
import {
  hasOpenModal,
  isEditableTarget,
  MORI_FOCUS_NOTES_SEARCH_EVENT,
  MORI_NEW_TASK_EVENT,
} from "@/lib/shortcuts";

interface HomeViewProps {
  initialTab?: ActiveTab;
}

function getTabFromPathname(pathname: string): ActiveTab {
  if (pathname.startsWith("/tasks")) return "tasks";
  if (pathname.startsWith("/board") || pathname.startsWith("/notes")) return "board";
  return "home";
}

function getPathForTab(tab: ActiveTab): string {
  if (tab === "tasks") return "/tasks";
  if (tab === "board") return "/board";
  return "/";
}

const HomeView: React.FC<HomeViewProps> = ({ initialTab }) => {
  const dispatch = useAppDispatch();
  const storeActiveTab = useAppSelector((state) => state.view.activeTab);
  const selectedTag = useAppSelector((state) => state.notes.selectedTag) || "All";
  const modalOpen = useAppSelector((state) => state.modal.open);
  const syncedInitialRef = useRef(false);

  const activeTab: ActiveTab = syncedInitialRef.current
    ? storeActiveTab
    : initialTab ?? storeActiveTab;

  const switchTab = useCallback(
    (tab: ActiveTab) => {
      syncedInitialRef.current = true;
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

  // Initialize from prop or current pathname on mount
  useEffect(() => {
    syncedInitialRef.current = true;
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

  // Global keyboard shortcuts: / or Cmd/Ctrl+K (search), N (new note), T (new task)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      if (hasOpenModal(modalOpen)) return;

      const key = e.key.toLowerCase();
      const hasPrimaryModifier = e.metaKey || e.ctrlKey;

      if (hasPrimaryModifier && !e.altKey && !e.shiftKey && key === "k") {
        e.preventDefault();
        switchTab("board");
        window.dispatchEvent(new CustomEvent(MORI_FOCUS_NOTES_SEARCH_EVENT));
        return;
      }

      if (hasPrimaryModifier || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === "/") {
        e.preventDefault();
        switchTab("board");
        window.dispatchEvent(new CustomEvent(MORI_FOCUS_NOTES_SEARCH_EVENT));
        return;
      }

      if (e.shiftKey) return;

      if (key === "n") {
        e.preventDefault();
        switchTab("board");
        const defaultTag =
          selectedTag && selectedTag.toLowerCase() !== "all"
            ? `#${selectedTag.toLowerCase()}`
            : undefined;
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
        return;
      }

      if (key === "t") {
        e.preventDefault();
        switchTab("tasks");
        window.dispatchEvent(new CustomEvent(MORI_NEW_TASK_EVENT));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dispatch, modalOpen, selectedTag, switchTab]);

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

        {/* Board (Notes) view panel */}
        <div
          id="view-board"
          role="tabpanel"
          aria-labelledby="tab-board"
          className={`transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            activeTab === "board"
              ? "opacity-100 translate-y-0 visible"
              : "opacity-0 translate-y-2 pointer-events-none absolute inset-x-0 top-0 invisible"
          }`}
        >
          <NotesList />
        </div>
      </div>
    </main>
  );
};

export default HomeView;
