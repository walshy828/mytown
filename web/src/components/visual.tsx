/**
 * Icons, area chips, status pills and legends: the shared pieces of the site's visual language
 * (docs/visual-language.md). Server components; no client JavaScript.
 */
import Link from "next/link";
import {
  Accessibility, Tv, Network, HandCoins, ArrowRight, CalendarDays, TrendingUp, Milestone, BookOpen, SearchCheck, NotebookPen, Handshake, Tag, Megaphone, PartyPopper, Newspaper, Image, File, Circle, CircleHelp, Banknote, Bike, Briefcase, Building, Building2, Bus, Calculator, Check, CircleAlert,
  CircleDashed, Mail, ClipboardList, Clock, Construction, ExternalLink, Droplet, Droplets, FileText, Files, Flag, Flame, Flower, Footprints,
  Gavel, GraduationCap, Hammer, HeartHandshake, HeartPulse, House, IdCard, Landmark, Library, ListChecks, type LucideIcon,
  Map, Medal, MessagesSquare, Minus, Monitor, MonitorPlay, Mountain, Palette, PawPrint, PiggyBank, Scale, School,
  Presentation, UserPlus, X, CalendarClock, Hourglass, MapPin, History, Download, Pause, Play, Server, Pin, PinOff, ArrowUp, Maximize2, Minimize2,
  ChevronRight, ChevronDown, Rss, LogIn, LogOut, PencilLine, EyeOff, Trash2, Undo2, UserCheck, ScrollText, Shield, ShieldPlus, Siren, Menu, Search, Settings, Inbox, ArrowLeft, Sparkles, Sprout, Stamp, Store, Target, Trees, TriangleAlert, Truck, Users, Video, Vote,
} from "lucide-react";
import { areaVisual, bodyIcon, bodySlugFromName, type IconName, parseVote, STATUS, type StatusKind } from "@/lib/visual";

const ICONS: Record<IconName, LucideIcon> = {
  Landmark, Rss, Vote, Gavel, Briefcase, Calculator, Hammer, School, Shield, Flame, Siren, PawPrint, Droplet, Truck, Building2,
  Library, Stamp, Banknote, ClipboardList, Map, Scale, Trees, Footprints, Mountain, Sprout, HeartPulse, HeartHandshake,
  Users, Mail, Bike, Flag, House, Store, ScrollText, Flower, IdCard, Medal, Monitor, Palette, Bus, Accessibility, MonitorPlay, Tv, Network, HandCoins,
  Building, CalendarDays, TrendingUp, Milestone, BookOpen, SearchCheck, NotebookPen, Handshake, Tag, Megaphone, PartyPopper, Newspaper, Image, File, Circle, CircleHelp, PiggyBank, GraduationCap, Construction, Droplets, ShieldPlus, TriangleAlert, Clock, Check, ArrowRight, Minus,
  CircleDashed, Target, CircleAlert, ListChecks, Files, FileText, Video, Sparkles, MessagesSquare, ChevronRight, ChevronDown, ExternalLink,
  LogIn, LogOut, PencilLine, EyeOff, Trash2, Undo2, UserCheck,
  Presentation, UserPlus, X, CalendarClock, Hourglass, MapPin, History, Download, Pause, Play, Server, Pin, PinOff,
  ArrowUp, Maximize2, Minimize2, Menu, Search, Settings, Inbox, ArrowLeft,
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
  color: `color-mix(in srgb, ${color} 60%, black)`,   // ≥ 4.5:1 on the pill for every status (checked in Phase 5)
});

