/**
 * Icons, area chips, status pills and legends: the shared pieces of the site's visual language
 * (docs/visual-language.md). Server components; no client JavaScript.
 */
import Link from "next/link";
import {
  Accessibility, ArrowRight, Banknote, Bike, Briefcase, Building, Building2, Bus, Calculator, Check, CircleAlert,
  CircleDashed, ClipboardList, Clock, Construction, Droplet, Droplets, FileText, Files, Flag, Flame, Flower, Footprints,
  Gavel, GraduationCap, Hammer, HeartHandshake, HeartPulse, House, IdCard, Landmark, Library, ListChecks, type LucideIcon,
  Map, Medal, MessagesSquare, Minus, Monitor, MonitorPlay, Mountain, Palette, PawPrint, PiggyBank, Scale, School,
  ScrollText, Shield, ShieldPlus, Siren, Sparkles, Sprout, Stamp, Store, Target, Trees, TriangleAlert, Truck, Users, Video, Vote,
} from "lucide-react";
import { areaVisual, bodyIcon, bodySlugFromName, type IconName, STATUS, type StatusKind } from "@/lib/visual";

const ICONS: Record<IconName, LucideIcon> = {
  Landmark, Vote, Gavel, Briefcase, Calculator, Hammer, School, Shield, Flame, Siren, PawPrint, Droplet, Truck, Building2,
  Library, Stamp, Banknote, ClipboardList, Map, Scale, Trees, Footprints, Mountain, Sprout, HeartPulse, HeartHandshake,
  Users, Bike, Flag, House, Store, ScrollText, Flower, IdCard, Medal, Monitor, Palette, Bus, Accessibility, MonitorPlay,
  Building, PiggyBank, GraduationCap, Construction, Droplets, ShieldPlus, TriangleAlert, Clock, Check, ArrowRight, Minus,
  CircleDashed, Target, CircleAlert, ListChecks, Files, FileText, Video, Sparkles, MessagesSquare,
};

/** A Lucide icon by name. Decorative (aria-hidden) unless given a label; the word beside it carries the meaning. */
export function Icon({ name, size = 16, className = "", label, strokeWidth = 1.75 }: {
  name: IconName; size?: number; className?: string; label?: string; strokeWidth?: number;
}) {
  const C = ICONS[name];
  return label
    ? <C size={size} strokeWidth={strokeWidth} className={`shrink-0 ${className}`} role="img" aria-label={label} />
    : <C size={size} strokeWidth={strokeWidth} className={`shrink-0 ${className}`} aria-hidden />;
}

/** The icon for a board or department, by slug (or by its name when that's all a page has). */
export function BodyIcon({ slug, name, size = 16, className = "text-[var(--brand)]" }: {
  slug?: string | null; name?: string | null; size?: number; className?: string;
}) {
  return <Icon name={bodyIcon(slug ?? bodySlugFromName(name))} size={size} className={className} />;
}

/** Icon + board name, optionally linked. Use wherever a board or department is named in a list. */
export function BodyName({ slug, name, href, className = "" }: { slug?: string | null; name: string; href?: string; className?: string }) {
  const inner = (
    <>
      <BodyIcon slug={slug} name={name} size={15} className="text-[var(--brand)]/80" />
      <span>{name}</span>
    </>
  );
  const cls = `inline-flex items-center gap-1.5 ${className}`;
  return href ? <Link href={href} className={`${cls} hover:underline`}>{inner}</Link> : <span className={cls}>{inner}</span>;
}

/** A topic area: its icon on its pale identity tint. Identity only; never used for status. */
export function AreaChip({ area, href, active = false, count, className = "" }: {
  area: { area_id: string; title: string; icon?: string | null; tint?: string | null };
  href?: string; active?: boolean; count?: React.ReactNode; className?: string;
}) {
  const v = areaVisual(area);
  const cls = `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition ${
    active ? "border-[var(--brand)] ring-1 ring-[var(--brand)] text-stone-900" : "border-transparent text-stone-800 hover:border-stone-300"} ${className}`;
  const inner = (
    <>
      <Icon name={v.icon} size={15} className="text-stone-700" />
      <span>{area.title}</span>
      {count !== undefined && <span className="text-stone-500">{count}</span>}
    </>
  );
  return href
    ? <Link href={href} className={cls} style={{ background: v.tint }} aria-current={active ? "true" : undefined}>{inner}</Link>
    : <span className={cls} style={{ background: v.tint }}>{inner}</span>;
}

/** Just the area's icon on its tint, in a small rounded square (card corners, list rows). */
export function AreaMark({ area, size = 28 }: { area: { area_id: string; title: string; icon?: string | null; tint?: string | null }; size?: number }) {
  const v = areaVisual(area);
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-md" style={{ background: v.tint, width: size, height: size }}
      title={area.title}>
      <Icon name={v.icon} size={Math.round(size * 0.58)} className="text-stone-700" label={area.title} />
    </span>
  );
}

const pillStyle = (color: string) => ({
  background: `color-mix(in srgb, ${color} 13%, white)`,
  color: `color-mix(in srgb, ${color} 78%, black)`,
});

/** A status with its color, glyph and word. The label defaults to the status's own ("Done", "Under way"). */
export function StatusPill({ kind, children, className = "" }: { kind: StatusKind; children?: React.ReactNode; className?: string }) {
  const s = STATUS[kind];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${className}`}
      style={kind === "open" ? { border: `1px dashed ${s.color}`, color: "#57534e" } : pillStyle(s.color)}>
      <Icon name={s.icon} size={12} strokeWidth={2.25} />
      {children ?? s.label}
    </span>
  );
}

/** One-line key for a chart or bar that uses status colors: swatch + glyph + word for each. */
export function Legend({ items, className = "" }: { items: { kind: StatusKind; label: string }[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600 ${className}`} aria-label="Key">
      {items.map((x) => (
        <li key={x.kind + x.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm text-white"
            style={x.kind === "open" ? { border: `1px dashed ${STATUS.open.color}` } : { background: STATUS[x.kind].color }}>
            {x.kind !== "open" && <Icon name={STATUS[x.kind].icon} size={10} strokeWidth={3} />}
          </span>
          {x.label}
        </li>
      ))}
    </ul>
  );
}

/** Money: ink with a banknote glyph, never green (green means done). */
export function MoneyTag({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-800 ${className}`}>
      <Icon name="Banknote" size={13} className="text-stone-600" />{children}
    </span>
  );
}

/** "Select Board goal": the brand accent with a target glyph, the same on every page. */
export function GoalTag({ children = "Select Board goal", className = "" }: { children?: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${className}`}
      style={{ background: "color-mix(in srgb, var(--accent) 16%, white)", color: "color-mix(in srgb, var(--accent) 45%, black)" }}>
      <Icon name="Target" size={13} />{children}
    </span>
  );
}
