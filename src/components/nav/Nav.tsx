"use client";

import React, { useSyncExternalStore, useState } from "react";
import { IconButton, Menu, MenuItem } from "@mui/material";
import {
  DarkModeOutlined,
  LightModeOutlined,
  ContrastOutlined,
  Check,
  PersonOutline,
} from "@mui/icons-material";
import { themeActions, ThemeMode } from "@/store/Theme";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { useSession } from "@/lib/auth-client";
import AuthModal from "@/components/auth/AuthModal";
import ProfileModal from "@/components/auth/ProfileModal";
import SegmentedSwitch from "./SegmentedSwitch";

const emptySubscribe = () => () => {};

const Nav: React.FC = () => {
  const dispatch = useAppDispatch();
  const { mode, isDarkMode } = useAppSelector((state) => state.theme);
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const { data: session } = useSession();
  const openMenu = Boolean(anchorEl);

  const handleClick = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const handleSelectMode = (newMode: ThemeMode) => {
    dispatch(themeActions.setThemeMode(newMode));
    handleClose();
  };

  return (
    <nav className="w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 flex justify-between items-center">
      <div className="flex items-center gap-5 sm:gap-6 min-w-0">
        <span className="text-xl sm:text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100 select-none shrink-0">
          mori
        </span>

        {/* Notes & Tasks Switch */}
        <SegmentedSwitch />
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {mounted && (
          <span
            title={
              session?.user
                ? "Signed in — cloud sync ready"
                : "Guest mode — saved locally in IndexedDB"
            }
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-stone-200/80 dark:border-stone-800 bg-stone-100/70 dark:bg-stone-900/70 px-2.5 py-1 text-[11px] font-medium text-stone-600 dark:text-stone-300 select-none"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                session?.user
                  ? "bg-emerald-500"
                  : "bg-stone-400 dark:bg-stone-500"
              }`}
            />
            {session?.user ? "Synced" : "Local"}
          </span>
        )}

        <IconButton
          id="switchBtn"
          onClick={handleClick}
          aria-label="Theme settings"
          aria-controls={openMenu ? "theme-menu" : undefined}
          aria-haspopup="true"
          aria-expanded={openMenu ? "true" : undefined}
          className="!text-stone-700 dark:!text-stone-200 hover:!bg-stone-200/50 dark:hover:!bg-stone-800 transition-colors"
        >
          {!mounted ? (
            <ContrastOutlined className="text-stone-700 dark:text-stone-200 !text-[22px]" />
          ) : mode === "system" ? (
            <ContrastOutlined className="text-stone-700 dark:text-stone-200 !text-[22px]" />
          ) : isDarkMode ? (
            <DarkModeOutlined className="text-stone-200 !text-[22px]" />
          ) : (
            <LightModeOutlined className="text-stone-800 !text-[22px]" />
          )}
        </IconButton>

        {mounted &&
          (session?.user ? (
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              aria-label="Open user profile"
              className="w-9 h-9 rounded-full overflow-hidden border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-xs font-bold text-stone-700 dark:text-stone-200 hover:ring-2 hover:ring-stone-300 dark:hover:ring-stone-600 transition-all"
            >
              {session.user.image ? (
                <img
                  src={session.user.image}
                  alt={session.user.name || "User"}
                  className="w-full h-full object-cover"
                />
              ) : (
                (session.user.name || session.user.email || "M")[0].toUpperCase()
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 dark:border-stone-700 bg-white/80 dark:bg-stone-900/80 hover:bg-stone-100 dark:hover:bg-stone-800 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 transition-colors"
            >
              <PersonOutline className="!text-[16px]" />
              <span>Sign in</span>
            </button>
          ))}
      </div>

        <Menu
          id="theme-menu"
          anchorEl={anchorEl}
          open={openMenu}
          onClose={handleClose}
          onClick={handleClose}
          transformOrigin={{ horizontal: "right", vertical: "top" }}
          anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
          PaperProps={{
            elevation: 0,
            className:
              "!rounded-2xl !mt-2 !min-w-[170px] !p-1.5 border border-stone-200/80 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 !backdrop-blur-xl shadow-xl dark:shadow-2xl dark:shadow-black/50 overflow-hidden",
          }}
          MenuListProps={{
            className: "!py-0 flex flex-col gap-0.5",
          }}
        >
          <MenuItem
            onClick={() => handleSelectMode("light")}
            className={`!rounded-xl !px-3 !py-2 !text-[13px] !font-medium flex items-center justify-between transition-colors ${
              mode === "light"
                ? "!bg-stone-100 dark:!bg-stone-800 !text-stone-900 dark:!text-stone-100 font-semibold"
                : "!text-stone-700 dark:!text-stone-300 hover:!bg-stone-100/70 dark:hover:!bg-stone-800/70"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <LightModeOutlined className="!text-[18px] text-amber-500" />
              <span>Light</span>
            </div>
            {mode === "light" && (
              <Check className="!text-[16px] text-stone-900 dark:text-stone-100 ml-2" />
            )}
          </MenuItem>

          <MenuItem
            onClick={() => handleSelectMode("dark")}
            className={`!rounded-xl !px-3 !py-2 !text-[13px] !font-medium flex items-center justify-between transition-colors ${
              mode === "dark"
                ? "!bg-stone-100 dark:!bg-stone-800 !text-stone-900 dark:!text-stone-100 font-semibold"
                : "!text-stone-700 dark:!text-stone-300 hover:!bg-stone-100/70 dark:hover:!bg-stone-800/70"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <DarkModeOutlined className="!text-[18px] text-indigo-400" />
              <span>Dark</span>
            </div>
            {mode === "dark" && (
              <Check className="!text-[16px] text-stone-900 dark:text-stone-100 ml-2" />
            )}
          </MenuItem>

          <MenuItem
            onClick={() => handleSelectMode("system")}
            className={`!rounded-xl !px-3 !py-2 !text-[13px] !font-medium flex items-center justify-between transition-colors ${
              mode === "system"
                ? "!bg-stone-100 dark:!bg-stone-800 !text-stone-900 dark:!text-stone-100 font-semibold"
                : "!text-stone-700 dark:!text-stone-300 hover:!bg-stone-100/70 dark:hover:!bg-stone-800/70"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <ContrastOutlined className="!text-[18px] text-stone-600 dark:text-stone-300" />
              <span>System</span>
            </div>
            {mode === "system" && (
              <Check className="!text-[16px] text-stone-900 dark:text-stone-100 ml-2" />
            )}
          </MenuItem>
        </Menu>

        <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
        {session?.user && (
          <ProfileModal
            open={profileOpen}
            onClose={() => setProfileOpen(false)}
            sessionUser={session.user}
          />
        )}
    </nav>
  );
};

export default Nav;