/** A status with its color, glyph and word. The label defaults to the status's own ("Done", "Under way"). */
export function StatusPill({ kind, children, className = "", icon }: { kind: StatusKind; children?: React.ReactNode; className?: string; icon?: IconName }) {
  const s = STATUS[kind];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${className}`}
      style={kind === "open" ? { border: `1px dashed ${s.color}`, color: "#57534e" } : pillStyle(s.color)}>
      <Icon name={icon ?? s.icon} size={12} strokeWidth={2.25} />
      {children ?? s.label}
    </span>
  );
}

/** One-line key for a chart or bar that uses status colors: swatch + glyph + word for each. */
export function Legend({ items, className = "" }: { items: { kind: StatusKind; label: string; icon?: IconName }[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600 ${className}`} aria-label="Key">
      {items.map((x) => (
        <li key={x.kind + x.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm text-white"
            style={x.kind === "open" ? { border: `1px dashed ${STATUS.open.color}` } : { background: STATUS[x.kind].color }}>
            {x.kind !== "open" && <Icon name={x.icon ?? STATUS[x.kind].icon} size={10} strokeWidth={3} />}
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

/** "Select Board → Advisory Committee → Town Meeting": each body with its icon, joined by arrows. */
export function BodyChain({ names, className = "" }: { names: string[]; className?: string }) {
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 ${className}`}>
      {names.map((n, i) => (
        <span key={n + i} className="inline-flex items-center gap-1.5">
          {i > 0 && <Icon name="ArrowRight" size={12} className="text-stone-400" />}
          <BodyName name={n} />
        </span>
      ))}
    </span>
  );
}

/** What a meeting has, in a fixed order, so the columns line up down a list. */
export const ATTACHMENTS: { key: "agenda" | "packet" | "minutes" | "video" | "summary"; icon: IconName; label: string }[] = [
  { key: "agenda", icon: "ListChecks", label: "Agenda" },
  { key: "packet", icon: "Files", label: "Packet" },
  { key: "minutes", icon: "FileText", label: "Minutes" },
  { key: "video", icon: "Video", label: "Video" },
  { key: "summary", icon: "Sparkles", label: "AI summary" },
];
export type AttachmentKey = (typeof ATTACHMENTS)[number]["key"];

export type AttachmentLink = { href: string; external?: boolean; label?: string };

/** A meeting's attachments as a row of icons: dark when present, faint when not (so "no minutes yet" shows).
 *  Icon-only, so the words are in the label and the page shows AttachmentLegend once above the list.
 *  With `links`, each present icon opens that file (agenda, packet, minutes, video, summary) in one click. */
export function AttachmentIcons({ has, links, className = "" }: {
  has: Set<AttachmentKey>; links?: Partial<Record<AttachmentKey, AttachmentLink>>; className?: string;
}) {
  const present = ATTACHMENTS.filter((a) => has.has(a.key)).map((a) => a.label.toLowerCase());
  if (!links) {
    return (
      <span className={`inline-flex items-center gap-1.5 ${className}`} role="img"
        aria-label={present.length ? `Has ${present.join(", ")}` : "Nothing posted yet"}
        title={present.length ? `Has: ${present.join(", ")}` : "Nothing posted yet"}>
        {ATTACHMENTS.map((a) => <Icon key={a.key} name={a.icon} size={15} className={has.has(a.key) ? "text-stone-600" : "text-stone-200"} />)}
      </span>
    );
  }
  const missing = ATTACHMENTS.filter((a) => !has.has(a.key)).map((a) => a.label.toLowerCase());
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`}>
      {ATTACHMENTS.map((a) => {
        const l = has.has(a.key) ? links[a.key] : undefined;
        if (!l) return <span key={a.key} className="p-1"><Icon name={a.icon} size={15} className={has.has(a.key) ? "text-stone-600" : "text-stone-200"} /></span>;
        const label = l.label ?? `Open ${a.label.toLowerCase()}`;
        return (
          <a key={a.key} href={l.href} aria-label={label} title={label}
            {...(l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            className="rounded p-1 text-stone-600 hover:bg-[var(--brand)]/10 hover:text-[var(--brand)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]">
            <Icon name={a.icon} size={15} />
          </a>
        );
      })}
      {missing.length > 0 && <span className="sr-only">Not posted: {missing.join(", ")}</span>}
    </span>
  );
}

export function AttachmentLegend({ className = "", clickable = false }: { className?: string; clickable?: boolean }) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500 ${className}`} aria-label="Key">
      {ATTACHMENTS.map((a) => <li key={a.key} className="inline-flex items-center gap-1"><Icon name={a.icon} size={13} className="text-stone-600" />{a.label}</li>)}
      <li className="inline-flex items-center gap-1"><Icon name="FileText" size={13} className="text-stone-200" />Faint: not posted</li>
      {clickable && <li className="text-stone-400">Click an icon to open it</li>}
    </ul>
  );
}

/** A vote as one dot per member (green yes, red no, grey abstain) with the words beside it. Text only if there's no tally. */
export function VoteDots({ vote, className = "" }: { vote: string; className?: string }) {
  const v = parseVote(vote);
  const dot = (c: string, k: string) => <span key={k} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />;
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      {v && (
        <span className="inline-flex items-center gap-[3px]" role="img"
          aria-label={`${v.yes} yes, ${v.no} no${v.abstain ? `, ${v.abstain} abstaining` : ""}`}>
          {Array.from({ length: v.yes }, (_, i) => dot(STATUS.done.color, `y${i}`))}
          {Array.from({ length: v.no }, (_, i) => dot(STATUS.urgent.color, `n${i}`))}
          {Array.from({ length: v.abstain }, (_, i) => dot(STATUS.quiet.color, `a${i}`))}
        </span>
      )}
      <span>{vote}</span>
    </span>
  );
}

/** A small section heading with its icon (meeting pages, summaries). */
export function IconHeading({ icon, children, className = "" }: { icon: IconName; children: React.ReactNode; className?: string }) {
  return <h3 className={`flex items-center gap-1.5 font-semibold ${className}`}><Icon name={icon} size={16} className="text-[var(--brand)]" />{children}</h3>;
}
