import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { getNextRecurrenceSchedule, TaskRecurrence } from "@/lib/dateTime";

export type { TaskRecurrence };
export type TaskSection = "overdue" | "today" | "this_week" | "later";

export interface SubtaskItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
  section: TaskSection;
  tags: string[];
  subtasks?: SubtaskItem[];
  sourceNote?: string;
  dueDisplay: string;
  recurrence?: TaskRecurrence | null;
  completedAt?: string | null;
  createdAt?: number;
  updatedAt?: number;
}

export interface SuggestedTodo {
  id: string;
  title: string;
  sourceNote: string;
  tags?: string[];
}

export interface WeekDay {
  day: string;
  date: number;
  dueCount: number | null;
}

export interface TaskState {
  tasks: TaskItem[];
  selectedDate: number;
  suggestedTodos: SuggestedTodo[];
  suggestedNoteTitle: string;
}

export function generateCurrentWeekDays(): WeekDay[] {
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0 = Sunday, 1 = Monday, ...
  const distanceToMonday = (dayOfWeek + 6) % 7;
  const monday = new Date(now);
  monday.setDate(now.getDate() - distanceToMonday);

  const days: WeekDay[] = [];
  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push({
      day: dayNames[i],
      date: d.getDate(),
      dueCount: null,
    });
  }
  return days;
}

const isSampleTaskId = (id: string) =>
  id.startsWith("task-overdue-") ||
  id.startsWith("task-today-") ||
  id.startsWith("task-week-") ||
  id.startsWith("task-later-") ||
  id.startsWith("sugg-");

const initialState: TaskState = {
  tasks: [],
  selectedDate: new Date().getDate(),
  suggestedTodos: [],
  suggestedNoteTitle: "",
};

