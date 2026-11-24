"use client";

import React, { useSyncExternalStore, useState } from "react";
import { IconButton, Menu, MenuItem } from "@mui/material";
import {
  DarkModeOutlined,
  LightModeOutlined,
  ContrastOutlined,
  Check,
} from "@mui/icons-material";
import { themeActions, ThemeMode } from "@/store/Theme";
import { useAppDispatch, useAppSelector } from "@/store/Index";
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

      <div className="flex items-center shrink-0">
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
    </nav>
  );
};

export default Nav;
