"use client";

import React, {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Provider } from "react-redux";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import store, { hydrationPromise, useAppDispatch, useAppSelector } from "@/store/Index";
import { themeActions } from "@/store/Theme";
import { useSession } from "@/lib/auth-client";
import { startCloudSync, stopCloudSync } from "@/lib/syncEngine";
import { ensurePushNotificationsEnabled, registerServiceWorker } from "@/lib/pushClient";
import UndoToastHost from "@/components/toast/UndoToastHost";
import TodayCelebrationHost from "@/components/celebration/TodayCelebrationHost";

function ThemeController({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch();
  const isDarkMode = useAppSelector((state) => state.theme.isDarkMode);

  // Sync dark class on documentElement and theme-color meta tags
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDarkMode);
    const color = isDarkMode ? "#141615" : "#f4f3ef";
    const metas = document.querySelectorAll('meta[name="theme-color"]');
    metas.forEach((meta) => meta.setAttribute("content", color));
  }, [isDarkMode]);

  // Listen to system OS theme changes
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = (e: MediaQueryListEvent) => {
      dispatch(themeActions.setSystemIsDark(e.matches));
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    } else if ("addListener" in mediaQuery) {
      // Legacy browser support
      (mediaQuery as any).addListener(handleChange);
      return () => (mediaQuery as any).removeListener(handleChange);
    }
  }, [dispatch]);

  const muiTheme = useMemo(
    () =>
      createTheme({
        palette: {
          mode: isDarkMode ? "dark" : "light",
          primary: {
            main: "#eddd58",
          },
          secondary: {
            main: "#212121",
          },
        },
        typography: {
          fontFamily: [
            "var(--font-geist)",
            "'Geist'",
            "system-ui",
            "-apple-system",
            "BlinkMacSystemFont",
            "'Segoe UI'",
            "Roboto",
            "sans-serif",
          ].join(","),
        },
        components: {
          MuiOutlinedInput: {
            styleOverrides: {
              root: {
                "&.Mui-focused": {
                  border: "1px solid green !important",
                },
              },
            },
          },
        },
      }),
    [isDarkMode]
  );

  return <ThemeProvider theme={muiTheme}>{children}</ThemeProvider>;
}

function SyncController() {
  const { data: session } = useSession();
  const userId = session?.user?.id;

  useEffect(() => {
    void registerServiceWorker();
    void ensurePushNotificationsEnabled();

    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "default"
    ) {
      return;
    }

    const onFirstInteraction = () => {
      window.removeEventListener("pointerdown", onFirstInteraction);
      window.removeEventListener("keydown", onFirstInteraction);
      void ensurePushNotificationsEnabled();
    };

    window.addEventListener("pointerdown", onFirstInteraction, { once: true });
    window.addEventListener("keydown", onFirstInteraction, { once: true });

    return () => {
      window.removeEventListener("pointerdown", onFirstInteraction);
      window.removeEventListener("keydown", onFirstInteraction);
    };
  }, []);

  useEffect(() => {
    if (userId) {
      void startCloudSync(userId);
      void ensurePushNotificationsEnabled();
      return () => {
        stopCloudSync();
      };
    }
    stopCloudSync();
  }, [userId]);

  return null;
}

const HydrationContext = createContext<boolean>(false);

/**
 * Returns `true` once the Redux store has finished hydrating from IndexedDB.
 * Lets views show subtle placeholders instead of flashing empty states on launch.
 */
export function useAppHydrated(): boolean {
  return useContext(HydrationContext);
}

interface AppProvidersProps {
  children: ReactNode;
}

export default function AppProviders({ children }: AppProvidersProps) {
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    const finish = () => {
      if (active) setHydrated(true);
    };

    const fallbackTimer = setTimeout(finish, 1000);
    hydrationPromise.catch(() => undefined).finally(() => {
      clearTimeout(fallbackTimer);
      finish();
    });

    return () => {
      active = false;
      clearTimeout(fallbackTimer);
    };
  }, []);

  return (
    <Provider store={store}>
      <HydrationContext.Provider value={hydrated}>
        <ThemeController>
          <SyncController />
          {children}
          <UndoToastHost />
          <TodayCelebrationHost />
        </ThemeController>
      </HydrationContext.Provider>
    </Provider>
  );
}
