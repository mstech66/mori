"use client";

import React from "react";
import { Fade } from "@mui/material";
import { TransitionProps } from "@mui/material/transitions";

interface DialogTransitionProps extends TransitionProps {
  children: React.ReactElement;
}

const ENTER_MS = 220;
const EXIT_MS = 150;
const ENTER_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const EXIT_EASE = "cubic-bezier(0.4, 0, 1, 1)";

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const DialogTransition = React.forwardRef<unknown, DialogTransitionProps>(
  function Transition(
    { onEnter, onEntering, onEntered, onExit, onExiting, timeout, easing, ...props },
    ref
  ) {
    const resolvedTimeout = timeout ?? { enter: ENTER_MS, exit: EXIT_MS };
    const resolvedEasing = easing ?? { enter: ENTER_EASE, exit: EXIT_EASE };

    const handleEnter = (node: HTMLElement, isAppearing: boolean) => {
      if (!prefersReducedMotion()) {
        node.style.transform = "translate3d(0, 10px, 0) scale(0.96)";
        node.style.willChange = "transform, opacity";
      }
      onEnter?.(node, isAppearing);
    };

    const handleEntering = (node: HTMLElement, isAppearing: boolean) => {
      if (!prefersReducedMotion()) {
        const ms =
          typeof resolvedTimeout === "number"
            ? resolvedTimeout
            : resolvedTimeout.enter ?? ENTER_MS;
        const transitionValue = `opacity ${ms}ms ${ENTER_EASE}, transform ${ms}ms ${ENTER_EASE}`;
        node.style.transition = transitionValue;
        node.style.webkitTransition = transitionValue;
        // Force style flush so the browser animates from the initial state
        void node.offsetHeight;
        node.style.transform = "translate3d(0, 0, 0) scale(1)";
      }
      onEntering?.(node, isAppearing);
    };

    const handleEntered = (node: HTMLElement, isAppearing: boolean) => {
      node.style.transform = "";
      node.style.transition = "";
      node.style.webkitTransition = "";
      node.style.willChange = "";
      onEntered?.(node, isAppearing);
    };

    const handleExit = (node: HTMLElement) => {
      if (!prefersReducedMotion()) {
        const ms =
          typeof resolvedTimeout === "number"
            ? resolvedTimeout
            : resolvedTimeout.exit ?? EXIT_MS;
        const transitionValue = `opacity ${ms}ms ${EXIT_EASE}, transform ${ms}ms ${EXIT_EASE}`;
        node.style.willChange = "transform, opacity";
        node.style.transform = "translate3d(0, 0, 0) scale(1)";
        node.style.transition = transitionValue;
        node.style.webkitTransition = transitionValue;
        // Flush so Safari/WebKit starts the exit transform cleanly without snapping
        void node.offsetHeight;
        node.style.transform = "translate3d(0, 8px, 0) scale(0.97)";
      }
      onExit?.(node);
    };

    const handleExiting = (node: HTMLElement) => {
      onExiting?.(node);
    };

    return (
      <Fade
        in
        ref={ref}
        timeout={resolvedTimeout}
        easing={resolvedEasing}
        onEnter={handleEnter}
        onEntering={handleEntering}
        onEntered={handleEntered}
        onExit={handleExit}
        onExiting={handleExiting}
        {...props}
      />
    );
  }
);

const SHEET_ENTER_MS = 320;
const SHEET_EXIT_MS = 240;
const SHEET_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Native iOS-style bottom sheet slide-up / slide-down transition (pure GPU
 * transform + opacity) used for NoteModal on mobile viewports.
 */
export const SheetTransition = React.forwardRef<unknown, DialogTransitionProps>(
  function SheetTransition(
    { onEnter, onEntering, onEntered, onExit, onExiting, timeout, easing, ...props },
    ref
  ) {
    const resolvedTimeout = timeout ?? {
      enter: SHEET_ENTER_MS,
      exit: SHEET_EXIT_MS,
    };
    const resolvedEasing = easing ?? { enter: SHEET_EASE, exit: SHEET_EASE };

    const handleEnter = (node: HTMLElement, isAppearing: boolean) => {
      if (!prefersReducedMotion()) {
        node.style.transform = "translate3d(0, 100%, 0)";
        node.style.willChange = "transform";
      }
      onEnter?.(node, isAppearing);
    };

    const handleEntering = (node: HTMLElement, isAppearing: boolean) => {
      if (!prefersReducedMotion()) {
        const ms =
          typeof resolvedTimeout === "number"
            ? resolvedTimeout
            : resolvedTimeout.enter ?? SHEET_ENTER_MS;
        const transitionValue = `transform ${ms}ms ${SHEET_EASE}`;
        node.style.transition = transitionValue;
        node.style.webkitTransition = transitionValue;
        void node.offsetHeight;
        node.style.transform = "translate3d(0, 0, 0)";
      }
      onEntering?.(node, isAppearing);
    };

    const handleEntered = (node: HTMLElement, isAppearing: boolean) => {
      node.style.transform = "";
      node.style.transition = "";
      node.style.webkitTransition = "";
      node.style.willChange = "";
      onEntered?.(node, isAppearing);
    };

    const handleExit = (node: HTMLElement) => {
      if (!prefersReducedMotion()) {
        const ms =
          typeof resolvedTimeout === "number"
            ? resolvedTimeout
            : resolvedTimeout.exit ?? SHEET_EXIT_MS;
        const transitionValue = `transform ${ms}ms ${SHEET_EASE}`;
        node.style.willChange = "transform";
        const currentTransform = window.getComputedStyle(node).transform;
        if (!currentTransform || currentTransform === "none") {
          node.style.transform = "translate3d(0, 0, 0)";
        }
        node.style.transition = transitionValue;
        node.style.webkitTransition = transitionValue;
        void node.offsetHeight;
        node.style.transform = "translate3d(0, 100%, 0)";
      }
      onExit?.(node);
    };

    const handleExiting = (node: HTMLElement) => {
      onExiting?.(node);
    };

    return (
      <Fade
        in
        ref={ref}
        timeout={resolvedTimeout}
        easing={resolvedEasing}
        onEnter={handleEnter}
        onEntering={handleEntering}
        onEntered={handleEntered}
        onExit={handleExit}
        onExiting={handleExiting}
        {...props}
      />
    );
  }
);

export default DialogTransition;
