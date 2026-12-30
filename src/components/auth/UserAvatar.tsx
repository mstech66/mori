"use client";

import React, { useState } from "react";

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  email?: string | null;
  imgClassName?: string;
  fallbackClassName?: string;
}

/**
 * Renders a user's profile image with `no-referrer` (for OAuth avatars like
 * Google) and falls back to their initial letter if the image fails to load.
 * Stacks the initial underneath while the image decodes so the avatar never
 * blinks blank on cold app launch.
 */
const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  email,
  imgClassName = "w-full h-full object-cover",
  fallbackClassName,
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const initial = (name || email || "M")[0].toUpperCase();
  const showImage = Boolean(src && failedSrc !== src);
  const isLoaded = Boolean(src && loadedSrc === src);

  if (showImage && src) {
    const fillsParent =
      !fallbackClassName && imgClassName.includes("w-full");
    return (
      <span
        className={`relative place-items-center shrink-0 ${
          fillsParent ? "grid w-full h-full" : "inline-grid"
        }`}
      >
        {!isLoaded && (
          <span
            aria-hidden="true"
            className={`col-start-1 row-start-1 ${
              fallbackClassName ||
              "flex w-full h-full items-center justify-center"
            }`}
          >
            {initial}
          </span>
        )}
        <img
          src={src}
          alt={name || "User"}
          referrerPolicy="no-referrer"
          decoding="async"
          ref={(el) => {
            if (el && el.complete && el.naturalWidth > 0 && loadedSrc !== src) {
              setLoadedSrc(src);
            }
          }}
          onLoad={() => setLoadedSrc(src)}
          onError={() => setFailedSrc(src)}
          className={`col-start-1 row-start-1 ${imgClassName} transition-opacity duration-150 ${
            isLoaded ? "opacity-100" : "opacity-0"
          }`}
        />
      </span>
    );
  }

  if (fallbackClassName) {
    return <div className={fallbackClassName}>{initial}</div>;
  }

  return <>{initial}</>;
};

export default UserAvatar;
