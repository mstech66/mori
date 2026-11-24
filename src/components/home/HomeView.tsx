"use client";

import React, { useEffect } from "react";
import Nav from "@/components/nav/Nav";
import NotesList from "@/components/noteslist/NotesList";
import TasksView from "@/components/tasks/TasksView";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { ActiveTab, viewActions } from "@/store/View";

interface HomeViewProps {
  initialTab?: ActiveTab;
}

const HomeView: React.FC<HomeViewProps> = ({ initialTab }) => {
  const dispatch = useAppDispatch();
  const activeTab = useAppSelector((state) => state.view.activeTab);

  // Initialize from prop or current pathname on mount
  useEffect(() => {
    if (initialTab) {
      dispatch(viewActions.setActiveTab(initialTab));
      return;
    }

    if (typeof window !== "undefined") {
      const isTasks = window.location.pathname.startsWith("/tasks");
      dispatch(viewActions.setActiveTab(isTasks ? "tasks" : "notes"));
    }
  }, [dispatch, initialTab]);

  // Handle browser back / forward navigation
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window !== "undefined") {
        const isTasks = window.location.pathname.startsWith("/tasks");
        dispatch(viewActions.setActiveTab(isTasks ? "tasks" : "notes"));
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [dispatch]);

  return (
    <main className="min-h-screen flex flex-col w-full">
      <Nav />
      <div className="relative flex-1 w-full">
        {/* Notes view panel */}
        <div
          id="view-notes"
          role="tabpanel"
          aria-labelledby="tab-notes"
          className={`transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            activeTab === "notes"
              ? "opacity-100 translate-y-0 visible"
              : "opacity-0 -translate-y-2 pointer-events-none absolute inset-x-0 top-0 invisible"
          }`}
        >
          <NotesList />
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
      </div>
    </main>
  );
};

export default HomeView;
