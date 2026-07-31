import { TimerScreen } from "@/components/TimerScreen";
import { parseOverrides, type Durations } from "@/lib/timer/machine";

// Server Component (Next 16): searchParams arrive as a Promise and are parsed
// on the server into plain numbers, so the client tree below never touches
// useSearchParams and the whole timer screen can stay a pure client leaf.

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const search = new URLSearchParams();
  if (typeof sp.focus === "string") search.set("focus", sp.focus);
  if (typeof sp.break === "string") search.set("break", sp.break);
  if (typeof sp.long === "string") search.set("long", sp.long);
  const durations: Durations = parseOverrides(search.toString());
  return <TimerScreen durations={durations} />;
}