"use client";

// Persistent application shell: sidebar, header, global search, branch selector.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  LayoutDashboard, Users, UserPlus, Building2, CalendarCheck, Fingerprint, CalendarDays, CalendarHeart, Wallet,
  FileText, Mails, Boxes, Bell, BarChart3, Settings, ScrollText, PanelLeftClose,
  PanelLeftOpen, Search, Plus, ChevronDown, LogOut, RefreshCcw, UserCog, MapPin,
  ShieldCheck, UserCheck, Eye, Undo2, Briefcase, Download,
} from "lucide-react";
import { AccountSelectorModal, type AccountOption } from "@/components/account-selector-modal";
import { useStore } from "@/lib/data/store";
import { ROLE_LABELS, BRANCHES, type Role } from "@/lib/data/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "sonner";
import { EmployeeAvatar } from "@/components/shared";
import { MobileNavBar } from "@/components/mobile-nav";
import { usePwa } from "@/components/pwa-install-prompt";

interface NavItem { to: string; label: string; icon: typeof Users; roles: Role[] }
interface NavGroup { group: string; items: NavItem[] }

const ALL: Role[] = ["super_admin", "hr_admin", "manager", "employee"];
const A_H: Role[] = ["super_admin", "hr_admin"];

export const NAV: NavGroup[] = [
  { group: "Workspace", items: [{ to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL }] },
  {
    group: "People",
    items: [
      { to: "/employees", label: "Employees", icon: Users, roles: ["super_admin", "hr_admin", "manager"] },
      { to: "/onboarding", label: "Onboarding & Exit", icon: UserPlus, roles: A_H },
      { to: "/organization", label: "Organization", icon: Building2, roles: ["super_admin", "hr_admin", "manager"] },
    ],
  },
  {
    group: "Time & Attendance",
    items: [
      { to: "/attendance", label: "Attendance", icon: CalendarCheck, roles: ALL },
      { to: "/attendance/confirm", label: "Confirm Attendance", icon: ShieldCheck, roles: ALL },
      { to: "/biometric", label: "Biometric Mapping", icon: Fingerprint, roles: A_H },
      { to: "/leave", label: "Leave Management", icon: CalendarDays, roles: ALL },
      { to: "/holidays", label: "Holidays", icon: CalendarHeart, roles: ALL },
    ],
  },
  { group: "Finance", items: [{ to: "/payroll", label: "Payroll", icon: Wallet, roles: ALL }] },
  {
    group: "Operations",
    items: [
      { to: "/documents", label: "Documents", icon: FileText, roles: ALL },
      { to: "/mail", label: "Mail Log", icon: Mails, roles: A_H },
      { to: "/assets", label: "Assets", icon: Boxes, roles: ALL },
      { to: "/notifications", label: "Notifications", icon: Bell, roles: ALL },
    ],
  },
  { group: "Insights", items: [{ to: "/analytics", label: "Analytics & Reports", icon: BarChart3, roles: ["super_admin", "hr_admin", "manager"] }] },
  {
    group: "Administration",
    items: [
      { to: "/admin", label: "Administration & Settings", icon: Settings, roles: ["super_admin"] },
      { to: "/audit-logs", label: "Audit Logs", icon: ScrollText, roles: ["super_admin"] },
    ],
  },
];

export const BREADCRUMBS: Record<string, string[]> = {
  "/dashboard": ["Workspace", "Dashboard"],
  "/employees": ["People", "Employees"],
  "/onboarding": ["People", "Onboarding & Exit"],
  "/organization": ["People", "Organization"],
  "/attendance": ["Time & Attendance", "Attendance"],
  "/attendance/confirm": ["Time & Attendance", "Monthly Confirmation"],
  "/biometric": ["Time & Attendance", "Biometric Mapping"],
  "/leave": ["Time & Attendance", "Leave Management"],
  "/holidays": ["Time & Attendance", "Holidays"],
  "/payroll": ["Finance", "Payroll"],
  "/documents": ["Operations", "Documents"],
  "/mail": ["Operations", "Mail Log"],
  "/assets": ["Operations", "Assets"],
  "/notifications": ["Operations", "Notifications"],
  "/analytics": ["Insights", "Analytics & Reports"],
  "/admin": ["Administration", "Administration & Settings"],
  "/audit-logs": ["Administration", "Audit Logs"],
};

