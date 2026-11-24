import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export type ThemeMode = "system" | "light" | "dark";

export interface ThemeState {
  mode: ThemeMode;
  isDarkMode: boolean;
}

export const getSystemTheme = (): boolean => {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
};

const initialState: ThemeState = {
  mode: "system",
  isDarkMode: false,
};

const themeSlice = createSlice({
  name: "theme",
  initialState,
  reducers: {
    setThemeMode(state, action: PayloadAction<ThemeMode>) {
      state.mode = action.payload;
      if (action.payload === "system") {
        state.isDarkMode = getSystemTheme();
      } else {
        state.isDarkMode = action.payload === "dark";
      }
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("mori-theme-mode", state.mode);
        } catch {}
      }
    },
    setSystemIsDark(state, action: PayloadAction<boolean>) {
      if (state.mode === "system") {
        state.isDarkMode = action.payload;
      }
    },
    toggleTheme(state) {
      let nextMode: ThemeMode;
      if (state.mode === "system") {
        nextMode = state.isDarkMode ? "light" : "dark";
      } else if (state.mode === "light") {
        nextMode = "dark";
      } else {
        nextMode = "system";
      }
      state.mode = nextMode;
      if (nextMode === "system") {
        state.isDarkMode = getSystemTheme();
      } else {
        state.isDarkMode = nextMode === "dark";
      }
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("mori-theme-mode", state.mode);
        } catch {}
      }
    },
    /** Hydrate from IndexedDB on app load. */
    hydrate(_state, action: PayloadAction<Partial<ThemeState>>) {
      let mode: ThemeMode = action.payload.mode || "system";
      if (!action.payload.mode && typeof action.payload.isDarkMode === "boolean") {
        if (typeof window !== "undefined") {
          try {
            const lsMode = localStorage.getItem("mori-theme-mode") as ThemeMode | null;
            if (lsMode === "system" || lsMode === "light" || lsMode === "dark") {
              mode = lsMode;
            } else if (action.payload.isDarkMode) {
              mode = "dark";
            }
          } catch {}
        }
      }

      const isDarkMode = mode === "system" ? getSystemTheme() : mode === "dark";
      return {
        mode,
        isDarkMode,
      };
    },
  },
});

export const themeActions = themeSlice.actions;

export default themeSlice.reducer;
