"use client";
import { useEffect, useState } from "react";
/** Shown when JoyID takes a while: a blocked pop-up gives no error, so say how to get out of it. */
export function JoyHint({ waiting }: { waiting: boolean }) {
  const [late, setLate] = useState(false);
  useEffect(() => { setLate(false); if (!waiting) return; const t = setTimeout(() => setLate(true), 6000); return () => clearTimeout(t); }, [waiting]);
  if (!late) return null;
  return <p className="note testnet" role="status">No JoyID window? Your browser may have blocked it. Allow pop-ups for this site, then <a href="" onClick={(e) => { e.preventDefault(); location.reload(); }}>reload and try again</a>.</p>;
}