import { RenDeskLogo } from "@/components/logo";

export { RenDeskLogo as OfficeFlowLogo, RenDeskLogo };

const RESIGNED_ALLOWED_PREFIXES = ["/payroll", "/documents"];

function isAllowedRouteForResigned(pathname: string): boolean {
  return RESIGNED_ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/")
  );
}

function useIsResignedUser(): boolean {
  const { session, data } = useStore();
  if (!session || session.role === "super_admin") return false;
  const myId = session.employeeId || session.userId;
  const myEmp = myId ? data.employees.find((e) => e.id === myId) : undefined;
  return myEmp?.status === "Resigned" || session.employeeStatus === "Resigned";
}

function SidebarContent({ collapsed, onNavigate, mobile }: { collapsed: boolean; onNavigate?: () => void; mobile?: boolean }) {
  const { session } = useStore();
  const role = session?.role;
  const isResigned = useIsResignedUser();
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className={cn("flex items-center gap-2.5 border-b border-border px-4 py-4", collapsed && !mobile && "justify-center px-2")}>
        <RenDeskLogo size={34} />
        {(!collapsed || mobile) && (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-foreground">
              Ren<span className="text-primary font-semibold">Desk</span>
            </p>
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Workplace OS</p>
          </div>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto px-2 py-3 scrollbar-thin">
        {NAV.map((g) => {
          const items = g.items
            .filter((i) => i.roles.includes(role as Role))
            .filter((i) => !isResigned || i.to === "/payroll" || i.to === "/documents");
          if (!items.length) return null;
          return (
            <div key={g.group} className="mb-3">
              {(!collapsed || mobile) && <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{g.group}</p>}
              {collapsed && !mobile && <div className="mx-2 mb-2 border-t border-border" />}
              {items.map((i) => {
                const active = pathname === i.to || pathname.startsWith(i.to + "/");
                const displayLabel = isResigned && i.to === "/payroll" ? "My Payslips" : i.label;
                const link = (
                  <Link
                    href={i.to}
                    onClick={onNavigate}
                    className={cn(
                      "mb-0.5 flex items-center gap-2.5 rounded-md px-2 py-2 text-[13px] font-medium transition-colors",
                      active ? "bg-sidebar-accent text-primary" : "text-foreground/80 hover:bg-sidebar-accent/60 hover:text-foreground",
                      collapsed && !mobile && "justify-center px-0",
                    )}
                  >
                    <i.icon className="h-4 w-4 shrink-0" />
                    {(!collapsed || mobile) && <span className="truncate">{displayLabel}</span>}
                  </Link>
                );
                return collapsed && !mobile ? (
                  <Tooltip key={i.to}>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right">{displayLabel}</TooltipContent>
                  </Tooltip>
                ) : (
                  <div key={i.to}>{link}</div>
                );
              })}
            </div>
          );
        })}
      </nav>
      <ProfileArea collapsed={collapsed && !mobile} />
    </div>
  );
}

function ProfileArea({ collapsed }: { collapsed: boolean }) {
  const { session, emp, signOut, switchRole } = useStore();
  const isResigned = useIsResignedUser();
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [targetRoleForModal, setTargetRoleForModal] = useState<Role | null>(null);

  if (!session) return null;

  const foundEmp = emp(session.userId ?? "");
  const me = foundEmp || {
    id: session.userId || (session.role === "super_admin" ? "ADM-001" : "USER"),
    name: session.name || (session.role === "super_admin" ? "Super Admin" : "User"),
    workEmail: session.email || (session.role === "super_admin" ? "superadmin@gvkedutech.com" : ""),
    designation: session.role === "super_admin" ? "Super Administrator" : "Staff",
  };

  const originalRole: Role = (session.originalRole || session.role) as Role;

  const handleSwitchAccount = async (targetRole: Role, targetAccount?: AccountOption) => {
    try {
      const res = await fetch("/api/auth/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetRole,
          targetUserId: targetAccount?.employeeId || targetAccount?.userId,
          targetEmail: targetAccount?.email,
          targetName: targetAccount?.name,
        }),
      });

      const resData = await res.json();
      if (!res.ok) {
        toast.error(resData.error || "Failed to switch account");
        return;
      }

      if (targetAccount) {
        switchRole(targetRole, {
          userId: targetAccount.employeeId || targetAccount.userId,
          name: targetAccount.name,
          email: targetAccount.email,
          role: targetRole,
        });
      } else {
        switchRole(targetRole);
      }

      toast.success(
        targetAccount
          ? `Switched to ${targetAccount.name} (${ROLE_LABELS[targetRole]})`
          : `Switched to ${ROLE_LABELS[targetRole]}`
      );
      router.push("/dashboard");
      router.refresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to switch account");
    }
  };

  const handleOpenAccountModal = (r: Role) => {
    setTargetRoleForModal(r);
    setModalOpen(true);
  };

  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
      });
    } catch {}
    signOut();
    toast.info("Signed out");
    window.location.replace("/login");
  };

  const menu = (
    <DropdownMenuContent side="top" align="start" className="w-64">
      <DropdownMenuLabel>
        <p className="text-xs font-semibold truncate">{me.name}</p>
        <p className="truncate text-[11px] font-normal text-muted-foreground">{me.workEmail}</p>
        <p className="text-[10px] font-medium text-primary mt-0.5">{ROLE_LABELS[session.role]} ({me.id})</p>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />

      {/* SUPER ADMIN SWITCHING LOGIC */}
      {originalRole === "super_admin" && (
        <>
          {session.role !== "super_admin" && (
            <>
              <DropdownMenuItem
                onClick={() => handleSwitchAccount("super_admin")}
                className="text-primary font-medium focus:bg-primary/10"
              >
                <Undo2 className="mr-2 h-3.5 w-3.5" /> Return to Super Admin
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Switch Account
          </DropdownMenuLabel>
          <DropdownMenuItem onClick={() => handleOpenAccountModal("hr_admin")}>
            <UserCog className="mr-2 h-3.5 w-3.5 text-blue-600" /> Switch to HR Admin...
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleOpenAccountModal("manager")}>
            <Briefcase className="mr-2 h-3.5 w-3.5 text-amber-600" /> Switch to Manager...
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleOpenAccountModal("employee")}>
            <Users className="mr-2 h-3.5 w-3.5 text-emerald-600" /> Switch to Employee...
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}

      {/* HR ADMIN SWITCHING LOGIC */}
      {!isResigned && originalRole === "hr_admin" && (
        <>
          {session.role === "hr_admin" ? (
            <DropdownMenuItem
              onClick={() => handleSwitchAccount("employee")}
              className="text-emerald-700 dark:text-emerald-300 font-medium"
            >
              <UserCheck className="mr-2 h-3.5 w-3.5" /> Switch to My Employee Account
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onClick={() => handleSwitchAccount("hr_admin")}
              className="text-primary font-medium"
            >
              <ShieldCheck className="mr-2 h-3.5 w-3.5" /> Switch back to HR Admin
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
        </>
      )}

      {/* MANAGER SWITCHING LOGIC */}
      {!isResigned && originalRole === "manager" && (
        <>
          {session.role === "manager" ? (
            <DropdownMenuItem
              onClick={() => handleSwitchAccount("employee")}
              className="text-emerald-700 dark:text-emerald-300 font-medium"
            >
              <UserCheck className="mr-2 h-3.5 w-3.5" /> Switch to My Employee Account
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onClick={() => handleSwitchAccount("manager")}
              className="text-amber-700 dark:text-amber-300 font-medium"
            >
              <Briefcase className="mr-2 h-3.5 w-3.5" /> Switch back to Manager
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
        </>
      )}

      {/* REGULAR EMPLOYEE: NO SWITCH OPTIONS ARE RENDERED */}

      {isResigned ? (
        <>
          <DropdownMenuItem asChild>
            <Link href="/documents">My Documents</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/payroll">My Payslips</Link>
          </DropdownMenuItem>
        </>
      ) : (
        <>
          <DropdownMenuItem asChild>
            <Link href={`/employees/${me.id}`}>My profile</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/notifications">Notifications</Link>
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={handleSignOut} className="text-danger focus:bg-danger/10">
        <LogOut className="mr-2 h-3.5 w-3.5" /> Sign out
      </DropdownMenuItem>
    </DropdownMenuContent>
  );

  return (
    <>
      <div className={cn("border-t border-border p-3", collapsed && "px-2")}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className={cn("flex w-full items-center gap-2.5 rounded-md p-1.5 text-left hover:bg-sidebar-accent/60", collapsed && "justify-center")}>
              <EmployeeAvatar id={me.id} name={me.name} size={30} />
              {!collapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-foreground">{me.name}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">{ROLE_LABELS[session.role]}</span>
                </span>
              )}
              {!collapsed && <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
            </button>
          </DropdownMenuTrigger>
          {menu}
        </DropdownMenu>
      </div>

      <AccountSelectorModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        targetRole={targetRoleForModal}
        onSelectAccount={(acc) => {
          if (targetRoleForModal) {
            handleSwitchAccount(targetRoleForModal, acc);
          }
        }}
      />
    </>
  );
}

function GlobalSearch() {
  const { data } = useStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const results = useMemo(() => {
    if (q.trim().length < 2) return [];
    const t = q.toLowerCase();
    const out: { label: string; sub: string; category: string; to: string }[] = [];
    for (const e of data.employees.slice(0, 60)) {
      if (e.name.toLowerCase().includes(t) || e.id.toLowerCase().includes(t) || e.workEmail.includes(t))
        out.push({ label: e.name, sub: `${e.id} · ${e.designation}`, category: "Employees", to: `/employees/${e.id}` });
    }
    for (const d of data.documents) {
      if (d.name.toLowerCase().includes(t)) out.push({ label: d.name, sub: d.category, category: "Documents", to: "/documents" });
    }
    for (const a of data.assets) {
      if (a.name.toLowerCase().includes(t) || a.id.toLowerCase().includes(t)) out.push({ label: `${a.id} ${a.name}`, sub: a.category, category: "Assets", to: "/assets" });
    }
    for (const m of data.mail) {
      if (m.subject.toLowerCase().includes(t) || m.refNo.toLowerCase().includes(t)) out.push({ label: m.subject, sub: m.refNo, category: "Mail Log", to: "/mail" });
    }
    return out.slice(0, 12);
  }, [q, data]);

  return (
    <div className="relative hidden w-64 lg:block">
      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={q}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        placeholder="Search employees, documents, assets…"
        className="h-8 rounded-md bg-background pl-8 text-xs"
      />
      {open && results.length > 0 && (
        <div className="absolute left-0 top-9 z-50 w-[380px] overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
          {results.map((r, i) => (
            <button
              key={i}
              onMouseDown={() => { router.push(r.to); setQ(""); }}
              className="flex w-full items-center justify-between gap-2 border-b border-border/60 px-3 py-2 text-left last:border-0 hover:bg-blue-soft/60"
            >
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium text-foreground">{r.label}</span>
                <span className="block truncate text-[10px] text-muted-foreground">{r.sub}</span>
              </span>
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{r.category}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BranchSelector() {
  const { prefs, setPref, session } = useStore();
  const canAll = session?.role === "super_admin" || session?.role === "hr_admin";
  return (
    <div className="hidden items-center gap-1.5 sm:flex">
      <MapPin className="hidden h-3.5 w-3.5 text-muted-foreground md:block" />
      <Select value={prefs.branch} onValueChange={(v) => setPref({ branch: v as typeof prefs.branch })}>
        <SelectTrigger className="h-8 w-[140px] text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="All Branches" disabled={!canAll}>
            All Branches
          </SelectItem>
          {BRANCHES.map((b) => (
            <SelectItem key={b} value={b}>{b}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function QuickCreate() {
  const router = useRouter();
  const { session } = useStore();
  const role = session?.role;
  const isAdmin = role === "super_admin" || role === "hr_admin";
  const isManager = role === "manager";

  const allItems: { label: string; to: string; search?: Record<string, string>; allowed: boolean }[] = [
    { label: "Add Employee", to: "/employees", search: { open: "add" }, allowed: isAdmin },
    { label: "Add Manual Biometric", to: "/attendance", search: { open: "manual" }, allowed: isAdmin || isManager },
    { label: "Record Attendance Correction", to: "/attendance", search: { open: "correction" }, allowed: true },
    { label: "Process Payroll", to: "/payroll", search: { open: "run" }, allowed: isAdmin },
    { label: "Upload Document", to: "/documents", search: { open: "upload" }, allowed: true },
    { label: "View Approvals", to: "/leave", search: { tab: "approvals" }, allowed: isAdmin || isManager },
  ];

  const items = allItems.filter((i) => i.allowed);
  if (!items.length) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="h-8 gap-1.5 text-xs">
          <Plus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Quick create</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">Create</DropdownMenuLabel>
        {items.map((i) => (
          <DropdownMenuItem
            key={i.label}
            onClick={() => {
              const qs = i.search ? "?" + new URLSearchParams(i.search).toString() : "";
              router.push(i.to + qs);
            }}
          >
            {i.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NotificationsBell() {
  const { data } = useStore();
  const router = useRouter();
  const unread = data.notifications.filter((n) => !n.read).length;
  return (
    <button
      onClick={() => router.push("/notifications")}
      className="relative flex h-8 w-8 items-center justify-center rounded-md text-foreground/80 hover:bg-muted"
      aria-label={`Notifications, ${unread} unread`}
    >
      <Bell className="h-4 w-4" />
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white">
          {unread}
        </span>
      )}
    </button>
  );
}

function UserMenu() {
  const { session, emp, signOut, switchRole } = useStore();
  const isResigned = useIsResignedUser();
  const router = useRouter();
  if (!session) return null;
  const foundEmp = emp(session.userId ?? "");
  const me = foundEmp || {
    id: session.userId || "ADM-001",
    name: session.name || (session.role === "super_admin" ? "Super Admin" : "User"),
    designation: session.role === "super_admin" ? "Super Administrator" : ROLE_LABELS[session.role],
  };
  const originalRole = (session.originalRole || session.role) as Role;

  const handleQuickSwitch = async (targetRole: Role) => {
    try {
      const res = await fetch("/api/auth/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetRole }),
      });
      if (res.ok) {
        switchRole(targetRole);
        toast.success(
          targetRole === "employee"
            ? "Switched to My Employee Account"
            : `Switched back to ${ROLE_LABELS[targetRole]}`
        );
        router.push("/dashboard");
        router.refresh();
      }
    } catch {}
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-2 rounded-md p-1 hover:bg-muted" aria-label="Account menu">
          <EmployeeAvatar id={me.id} name={me.name} size={28} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <p className="text-xs font-semibold truncate">{me.name}</p>
          <p className="text-[11px] font-normal text-muted-foreground truncate">{ROLE_LABELS[session.role]}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {!isResigned && originalRole === "manager" && (
          <DropdownMenuItem onClick={() => handleQuickSwitch(session.role === "manager" ? "employee" : "manager")}>
            {session.role === "manager" ? "Switch to Employee Account" : "Switch back to Manager"}
          </DropdownMenuItem>
        )}
        {!isResigned && originalRole === "hr_admin" && (
          <DropdownMenuItem onClick={() => handleQuickSwitch(session.role === "hr_admin" ? "employee" : "hr_admin")}>
            {session.role === "hr_admin" ? "Switch to Employee Account" : "Switch back to HR Admin"}
          </DropdownMenuItem>
        )}
        {originalRole === "super_admin" && session.role !== "super_admin" && (
          <DropdownMenuItem onClick={() => handleQuickSwitch("super_admin")}>
            Return to Super Admin
          </DropdownMenuItem>
        )}
        {isResigned ? (
          <>
            <DropdownMenuItem asChild>
              <Link href="/documents">My Documents</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/payroll">My Payslips</Link>
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuItem asChild>
              <Link href="/notifications">Notifications</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href={`/employees/${me.id}`}>My profile</Link>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-rose-600 focus:bg-rose-500/10"
          onClick={async () => {
            try {
              await fetch("/api/auth/logout", {
                method: "POST",
                cache: "no-store",
                credentials: "same-origin",
              });
            } catch {}
            signOut();
            window.location.replace("/login");
          }}
        >
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { prefs, setPref, session, emp, switchRole } = useStore();
  const { isInstallable, isStandalone, promptInstall } = usePwa();
  const router = useRouter();
  const pathname = usePathname();
  const crumbs = BREADCRUMBS[pathname] ?? (pathname.startsWith("/employees/") ? ["People", "Employees", "Profile"] : ["RenDesk", "Workspace"]);

  const originalRole = (session?.originalRole || session?.role) as Role;
  const isResigned = useIsResignedUser();
  const isEmployee = session?.role === "employee";
  const isSuperAdminImpersonating = originalRole === "super_admin" && session?.role !== "super_admin";
  const isHrInEmployeeMode = originalRole === "hr_admin" && session?.role === "employee";
  const isManagerInEmployeeMode = originalRole === "manager" && session?.role === "employee";

  const me = emp(session?.userId ?? "") || {
    id: session?.userId || "User",
    name: session?.name || "User",
  };

  const handleReturnToRole = async (targetRole: Role) => {
    try {
      await fetch("/api/auth/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetRole }),
      });
      switchRole(targetRole);
      toast.success(
        targetRole === "super_admin"
          ? "Returned to Super Admin"
          : targetRole === "hr_admin"
          ? "Returned to HR Admin"
          : "Returned to Manager"
      );
      router.push("/dashboard");
      router.refresh();
    } catch {}
  };

  return (
    <TooltipProvider delayDuration={100}>
      <div className="flex">
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-40 hidden border-r border-border transition-all duration-200 lg:block",
            prefs.sidebarCollapsed ? "w-[72px]" : "w-[250px]",
          )}
        >
          <SidebarContent collapsed={prefs.sidebarCollapsed} />
        </aside>
        <div className={cn("flex min-h-screen w-full min-w-0 flex-col transition-all duration-200", prefs.sidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-[250px]")}>
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur">
            <div className="flex items-center gap-2 lg:hidden">
              <RenDeskLogo size={26} />
              <span className="text-sm font-bold tracking-tight text-foreground">
                {crumbs[crumbs.length - 1] === "Dashboard" ? (
                  <>
                    Ren<span className="text-primary font-semibold">Desk</span>
                  </>
                ) : (
                  crumbs[crumbs.length - 1]
                )}
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="hidden h-8 w-8 lg:flex"
              onClick={() => setPref({ sidebarCollapsed: !prefs.sidebarCollapsed })}
              aria-label="Toggle sidebar"
            >
              {prefs.sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>
            <nav aria-label="Breadcrumb" className="hidden items-center gap-1 text-xs text-muted-foreground md:flex">
              {crumbs.map((c, i) => (
                <span key={i} className={cn(i === crumbs.length - 1 && "font-medium text-foreground")}>
                  {c}{i < crumbs.length - 1 && <span className="mx-1">/</span>}
                </span>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              {isInstallable && !isStandalone && (
                <button
                  onClick={promptInstall}
                  className="flex items-center gap-1.5 rounded-full bg-primary/10 hover:bg-primary/20 text-primary px-2.5 py-1 text-xs font-semibold lg:hidden active:scale-95 transition-transform border border-primary/20 shadow-sm"
                  title="Install RenDesk Native App"
                >
                  <Download className="h-3.5 w-3.5 animate-bounce" />
                  <span className="text-[11px]">Install App</span>
                </button>
              )}
              {!isEmployee && !isResigned && <GlobalSearch />}
              {!isEmployee && !isResigned && <BranchSelector />}
              {!isResigned && <NotificationsBell />}
              {!isEmployee && !isResigned && <QuickCreate />}
              <UserMenu />
            </div>
          </header>

          {isResigned && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-500/25 bg-rose-500/10 px-4 py-2 text-xs font-medium text-rose-900 dark:text-rose-200">
              <span>
                <strong>Resigned Account:</strong> Access is restricted strictly to your <strong>Payslips</strong> and <strong>Documents</strong> (including your HR-verified Experience Letter).
              </span>
              <div className="flex items-center gap-2">
                <Link href="/documents" className="underline font-semibold hover:opacity-80">Documents</Link>
                <span>·</span>
                <Link href="/payroll" className="underline font-semibold hover:opacity-80">Payslips</Link>
              </div>
            </div>
          )}

          {isSuperAdminImpersonating && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <span>
                  Viewing system as <strong>{ROLE_LABELS[session?.role || "employee"]}</strong>: <strong>{me.name}</strong> ({me.id})
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-amber-500/40 bg-background text-xs font-semibold hover:bg-amber-500/20"
                onClick={() => handleReturnToRole("super_admin")}
              >
                <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Return to Super Admin
              </Button>
            </div>
          )}

          {isHrInEmployeeMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-500/30 bg-blue-500/10 px-4 py-2 text-xs font-medium text-blue-900 dark:text-blue-200">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <span>
                  Viewing your personal <strong>Employee Account</strong> ({me.name} · {me.id})
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-blue-500/40 bg-background text-xs font-semibold hover:bg-blue-500/20"
                onClick={() => handleReturnToRole("hr_admin")}
              >
                <ShieldCheck className="mr-1.5 h-3.5 w-3.5" /> Switch back to HR Admin
              </Button>
            </div>
          )}

          {isManagerInEmployeeMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <span>
                  Viewing your personal <strong>Employee Account</strong> ({me.name} · {me.id})
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-amber-500/40 bg-background text-xs font-semibold hover:bg-amber-500/20"
                onClick={() => handleReturnToRole("manager")}
              >
                <Briefcase className="mr-1.5 h-3.5 w-3.5" /> Switch back to Manager
              </Button>
            </div>
          )}

          <main className="min-w-0 flex-1 overflow-x-hidden p-3 pb-28 sm:p-4 md:p-6 md:pb-6"><RoleGate pathname={pathname}>{children}</RoleGate></main>
          <footer className="hidden md:block px-6 pb-4 text-center text-[10px] text-muted-foreground">
            RenDesk Workplace Operations OS · Unified workforce lifecycle platform.
          </footer>
        </div>
      </div>
      <MobileNavBar />
    </TooltipProvider>
  );
}

function RoleGate({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { session, hydrated, data } = useStore();
  const isResigned = useIsResignedUser();
  const router = useRouter();

  useEffect(() => {
    if (hydrated && session && isResigned && !isAllowedRouteForResigned(pathname)) {
      router.replace("/documents");
    }
  }, [hydrated, session, isResigned, pathname, router]);

  // If store is still hydrating, show loader
  if (!hydrated) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  // If no session after hydration, prompt sign-in
  if (!session) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-lg border border-border bg-card p-8 text-center">
        <p className="text-lg font-semibold text-foreground">Authentication Required</p>
        <p className="mt-1 text-sm text-muted-foreground">Please sign in to access RenDesk.</p>
        <Link href="/login" className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">Sign in</Link>
      </div>
    );
  }

  // Resigned employees may ONLY access Payslips (/payroll) and Documents (/documents)
  if (isResigned && !isAllowedRouteForResigned(pathname)) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-2xl border border-rose-500/30 bg-card p-8 text-center shadow-sm">
        <p className="text-lg font-semibold text-foreground">Account Access Restricted</p>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Your resignation has been approved by HR. Portal access is limited to your <strong>Payslips</strong> and <strong>Documents</strong> (including your verified Experience Letter).
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href="/documents"
            className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Open My Documents
          </Link>
          <Link
            href="/payroll"
            className="inline-flex items-center rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
          >
            Open My Payslips
          </Link>
        </div>
      </div>
    );
  }

  // Strict employee restriction on /employees/[id]: Employee can ONLY view their own ID
  if (session.role === "employee" && pathname.startsWith("/employees/")) {
    const myId = session.employeeId || session.userId;
    const targetId = pathname.replace("/employees/", "").split("/")[0].split("?")[0];
    if (targetId && targetId !== myId) {
      return (
        <div className="mx-auto mt-16 max-w-md rounded-lg border border-border bg-card p-8 text-center">
          <p className="text-lg font-semibold text-foreground">Access Denied</p>
          <p className="mt-1 text-sm text-muted-foreground">Employees can only view their own profile.</p>
          <Link href={`/employees/${myId}`} className="mt-4 inline-block text-sm font-medium text-primary hover:underline">View my profile</Link>
        </div>
      );
    }
  }

  // Strict manager restriction on /employees/[id]: Manager can only view their own team members or self
  if (session.role === "manager" && pathname.startsWith("/employees/")) {
    const myId = session.employeeId || session.userId;
    const targetId = pathname.replace("/employees/", "").split("/")[0].split("?")[0];
    if (targetId && targetId !== myId) {
      const targetEmp = data.employees.find((e) => e.id === targetId);
      if (targetEmp && targetEmp.managerId !== myId) {
        return (
          <div className="mx-auto mt-16 max-w-md rounded-lg border border-border bg-card p-8 text-center">
            <p className="text-lg font-semibold text-foreground">Access Denied</p>
            <p className="mt-1 text-sm text-muted-foreground">Managers can only view profiles of employees in their reporting team.</p>
            <Link href="/employees" className="mt-4 inline-block text-sm font-medium text-primary hover:underline">Back to team</Link>
          </div>
        );
      }
    }
  }

  // Route matching from NAV definition
  const item = NAV.flatMap((g) => g.items).find((i) => pathname === i.to || (pathname.startsWith(i.to + "/") && i.to !== "/"));

  // Check role authorization
  const isEmployeesDetailForSelf = pathname.startsWith("/employees/") && (pathname.replace("/employees/", "").split("/")[0] === (session.employeeId || session.userId));
  const allowed = !item || item.roles.includes(session.role) || isEmployeesDetailForSelf;

  if (allowed) return <>{children}</>;

  return (
    <div className="mx-auto mt-16 max-w-md rounded-lg border border-border bg-card p-8 text-center">
      <p className="text-lg font-semibold text-foreground">You don't have access to this page</p>
      <p className="mt-1 text-sm text-muted-foreground">Your role ({ROLE_LABELS[session.role]}) is not authorized to open {item.label}.</p>
      <Link href="/dashboard" className="mt-4 inline-block text-sm font-medium text-primary hover:underline">Go to dashboard</Link>
    </div>
  );
}
