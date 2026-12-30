import React from "react";

interface ScrapbookIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/**
 * Tilted overlapping cards icon representing a freeform scrapbook collage.
 */
const ScrapbookIcon: React.FC<ScrapbookIconProps> = ({
  size = 16,
  strokeWidth = 1.5,
  className = "",
}) => (
  <svg
    viewBox="0 -0.5 20 20"
    width={size}
    height={size}
    style={{ width: size, height: size, display: "block", flexShrink: 0 }}
    fill="none"
    aria-hidden="true"
    className={className}
  >
    {/* Back card tucked behind on the left */}
    <path
      d="M8.8 3.6L4.2 4.6a1.7 1.7 0 0 0-1.3 2.0l1.6 7.5a1.7 1.7 0 0 0 2.0 1.3l3.5-.8"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Front tilted card */}
    <rect
      x="8.6"
      y="3.8"
      width="8.4"
      height="11.2"
      rx="1.8"
      transform="rotate(8 12.8 9.4)"
      stroke="currentColor"
      strokeWidth={strokeWidth}
    />
  </svg>
);

export default ScrapbookIcon;
