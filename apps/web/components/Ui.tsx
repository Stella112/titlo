import { Car, Motorbike, Package, Smartphone, SolarPanel } from "lucide-react";
import { money } from "@/lib/api";

const ICONS: Record<string, typeof Car> = { bike: Motorbike, car: Car, solar: SolarPanel, phone: Smartphone };
export const SECTOR: Record<string, string> = { bike: "Motorbikes", car: "Cars", solar: "Solar kits", phone: "Phones" };
export const KIND: Record<string, string> = { bike: "Motorbike", car: "Car", solar: "Solar kit", phone: "Phone" };
export function AssetIcon({ type, size = 24 }: { type: string; size?: number }) {
  const I = ICONS[type] ?? Package;
  return <span className="asset-ic" aria-hidden="true"><I size={size} strokeWidth={1.75} /></span>;
}
/** A figure with its currency set smaller, so long test-token names never crowd the number. */
export function Amount({ v, currency }: { v: string | bigint | number; currency?: string | null }) {
  const s = money(v, currency), i = s.indexOf(" ");
  return <span className="amt">{s.slice(0, i)}<small> {s.slice(i + 1)}</small></span>;
}
export const percent = (part: string | bigint, whole: string | bigint) => BigInt(whole) === 0n ? 0 : Math.max(0, Math.min(100, Number((BigInt(part) * 1000n) / BigInt(whole)) / 10));
