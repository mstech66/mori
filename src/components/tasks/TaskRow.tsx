"use client";

import React, { useState } from "react";
import { Add, Close, DeleteOutline, EditOutlined } from "@mui/icons-material";
import { TaskItem } from "@/store/Task";
import { RECURRENCE_LABELS } from "@/lib/dateTime";
import { TaskCheckbox } from "@/components/tasks/TaskCheckbox";
import SwipeableTaskRow from "@/components/tasks/SwipeableTaskRow";
import { ScribbleText } from "@/components/tasks/ScribbleStrike";
import { RepeatLoopIcon } from "@/components/tasks/ModernDateTimePicker";

export interface TaskRowProps {
  task: TaskItem;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleSubtask: (subtaskId: string) => void;
  onAddSubtask: (title: string) => void;
  onDeleteSubtask: (subtaskId: string) => void;
  isOverdue?: boolean;
  isNew?: boolean;
  displayLabel?: string;
}

export const TaskRow: React.FC<TaskRowProps> = ({
  task,
  onToggle,
  onEdit,
  onDelete,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  isOverdue = false,
  isNew = false,
  displayLabel,
}) => {
  const isPastDue = isOverdue && !task.completed;
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
  const [subtaskDraft, setSubtaskDraft] = useState("");

  const handleSubmitInlineSubtask = () => {
    const trimmed = subtaskDraft.trim();
    if (!trimmed) return;
    onAddSubtask(trimmed);
    setSubtaskDraft("");
  };

  return (
    <SwipeableTaskRow
      completed={task.completed}
      onSwipeComplete={onToggle}
      onSwipeDelete={onDelete}
      className="rounded-xl -mx-2.5"
    >
      <div
        className={`group flex flex-col select-none px-2.5 py-1.5 rounded-xl transition-all ${
          isNew && !task.completed ? "animate-mori-task-enter" : ""
        } ${
          isPastDue
            ? "bg-[#c85a32]/[0.05] dark:bg-[#f87171]/[0.08] border border-[#c85a32]/25 dark:border-[#f87171]/30 shadow-xs"
            : "border border-transparent hover:bg-stone-100/50 dark:hover:bg-stone-800/40"
        }`}
      >
        <div className="flex items-center justify-between gap-4 min-w-0">
          {/* Left: Checkbox & Task details */}
          <div className="flex items-center gap-3.5 min-w-0">
            <TaskCheckbox
              checked={task.completed}
              onToggle={onToggle}
              isPastDue={isPastDue}
              title={isPastDue ? "Task is past due - click to complete" : undefined}
            />

            {/* Content & Metadata */}
            <div className="min-w-0 flex flex-col">
              <div className="leading-snug font-content">
                <ScribbleText
                  struck={task.completed}
                  onClick={onToggle}
                  className={`text-[14px] leading-snug cursor-pointer ${
                    task.completed
                      ? "text-stone-400 dark:text-stone-500 font-medium"
                      : isPastDue
                      ? "text-stone-900 dark:text-stone-100 font-semibold"
                      : "text-stone-900 dark:text-stone-100 font-medium"
                  }`}
                >
                  {task.title}
                </ScribbleText>
              </div>

              {/* Tags & Note Source */}
              {((task.tags && task.tags.length > 0) || task.sourceNote) && (
                <div className="flex flex-wrap items-center gap-2 mt-1 text-[12px] text-stone-500 dark:text-stone-400 leading-none">
                  {task.tags && task.tags.length > 0 && (
                    <span className="flex items-center gap-1.5 font-normal">
                      {task.tags
                        .map((t) => (t.startsWith("#") ? t : `#${t}`))
                        .join(" ")}
                    </span>
                  )}
                  {task.sourceNote && (
                    <span className="font-normal">
                      from{" "}
                      <span className="font-medium text-stone-600 dark:text-stone-300 hover:underline cursor-pointer">
                        {task.sourceNote}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: Quick Action Buttons & Due display / timestamp */}
          <div className="shrink-0 flex items-center gap-2">
            <div
              className="flex items-center gap-0.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={onEdit}
                title="Edit task"
                aria-label="Edit task"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-800 dark:text-stone-500 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                <EditOutlined className="!text-[15px]" />
              </button>
              <button
                type="button"
                onClick={onDelete}
                title="Delete task"
                aria-label="Delete task"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-stone-400 hover:text-red-600 dark:text-stone-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <DeleteOutline className="!text-[16px]" />
              </button>
            </div>

            {task.recurrence && (
              <span
                title={`Repeats ${RECURRENCE_LABELS[task.recurrence].toLowerCase()}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-900/[0.05] dark:bg-white/[0.08] text-stone-500 dark:text-stone-400 text-[11px] font-medium"
              >
                <RepeatLoopIcon className="w-3 h-3" />
                <span>{RECURRENCE_LABELS[task.recurrence]}</span>
              </span>
            )}
            {isPastDue ? (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#c85a32]/10 dark:bg-[#f87171]/15 text-[#c85a32] dark:text-[#f87171] text-[11.5px] font-semibold border border-[#c85a32]/25 dark:border-[#f87171]/30"
                title="Task time has passed"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#c85a32] dark:bg-[#f87171] animate-pulse shrink-0" />
                <span>{task.dueDisplay}</span>
              </span>
            ) : (
              <span className="text-[12px] font-medium text-stone-500 dark:text-stone-400">
                {displayLabel ?? task.dueDisplay}
              </span>
            )}
          </div>
        </div>

        {/* Connected Tree Subtasks */}
        {subtasks.length > 0 && (
          <div className="ml-[10px] pl-5 pr-1 mt-2 mb-0.5 border-l border-stone-200/90 dark:border-stone-800 flex flex-col gap-1.5">
            {subtasks.map((sub) => (
              <div
                key={sub.id}
                className="group/sub flex items-center gap-2.5 py-0.5 min-w-0"
              >
                <TaskCheckbox
                  checked={sub.completed}
                  size="sm"
                  onToggle={() => onToggleSubtask(sub.id)}
                  ariaLabel={
                    sub.completed ? "Mark subtask incomplete" : "Mark subtask complete"
                  }
                />
                <div className="flex-1 min-w-0 leading-snug font-content">
                  <ScribbleText
                    struck={sub.completed}
                    onClick={() => onToggleSubtask(sub.id)}
                    className={`text-[13px] leading-snug cursor-pointer ${
                      sub.completed
                        ? "text-stone-400 dark:text-stone-500 font-normal"
                        : "text-stone-700 dark:text-stone-300 font-normal"
                    }`}
                  >
                    {sub.title}
                  </ScribbleText>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteSubtask(sub.id)}
                  aria-label="Delete subtask"
                  className="opacity-100 sm:opacity-0 sm:group-hover/sub:opacity-100 w-5 h-5 rounded-full flex items-center justify-center text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-all cursor-pointer shrink-0"
                >
                  <Close className="!text-[13px]" />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-2 pt-0.5 min-w-0 opacity-65 hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <Add className="!text-[14px] text-stone-400 shrink-0" />
              <input
                type="text"
                value={subtaskDraft}
                onChange={(e) => setSubtaskDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSubmitInlineSubtask();
                  }
                }}
                placeholder="Add subtask..."
                className="flex-1 min-w-0 bg-transparent text-base sm:text-[12.5px] text-stone-700 dark:text-stone-300 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
              />
              {subtaskDraft.trim() && (
                <button
                  type="button"
                  onClick={handleSubmitInlineSubtask}
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-stone-200/80 dark:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer shrink-0"
                >
                  Add
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </SwipeableTaskRow>
  );
};