const taskSlice = createSlice({
  name: "tasks",
  initialState,
  reducers: {
    toggleTask(state, action: PayloadAction<string>) {
      const task = state.tasks.find((t) => t.id === action.payload);
      if (task) {
        const now = Date.now();
        const willComplete = !task.completed;
        task.completed = willComplete;
        task.completedAt = willComplete ? new Date(now).toISOString() : null;
        task.updatedAt = now;

        if (willComplete && task.recurrence) {
          const nextSchedule = getNextRecurrenceSchedule(
            task.recurrence,
            task.dueDisplay,
            new Date(now)
          );
          const alreadyScheduled = state.tasks.some(
            (other) =>
              !other.completed &&
              other.id !== task.id &&
              other.title.trim().toLowerCase() === task.title.trim().toLowerCase() &&
              other.recurrence === task.recurrence &&
              other.dueDisplay === nextSchedule.dueDisplay
          );
          if (!alreadyScheduled) {
            state.tasks.push({
              id: `task-${now + 1}-${Math.random().toString(36).substring(2, 7)}`,
              title: task.title,
              completed: false,
              section: nextSchedule.section,
              tags: [...(task.tags ?? [])],
              subtasks: (task.subtasks ?? []).map((sub, idx) => ({
                id: `sub-${now}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
                title: sub.title,
                completed: false,
              })),
              sourceNote: task.sourceNote,
              dueDisplay: nextSchedule.dueDisplay,
              recurrence: task.recurrence,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
      }
    },
    addTask(
      state,
      action: PayloadAction<{
        title: string;
        section?: TaskSection;
        tags?: string[];
        subtasks?: SubtaskItem[];
        sourceNote?: string;
        dueDisplay?: string;
        recurrence?: TaskRecurrence | null;
      }>
    ) {
      const {
        title,
        section = "today",
        tags = [],
        subtasks = [],
        sourceNote,
        dueDisplay = "Today",
        recurrence = null,
      } = action.payload;

      const now = Date.now();
      const newTask: TaskItem = {
        id: `task-${now}-${Math.random().toString(36).substring(2, 7)}`,
        title: title.trim(),
        completed: false,
        section,
        tags,
        subtasks,
        sourceNote,
        dueDisplay,
        recurrence: recurrence || null,
        createdAt: now,
        updatedAt: now,
      };

      state.tasks.push(newTask);
    },
    deleteTask(state, action: PayloadAction<string | { id: string }>) {
      const targetId =
        typeof action.payload === "string" ? action.payload : action.payload.id;
      state.tasks = state.tasks.filter((t) => t.id !== targetId);
    },
    restoreTask(
      state,
      action: PayloadAction<{ task: TaskItem; index?: number }>
    ) {
      const { task, index } = action.payload;
      if (state.tasks.some((t) => t.id === task.id)) return;
      const restored: TaskItem = {
        ...task,
        updatedAt: Date.now(),
      };
      if (typeof index === "number" && index >= 0 && index <= state.tasks.length) {
        state.tasks.splice(index, 0, restored);
      } else {
        state.tasks.push(restored);
      }
    },
    updateTask(
      state,
      action: PayloadAction<{
        id: string;
        title?: string;
        section?: TaskSection;
        tags?: string[];
        subtasks?: SubtaskItem[];
        dueDisplay?: string;
        recurrence?: TaskRecurrence | null;
      }>
    ) {
      const task = state.tasks.find((t) => t.id === action.payload.id);
      if (task) {
        if (action.payload.title !== undefined) task.title = action.payload.title.trim();
        if (action.payload.section !== undefined) task.section = action.payload.section;
        if (action.payload.tags !== undefined) task.tags = action.payload.tags;
        if (action.payload.subtasks !== undefined) task.subtasks = action.payload.subtasks;
        if (action.payload.dueDisplay !== undefined) task.dueDisplay = action.payload.dueDisplay;
        if (action.payload.recurrence !== undefined) {
          task.recurrence = action.payload.recurrence || null;
        }
        task.updatedAt = Date.now();
      }
    },
    toggleSubtask(
      state,
      action: PayloadAction<{ taskId: string; subtaskId: string }>
    ) {
      const task = state.tasks.find((t) => t.id === action.payload.taskId);
      if (task && Array.isArray(task.subtasks)) {
        const sub = task.subtasks.find((s) => s.id === action.payload.subtaskId);
        if (sub) {
          sub.completed = !sub.completed;
          task.updatedAt = Date.now();
        }
      }
    },
    addSubtask(
      state,
      action: PayloadAction<{ taskId: string; title: string }>
    ) {
      const trimmed = action.payload.title.trim();
      if (!trimmed) return;
      const task = state.tasks.find((t) => t.id === action.payload.taskId);
      if (task) {
        if (!Array.isArray(task.subtasks)) {
          task.subtasks = [];
        }
        task.subtasks.push({
          id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          title: trimmed,
          completed: false,
        });
        task.updatedAt = Date.now();
      }
    },
    deleteSubtask(
      state,
      action: PayloadAction<{ taskId: string; subtaskId: string }>
    ) {
      const task = state.tasks.find((t) => t.id === action.payload.taskId);
      if (task && Array.isArray(task.subtasks)) {
        task.subtasks = task.subtasks.filter(
          (s) => s.id !== action.payload.subtaskId
        );
        task.updatedAt = Date.now();
      }
    },
    setSelectedDate(state, action: PayloadAction<number>) {
      state.selectedDate = action.payload;
    },
    rescheduleTasksToToday(state, action: PayloadAction<string[]>) {
      const idSet = new Set(action.payload);
      if (idSet.size === 0) return;
      const now = Date.now();
      for (const task of state.tasks) {
        if (idSet.has(task.id) && !task.completed) {
          task.section = "today";
          task.dueDisplay = "Today";
          task.updatedAt = now;
        }
      }
    },
    acceptSuggestion(state, action: PayloadAction<string>) {
      const index = state.suggestedTodos.findIndex((s) => s.id === action.payload);
      if (index !== -1) {
        const sugg = state.suggestedTodos[index];
        state.suggestedTodos.splice(index, 1);

        const now = Date.now();
        state.tasks.push({
          id: `task-${now}-${Math.random().toString(36).substring(2, 7)}`,
          title: sugg.title,
          completed: false,
          section: "today",
          tags: sugg.tags && sugg.tags.length > 0 ? sugg.tags : ["#work"],
          sourceNote: sugg.sourceNote,
          dueDisplay: "Today",
          createdAt: now,
          updatedAt: now,
        });
      }
    },
    hydrateTasks(state, action: PayloadAction<Partial<TaskState>>) {
      if (action.payload.tasks) {
        const existingRecurrence = new Map(
          state.tasks
            .filter((t) => t.recurrence)
            .map((t) => [t.id, t.recurrence])
        );
        state.tasks = action.payload.tasks
          .filter((t) => !isSampleTaskId(t.id))
          .map((t) =>
            t.recurrence === undefined && existingRecurrence.has(t.id)
              ? { ...t, recurrence: existingRecurrence.get(t.id) }
              : t
          );
      }
      // Always default selectedDate to today on hydration rather than restoring a stale day
      state.selectedDate = new Date().getDate();
      if (action.payload.suggestedTodos) {
        state.suggestedTodos = action.payload.suggestedTodos.filter(
          (s) => !isSampleTaskId(s.id)
        );
      }
      if (
        action.payload.suggestedNoteTitle &&
        action.payload.suggestedNoteTitle !== "Product sync"
      ) {
        state.suggestedNoteTitle = action.payload.suggestedNoteTitle;
      }
    },
  },
});

export const taskActions = taskSlice.actions;
export default taskSlice.reducer;
