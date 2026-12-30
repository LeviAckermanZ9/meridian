import Link from "next/link";
import { Desk } from "@/components/desk/desk";

export const metadata = { title: "Meridian | Close-approach desk" };

export default function Page() {
  return (
    <div className="flex h-dvh flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border bg-card px-3 py-1 text-xs text-muted-foreground">
        <Link href="/" className="text-foreground hover:underline">← Back to Meridian</Link>
        <span className="truncate">Archived demo using orbital data from 9 Dec 2026</span>
      </div>
      <Desk />
    </div>
  );
}
