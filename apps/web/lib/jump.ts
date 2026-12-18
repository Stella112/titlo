import { useEffect } from "react";
/** Opens a page at the section named in its address, once the content is there. Stops as soon as the reader scrolls. */
export function useJump(ready: boolean) {
  useEffect(() => {
    const id = location.hash.slice(1);
    if (!ready || !/^[a-z]{3,12}$/.test(id)) return;
    let on = true; const stop = () => { on = false; };
    const go = () => { const e = document.getElementById(id); if (!on || !e) return; const d = e.parentElement?.closest("details"); if (d) d.open = true; e.scrollIntoView({ behavior: "instant" }); };
    const t = [50, 400, 1200].map((ms) => setTimeout(go, ms));
    addEventListener("wheel", stop, { passive: true }); addEventListener("touchstart", stop, { passive: true }); addEventListener("keydown", stop);
    return () => { t.forEach(clearTimeout); removeEventListener("wheel", stop); removeEventListener("touchstart", stop); removeEventListener("keydown", stop); };
  }, [ready]);
}
