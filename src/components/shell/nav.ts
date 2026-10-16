import { CalendarCheck, Dumbbell, LineChart, ListTree, Salad, Settings, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const TABS: NavItem[] = [
  { href: "/", label: "Today", icon: CalendarCheck },
  { href: "/train", label: "Train", icon: Dumbbell },
  { href: "/log", label: "Log", icon: ListTree },
  { href: "/food", label: "Food", icon: Salad },
  { href: "/insights", label: "Insights", icon: LineChart },
];

export const SETTINGS: NavItem = { href: "/settings", label: "Settings", icon: Settings };

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
