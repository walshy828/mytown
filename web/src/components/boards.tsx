import { Icon } from "@/components/visual";
import type { Selection } from "@/lib/boards";
import type { IconName } from "@/lib/visual";

const SEL_ICON: Record<Selection["key"], IconName> = { elected: "Vote", appointed: "UserCheck", mixed: "Users", ex_officio: "IdCard", unknown: "CircleHelp" };

/** How a board's seats are filled, as icon + words. */
export function SelectionTag({ s, size = 13 }: { s: Selection; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-stone-600">
      <Icon name={SEL_ICON[s.key]} size={size} className="text-[var(--brand)]" />{s.label}
    </span>
  );
}

