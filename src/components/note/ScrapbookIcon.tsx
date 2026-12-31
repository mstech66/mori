import React from "react";

interface ScrapbookIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/**
 * Diagonal pencil with a looping scribble line representing a freeform scrapbook.
 */
const ScrapbookIcon: React.FC<ScrapbookIconProps> = ({
  size = 16,
  strokeWidth = 1.75,
  className = "",
}) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    style={{ width: size, height: size, display: "block", flexShrink: 0 }}
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    {/* Squiggle ribbon behind the pencil */}
    <path d="M5.5 9.2c-1.4-1.3-.9-3.9 1-4.6 1.5-.6 3.1.2 3.1 1.7 0 1.3-1.4 2.2-2.6 3.1-1.3 1-1.8 2.6-1 3.7" />
    <path d="M15.4 13.8c1.9.1 3.1 1.6 2.5 3.4-.5 1.5-2.1 2.2-3.9 2" />
    {/* Diagonal pencil (tip at bottom-left, rounded cap at top-right) */}
    <path d="M17.2 4.6a2.1 2.1 0 0 1 3 3L9.4 18.4l-4.2 1 1-4.2L17.2 4.6Z" />
    <path d="M15 6.8l3 3" />
  </svg>
);

export default ScrapbookIcon;
