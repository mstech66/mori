"use client";

import { useCallback, useRef, useState } from "react";
import type React from "react";
import { triggerHaptic } from "./haptics";

interface UsePinnedReorderOptions {
  allPinnedIds: Array<string | number>;
  onReorder: (orderedIds: Array<string | number>) => void;
  enabled?: boolean;
}

/**
 * Provides HTML5 drag-and-drop handlers for rearranging pinned notes
 * inside masonry grids without layout flicker during drag.
 */
export function usePinnedReorder({
  allPinnedIds,
  onReorder,
  enabled = true,
}: UsePinnedReorderOptions) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const draggedIdRef = useRef<string | null>(null);

  const canDrag = enabled && allPinnedIds.length > 1;

  const resetDragState = useCallback(() => {
    draggedIdRef.current = null;
    setDraggingId(null);
    setDragOverId(null);
  }, []);

  const getDragProps = useCallback(
    (noteId: string | number) => {
      const idStr = String(noteId);

      if (!canDrag) {
        return {};
      }

      return {
        draggable: true,
        onDragStart: (e: React.DragEvent<HTMLElement>) => {
          draggedIdRef.current = idStr;
          setDraggingId(idStr);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", idStr);
        },
        onDragOver: (e: React.DragEvent<HTMLElement>) => {
          if (!draggedIdRef.current) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          if (draggedIdRef.current !== idStr) {
            setDragOverId((prev) => (prev === idStr ? prev : idStr));
          }
        },
        onDragLeave: (e: React.DragEvent<HTMLElement>) => {
          if (
            dragOverId === idStr &&
            !e.currentTarget.contains(e.relatedTarget as Node | null)
          ) {
            setDragOverId(null);
          }
        },
        onDrop: (e: React.DragEvent<HTMLElement>) => {
          e.preventDefault();
          const sourceId =
            draggedIdRef.current || e.dataTransfer.getData("text/plain");
          if (!sourceId || sourceId === idStr) {
            resetDragState();
            return;
          }

          const fromIndex = allPinnedIds.findIndex(
            (id) => String(id) === sourceId
          );
          const toIndex = allPinnedIds.findIndex((id) => String(id) === idStr);

          if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
            const next = [...allPinnedIds];
            const [moved] = next.splice(fromIndex, 1);
            next.splice(toIndex, 0, moved);
            triggerHaptic("light");
            onReorder(next);
          }

          resetDragState();
        },
        onDragEnd: () => {
          resetDragState();
        },
      };
    },
    [allPinnedIds, canDrag, dragOverId, onReorder, resetDragState]
  );

  return {
    canDrag,
    draggingId,
    dragOverId,
    getDragProps,
  };
}
