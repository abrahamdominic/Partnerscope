"use client";

import { useState } from "react";
import { logoInitial, safeLogoUrl } from "@/lib/logo";
import { cn } from "@/lib/utils";

/**
 * Decorative protocol mark. The accessible name is the adjacent protocol link,
 * so the image itself uses an empty alt and the whole badge is hidden from AT.
 */
export function ProtocolLogo({
  name,
  logo,
  size = 32,
  className,
}: {
  name: string | null | undefined;
  logo?: string | null;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = safeLogoUrl(logo);
  const showImage = Boolean(src) && !failed;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-md bg-slate-800 text-xs font-semibold text-emerald-300 ring-1 ring-slate-700",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {showImage ? (
        // The CDN already serves optimized WebP marks; a native lazy image
        // avoids proxying remote content through the app server.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src!}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain p-0.5"
        />
      ) : (
        <span>{logoInitial(name)}</span>
      )}
    </span>
  );
}
