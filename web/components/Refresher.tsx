"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Polls an API route while the server is still reading chain, then re-renders the page with the result. */
export default function Refresher({ url, every = 5000 }: { url: string; every?: number }) {
  const router = useRouter();
  useEffect(() => {
    let off = false;
    const t = setInterval(async () => {
      const ok = await fetch(url).then((r) => r.ok).catch(() => false);
      if (ok && !off) { clearInterval(t); router.refresh(); }
    }, every);
    return () => { off = true; clearInterval(t); };
  }, [url, every, router]);
  return null;
}
