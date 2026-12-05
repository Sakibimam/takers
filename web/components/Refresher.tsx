"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * With a url: polls that API route while the server is still reading chain, then re-renders the page once.
 * Without one: re-renders the page from fresh chain reads every interval while the tab is visible.
 */
export default function Refresher({ url, every = 5000 }: { url?: string; every?: number }) {
  const router = useRouter();
  useEffect(() => {
    let off = false;
    const t = setInterval(async () => {
      if (document.hidden) return;
      if (!url) { router.refresh(); return; }
      const ok = await fetch(url).then((r) => r.ok).catch(() => false);
      if (ok && !off) { clearInterval(t); router.refresh(); }
    }, every);
    return () => { off = true; clearInterval(t); };
  }, [url, every, router]);
  return null;
}
