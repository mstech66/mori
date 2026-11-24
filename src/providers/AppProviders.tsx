"use client";

import React, { ReactNode, useEffect, useMemo, useState } from "react";
import { Provider } from "react-redux";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import store, { hydrationPromise, useAppDispatch, useAppSelector } from "@/store/Index";
import { themeActions } from "@/store/Theme";

function ThemeController({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch();
  const isDarkMode = useAppSelector((state) => state.theme.isDarkMode);

  // Sync dark class on documentElement
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDarkMode);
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
            "'Google Sans'",
            "'Google Sans Flex'",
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

interface AppProvidersProps {
  children: ReactNode;
}

export default function AppProviders({ children }: AppProvidersProps) {
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    hydrationPromise.then(() => setHydrated(true));
  }, []);

  return (
    <Provider store={store}>
      <ThemeController>{hydrated ? children : null}</ThemeController>
    </Provider>
  );
}
