"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  Close,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateLeft,
  RotateRight,
  Download,
  DeleteOutline,
  CollectionsOutlined,
} from "@mui/icons-material";
import { Tooltip, Modal } from "@mui/material";

interface FullscreenImageViewerProps {
  images: string[];
  initialIndex?: number;
  open: boolean;
  onClose: () => void;
  onDeleteImage?: (index: number) => void;
  readOnly?: boolean;
}

interface FullscreenImageViewerContentProps {
  images: string[];
  initialIndex: number;
  visible: boolean;
  onClose: () => void;
  onDeleteImage?: (index: number) => void;
  readOnly: boolean;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;

const FullscreenImageViewerContent: React.FC<FullscreenImageViewerContentProps> = ({
  images,
  initialIndex,
  visible,
  onClose,
  onDeleteImage,
  readOnly,
}) => {
  const [currentIndex, setCurrentIndex] = useState<number>(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, images.length - 1))
  );
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [hasEntered, setHasEntered] = useState<boolean>(false);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setHasEntered(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const resetView = useCallback(() => {
    setZoom(1);
    setRotation(0);
  }, []);

  const handleNext = useCallback(() => {
    if (images.length <= 1) return;
    resetView();
    setCurrentIndex((prev) => (prev + 1) % images.length);
  }, [images.length, resetView]);

  const handlePrev = useCallback(() => {
    if (images.length <= 1) return;
    resetView();
    setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
  }, [images.length, resetView]);

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => Math.min(MAX_ZOOM, Number((prev + ZOOM_STEP).toFixed(2))));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => Math.max(MIN_ZOOM, Number((prev - ZOOM_STEP).toFixed(2))));
  }, []);

  const handleRotateLeft = useCallback(() => {
    setRotation((prev) => prev - 90);
  }, []);

  const handleRotateRight = useCallback(() => {
    setRotation((prev) => prev + 90);
  }, []);

  // Handle keyboard navigation and shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        resetView();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, handleNext, handlePrev, handleZoomIn, handleZoomOut, resetView]);

  // Handle mouse wheel zoom
  const handleWheel = (e: React.WheelEvent) => {
    if (e.deltaY < 0) {
      handleZoomIn();
    } else if (e.deltaY > 0) {
      handleZoomOut();
    }
  };

  // Handle touch swipes
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchStartXRef.current - touchEndX;

    if (Math.abs(diff) > 50) {
      if (diff > 0) {
        handleNext();
      } else {
        handlePrev();
      }
    }
    touchStartXRef.current = null;
  };

  const safeIndex = Math.min(currentIndex, images.length - 1);
  const currentImage = images[safeIndex] || images[0];

  const handleDownload = () => {
    if (!currentImage) return;
    const link = document.createElement("a");
    link.href = currentImage;
    link.download = `note-image-${safeIndex + 1}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDeleteCurrent = () => {
    if (onDeleteImage && images.length > 0) {
      onDeleteImage(safeIndex);
      if (images.length <= 1) {
        onClose();
      } else if (safeIndex >= images.length - 1) {
        setCurrentIndex(images.length - 2);
      }
    }
  };

  const isModified = zoom !== 1 || rotation !== 0;
  const isShown = visible && hasEntered;

  return (
    <div
      className="fixed inset-0 flex flex-col justify-between select-none outline-none"
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onWheel={handleWheel}
    >
      {/* Dedicated GPU-accelerated frosted backdrop (transitions blur + tint directly at opacity: 1 to avoid Chromium opacity+backdrop-filter stagger) */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none transition-[background-color,backdrop-filter] duration-300 ease-out"
        style={{
          backgroundColor: isShown ? "rgba(23, 23, 23, 0.55)" : "rgba(23, 23, 23, 0)",
          backdropFilter: isShown ? "blur(10px)" : "blur(0px)",
          WebkitBackdropFilter: isShown ? "blur(10px)" : "blur(0px)",
          transform: "translateZ(0)",
        }}
      />

      {/* Top Floating Bar */}
      <div
        className={`w-full flex items-center justify-between px-5 sm:px-8 pt-5 pb-2 z-20 pointer-events-none transition-opacity duration-200 ease-out ${
          isShown ? "opacity-100" : "opacity-0"
        }`}
      >
        {/* Counter Badge */}
        <div
          className="pointer-events-auto flex items-center gap-2.5 px-4 py-2 rounded-full bg-neutral-900/75 backdrop-blur-xl border border-white/15 text-white/95 text-xs font-semibold tracking-wide shadow-lg"
          onClick={(e) => e.stopPropagation()}
        >
          <CollectionsOutlined className="!text-sm text-white/75" />
          <span>
            {safeIndex + 1} / {images.length}
          </span>
        </div>

        {/* Top-Right Close Button */}
        <Tooltip title="Close (Esc)" arrow>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="pointer-events-auto w-10 h-10 rounded-full bg-neutral-900/75 hover:bg-neutral-800/90 text-white/90 hover:text-white flex items-center justify-center transition-all duration-150 backdrop-blur-xl border border-white/15 shadow-lg"
            aria-label="Close full screen viewer"
          >
            <Close className="!text-[20px]" />
          </button>
        </Tooltip>
      </div>

      {/* Main Image Viewer Stage */}
      <div
        className={`relative flex-1 flex items-center justify-center px-6 sm:px-16 ${
          zoom > 1 ? "overflow-auto" : "overflow-hidden"
        }`}
        onClick={onClose}
      >
        {/* Previous Button */}
        {images.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePrev();
            }}
            className="absolute left-4 sm:left-7 z-20 w-11 h-11 rounded-full bg-neutral-900/70 hover:bg-neutral-800/90 text-white/90 hover:text-white flex items-center justify-center transition-all duration-150 backdrop-blur-xl border border-white/15 shadow-lg active:scale-95"
            aria-label="Previous photo"
          >
            <ChevronLeft className="!text-[26px]" />
          </button>
        )}

        {/* Picasa-style Zoom-In Entrance Wrapper */}
        <div
          className={`will-change-transform transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isShown ? "scale-100 opacity-100" : "scale-[0.82] opacity-0"
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Center Framed Image (Interactive Zoom & Rotate) */}
          <div
            className="relative flex items-center justify-center transition-transform duration-200 ease-out"
            style={{
              transform: `scale(${zoom}) rotate(${rotation}deg)`,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={currentImage}
              src={currentImage}
              alt={`Photo ${safeIndex + 1} of ${images.length}`}
              className={`max-h-[68vh] max-w-[86vw] object-contain rounded-lg ring-1 ring-white/25 shadow-[0_24px_64px_rgba(0,0,0,0.55)] select-none ${
                zoom > 1 ? "cursor-zoom-out" : "cursor-zoom-in"
              }`}
              onClick={() => (zoom > 1 ? setZoom(1) : setZoom(1.5))}
              draggable={false}
            />
          </div>
        </div>

        {/* Next Button */}
        {images.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleNext();
            }}
            className="absolute right-4 sm:right-7 z-20 w-11 h-11 rounded-full bg-neutral-900/70 hover:bg-neutral-800/90 text-white/90 hover:text-white flex items-center justify-center transition-all duration-150 backdrop-blur-xl border border-white/15 shadow-lg active:scale-95"
            aria-label="Next photo"
          >
            <ChevronRight className="!text-[26px]" />
          </button>
        )}
      </div>

      {/* Bottom Picasa-style Dock: Filmstrip + Floating Control Pill */}
      <div
        className={`w-full flex flex-col items-center gap-3.5 pb-6 pt-3 px-4 z-20 pointer-events-none transition-all duration-300 ease-out ${
          isShown ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
        }`}
      >
        {/* Thumbnail Filmstrip (when multiple images) */}
        {images.length > 1 && (
          <div
            className="pointer-events-auto flex items-center gap-2 max-w-full overflow-x-auto py-2 px-3 rounded-2xl bg-neutral-900/70 backdrop-blur-xl border border-white/15 shadow-xl no-scrollbar"
            onClick={(e) => e.stopPropagation()}
          >
            {images.map((img, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  resetView();
                  setCurrentIndex(idx);
                }}
                className={`relative w-14 h-14 rounded-lg overflow-hidden flex-shrink-0 transition-all duration-150 border-2 ${
                  idx === safeIndex
                    ? "border-white ring-2 ring-white/40 scale-105 opacity-100 shadow-md"
                    : "border-transparent opacity-55 hover:opacity-95"
                }`}
                aria-label={`Jump to photo ${idx + 1}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img}
                  alt={`Thumbnail ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        )}

        {/* Picasa Floating Control Bar */}
        <div
          className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 px-4 sm:px-5 py-2 rounded-full bg-neutral-900/80 backdrop-blur-xl border border-white/15 shadow-[0_12px_36px_rgba(0,0,0,0.45)] text-white"
          onClick={(e) => e.stopPropagation()}
        >
          {images.length > 1 && (
            <>
              <Tooltip title="Previous (Left Arrow)" arrow>
                <button
                  type="button"
                  onClick={handlePrev}
                  className="w-9 h-9 rounded-full hover:bg-white/15 text-white/90 hover:text-white flex items-center justify-center transition-colors"
                  aria-label="Previous photo"
                >
                  <ChevronLeft className="!text-[22px]" />
                </button>
              </Tooltip>
              <Tooltip title="Next (Right Arrow)" arrow>
                <button
                  type="button"
                  onClick={handleNext}
                  className="w-9 h-9 rounded-full hover:bg-white/15 text-white/90 hover:text-white flex items-center justify-center transition-colors"
                  aria-label="Next photo"
                >
                  <ChevronRight className="!text-[22px]" />
                </button>
              </Tooltip>
              <div className="w-px h-5 bg-white/15 mx-1 sm:mx-1.5" />
            </>
          )}

          {/* Zoom Controls */}
          <Tooltip title="Zoom out (-)" arrow>
            <span>
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= MIN_ZOOM}
                className="w-9 h-9 rounded-full hover:bg-white/15 disabled:opacity-35 disabled:hover:bg-transparent text-white/90 hover:text-white flex items-center justify-center transition-colors"
                aria-label="Zoom out"
              >
                <ZoomOut className="!text-[20px]" />
              </button>
            </span>
          </Tooltip>

          <Tooltip title={isModified ? "Reset view (0)" : "Actual fit"} arrow>
            <button
              type="button"
              onClick={resetView}
              className={`px-3 h-8 rounded-full text-xs font-semibold tracking-wide transition-colors ${
                isModified
                  ? "bg-white/20 hover:bg-white/30 text-white"
                  : "text-white/75 hover:bg-white/10 hover:text-white"
              }`}
              aria-label="Reset zoom and rotation"
            >
              {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`}
            </button>
          </Tooltip>

          <Tooltip title="Zoom in (+)" arrow>
            <span>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= MAX_ZOOM}
                className="w-9 h-9 rounded-full hover:bg-white/15 disabled:opacity-35 disabled:hover:bg-transparent text-white/90 hover:text-white flex items-center justify-center transition-colors"
                aria-label="Zoom in"
              >
                <ZoomIn className="!text-[20px]" />
              </button>
            </span>
          </Tooltip>

          <div className="w-px h-5 bg-white/15 mx-1 sm:mx-1.5" />

          {/* Rotate Controls */}
          <Tooltip title="Rotate left" arrow>
            <button
              type="button"
              onClick={handleRotateLeft}
              className="w-9 h-9 rounded-full hover:bg-white/15 text-white/90 hover:text-white flex items-center justify-center transition-colors"
              aria-label="Rotate left"
            >
              <RotateLeft className="!text-[20px]" />
            </button>
          </Tooltip>
          <Tooltip title="Rotate right" arrow>
            <button
              type="button"
              onClick={handleRotateRight}
              className="w-9 h-9 rounded-full hover:bg-white/15 text-white/90 hover:text-white flex items-center justify-center transition-colors"
              aria-label="Rotate right"
            >
              <RotateRight className="!text-[20px]" />
            </button>
          </Tooltip>

          <div className="w-px h-5 bg-white/15 mx-1 sm:mx-1.5" />

          {/* Download */}
          <Tooltip title="Download image" arrow>
            <button
              type="button"
              onClick={handleDownload}
              className="w-9 h-9 rounded-full hover:bg-white/15 text-white/90 hover:text-white flex items-center justify-center transition-colors"
              aria-label="Download image"
            >
              <Download className="!text-[20px]" />
            </button>
          </Tooltip>

          {/* Delete (if editable) */}
          {!readOnly && onDeleteImage && (
            <Tooltip title="Remove this photo" arrow>
              <button
                type="button"
                onClick={handleDeleteCurrent}
                className="w-9 h-9 rounded-full hover:bg-red-500/80 text-white/90 hover:text-white flex items-center justify-center transition-colors"
                aria-label="Remove image"
              >
                <DeleteOutline className="!text-[20px]" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  );
};

const FullscreenImageViewer: React.FC<FullscreenImageViewerProps> = ({
  images,
  initialIndex = 0,
  open,
  onClose,
  onDeleteImage,
  readOnly = false,
}) => {
  const isOpen = open && images.length > 0;
  const [rendered, setRendered] = useState(isOpen);

  if (isOpen && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    if (isOpen || !rendered) return;
    const timer = setTimeout(() => setRendered(false), 220);
    return () => clearTimeout(timer);
  }, [isOpen, rendered]);

  return (
    <Modal
      open={rendered}
      onClose={onClose}
      hideBackdrop
      sx={{ zIndex: 1400 }}
    >
      <div className="fixed inset-0 outline-none">
        {images.length > 0 && (
          <FullscreenImageViewerContent
            key={initialIndex}
            images={images}
            initialIndex={initialIndex}
            visible={isOpen}
            onClose={onClose}
            onDeleteImage={onDeleteImage}
            readOnly={readOnly}
          />
        )}
      </div>
    </Modal>
  );
};

export default FullscreenImageViewer;
