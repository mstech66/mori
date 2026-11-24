import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export type TaskSection = "overdue" | "today" | "this_week" | "later";

export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
  section: TaskSection;
  tags: string[];
  sourceNote?: string;
  dueDisplay: string;
  completedAt?: string;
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
        task.completed = !task.completed;
        if (task.completed) {
          const now = new Date();
          task.completedAt = now.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          });
        }
      }
    },
    addTask(
      state,
      action: PayloadAction<{
        title: string;
        section?: TaskSection;
        tags?: string[];
        sourceNote?: string;
        dueDisplay?: string;
      }>
    ) {
      const {
        title,
        section = "today",
        tags = [],
        sourceNote,
        dueDisplay = "Today",
      } = action.payload;

      const newTask: TaskItem = {
        id: `task-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        title: title.trim(),
        completed: false,
        section,
        tags,
        sourceNote,
        dueDisplay,
      };

      state.tasks.push(newTask);
    },
    deleteTask(state, action: PayloadAction<string | { id: string }>) {
      const targetId =
        typeof action.payload === "string" ? action.payload : action.payload.id;
      state.tasks = state.tasks.filter((t) => t.id !== targetId);
    },
    updateTask(
      state,
      action: PayloadAction<{
        id: string;
        title?: string;
        section?: TaskSection;
        tags?: string[];
        dueDisplay?: string;
      }>
    ) {
      const task = state.tasks.find((t) => t.id === action.payload.id);
      if (task) {
        if (action.payload.title !== undefined) task.title = action.payload.title.trim();
        if (action.payload.section !== undefined) task.section = action.payload.section;
        if (action.payload.tags !== undefined) task.tags = action.payload.tags;
        if (action.payload.dueDisplay !== undefined) task.dueDisplay = action.payload.dueDisplay;
      }
    },
    setSelectedDate(state, action: PayloadAction<number>) {
      state.selectedDate = action.payload;
    },
    acceptSuggestion(state, action: PayloadAction<string>) {
      const index = state.suggestedTodos.findIndex((s) => s.id === action.payload);
      if (index !== -1) {
        const sugg = state.suggestedTodos[index];
        state.suggestedTodos.splice(index, 1);

        state.tasks.push({
          id: `task-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          title: sugg.title,
          completed: false,
          section: "today",
          tags: sugg.tags && sugg.tags.length > 0 ? sugg.tags : ["#work"],
          sourceNote: sugg.sourceNote,
          dueDisplay: "Today",
        });
      }
    },
    hydrateTasks(state, action: PayloadAction<Partial<TaskState>>) {
      if (action.payload.tasks) {
        state.tasks = action.payload.tasks.filter((t) => !isSampleTaskId(t.id));
      }
      if (action.payload.selectedDate !== undefined) {
        state.selectedDate = action.payload.selectedDate;
      }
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
