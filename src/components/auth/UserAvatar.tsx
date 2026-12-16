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
 */
const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  email,
  imgClassName = "w-full h-full object-cover",
  fallbackClassName,
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const initial = (name || email || "M")[0].toUpperCase();

  if (src && failedSrc !== src) {
    return (
      <img
        src={src}
        alt={name || "User"}
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(src)}
        className={imgClassName}
      />
    );
  }

  if (fallbackClassName) {
    return <div className={fallbackClassName}>{initial}</div>;
  }

  return <>{initial}</>;
};

export default UserAvatar;
