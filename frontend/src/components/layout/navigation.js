import { ArrowDownWideNarrow, BriefcaseBusiness, CalendarDays, LayoutDashboard, ListTodo, Settings } from 'lucide-react';

// `to` is set only for pages that exist. Items without it are upcoming
// features: they are shown as disabled, never as links.
// `group` arranges the sidebar: Workspace, Plan, then Account at the bottom.
export const NAV_ITEMS = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, group: 'Workspace' },
  { label: 'Applications', to: '/applications', icon: BriefcaseBusiness, group: 'Workspace' },
  { label: 'Priorities', to: '/priorities', icon: ArrowDownWideNarrow, group: 'Plan' },
  { label: 'Action Center', to: '/actions', icon: ListTodo, group: 'Plan' },
  { label: 'Calendar', to: '/calendar', icon: CalendarDays, group: 'Plan' },
  { label: 'Settings', to: '/settings', icon: Settings, group: 'Account' },
];
