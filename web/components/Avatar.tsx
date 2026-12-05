"use client";
import { useEffect, useRef, useState } from "react";
import { bare } from "@/lib/format";

/** Profile picture for an X handle: the syndication avatar when we have it, unavatar otherwise, initials if both fail. */
export default function Avatar({ handle, src, size = 40, side }: { handle: string | null; src?: string | null; size?: number; side?: "yes" | "no" }) {
  const h = handle ? bare(handle) : "";
  const url = (src ? src.replace("_normal.", "_400x400.") : null) || (h && /^\w{1,15}$/.test(h) ? `https://unavatar.io/x/${h}?fallback=false` : null);
  const [ok, setOk] = useState(true);
  const img = useRef<HTMLImageElement>(null);
  // An image that failed before hydration never fires onError in React; check it once mounted.
  useEffect(() => { const el = img.current; if (el && el.complete && el.naturalWidth === 0) setOk(false); }, [url]);
  const initials = h ? h.slice(0, 2).toUpperCase() : "?";
  return (
    <span className="av" data-side={side} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
      {initials}
      {url && ok ? <img ref={img} src={url} alt="" width={size} height={size} loading={size >= 64 ? "eager" : "lazy"} onError={() => setOk(false)} /> : null}
    </span>
  );
}
