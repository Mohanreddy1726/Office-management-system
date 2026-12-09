"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Fingerprint,
  CalendarDays,
  CalendarHeart,
  Wallet,
  Menu,
  FileText,
  Boxes,
  Bell,
  User,
  LogOut,
  Download,
  Users,
  Building2,
  BarChart3,
  UserPlus,
  Mails,
  Settings,
  ScrollText,
  UserCheck,
  Briefcase,
  ShieldCheck,
  Undo2,
  MapPin,
} from "lucide-react";
import { useStore } from "@/lib/data/store";
import { BRANCHES, ROLE_LABELS, type Role } from "@/lib/data/types";
import { usePwa } from "@/components/pwa-install-prompt";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmployeeAvatar } from "@/components/shared";
import { toast } from "sonner";

export function MobileNavBar() {
  const pathname = usePathname();
  const router = useRouter();
  const { session, data, prefs, setPref, signOut, switchRole, me, pendingDocumentsCount } = useStore();
  const { isInstallable, isStandalone, promptInstall } = usePwa();
  const [moreOpen, setMoreOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const currentEmp = me();
  const role = (session?.role || "employee") as Role;
  const originalRole = (session?.originalRole || role) as Role;
  const isResigned =
    role !== "super_admin" &&
    (currentEmp?.status === "Resigned" || session?.employeeStatus === "Resigned");
  const isEmployee = role === "employee";
  const isManager = role === "manager";
  const isAdmin = role === "super_admin" || role === "hr_admin";
  const uid = session?.employeeId || session?.userId || "";

  const unreadNotifs = data.notifications.filter((n) => !n.read).length;

  const { pendingLeavesCount, pendingAttCount, pendingDocsCount, unmappedBioCount } = useMemo(() => {
    if (isManager) {
      const teamIds = new Set(data.employees.filter((e) => e.managerId === uid).map((e) => e.id));
      const leavesCount = data.leaves.filter(
        (l) => ["Submitted", "Manager Review"].includes(l.status) && teamIds.has(l.employeeId)
      ).length;
      const attCount =
        data.corrections.filter((c) => c.status === "Awaiting Manager" && teamIds.has(c.employeeId)).length +
        data.attendance.filter((a) => a.confirmation === "Awaiting Manager" && teamIds.has(a.employeeId)).length;
      return {
        pendingLeavesCount: leavesCount,
        pendingAttCount: attCount,
        pendingDocsCount: 0,
        unmappedBioCount: 0,
      };
    }
    if (isAdmin) {
      const leavesCount = data.leaves.filter((l) =>
        ["Submitted", "Manager Review", "HR Review", "Pending", "Pending Review"].includes(l.status)
      ).length;
      const attCount =
        data.corrections.filter((c) => ["Awaiting Manager", "Awaiting HR"].includes(c.status)).length +
        data.attendance.filter((a) => a.confirmation === "Awaiting HR").length;
      const docsCount = Math.max(
        pendingDocumentsCount,
        data.documents.filter((d) => Boolean(d.ownerId) && d.status === "Pending Verification").length
      );
      return {
        pendingLeavesCount: leavesCount,
        pendingAttCount: attCount,
        pendingDocsCount: docsCount,
        unmappedBioCount: data.unmappedIds.length,
      };
    }
    return { pendingLeavesCount: 0, pendingAttCount: 0, pendingDocsCount: 0, unmappedBioCount: 0 };
  }, [
    isManager,
    isAdmin,
    data.employees,
    data.leaves,
    data.corrections,
    data.attendance,
    data.documents,
    data.unmappedIds,
    pendingDocumentsCount,
    uid,
  ]);

  // Role-tailored 5-tab mobile bottom bar
  const primaryMorePaths = isEmployee
    ? ["/documents", "/assets", "/notifications", "/holidays", "/employees/"]
    : [
        "/payroll",
        "/organization",
        "/analytics",
        "/documents",
        "/assets",
        "/notifications",
        "/holidays",
        "/biometric",
        "/onboarding",
        "/mail",
        "/admin",
        "/audit-logs",
      ];

  const navTabs: {
    id: string;
    label: string;
    href: string;
    icon: typeof LayoutDashboard;
    active: boolean;
    badge?: number | null;
    onClick?: () => void;
  }[] = isResigned
    ? [
        {
          id: "documents",
          label: "Documents",
          href: "/documents",
          icon: FileText,
          active: pathname.startsWith("/documents"),
        },
        {
          id: "payroll",
          label: "Payslip",
          href: "/payroll",
          icon: Wallet,
          active: pathname.startsWith("/payroll"),
        },
        {
          id: "more",
          label: "Account",
          href: "#",
          icon: Menu,
          active: moreOpen,
          onClick: () => setMoreOpen(true),
        },
      ]
    : isEmployee
    ? [
        {
          id: "dashboard",
          label: "Home",
          href: "/dashboard",
          icon: LayoutDashboard,
          active: pathname === "/dashboard",
        },
        {
          id: "attendance",
          label: "Attendance",
          href: "/attendance",
          icon: Fingerprint,
          active: pathname.startsWith("/attendance"),
        },
        {
          id: "leave",
          label: "Leave",
          href: "/leave",
          icon: CalendarDays,
          active: pathname.startsWith("/leave"),
        },
        {
          id: "payroll",
          label: "Payslip",
          href: "/payroll",
          icon: Wallet,
          active: pathname.startsWith("/payroll"),
        },
        {
          id: "more",
          label: "More",
          href: "#",
          icon: Menu,
          active: moreOpen || primaryMorePaths.some((p) => pathname.startsWith(p)),
          badge: unreadNotifs > 0 ? unreadNotifs : null,
          onClick: () => setMoreOpen(true),
        },
      ]
    : [
        {
          id: "dashboard",
          label: "Home",
          href: "/dashboard",
          icon: LayoutDashboard,
          active: pathname === "/dashboard",
        },
        {
          id: "employees",
          label: isManager ? "Team" : "Employees",
          href: "/employees",
          icon: Users,
          active: pathname.startsWith("/employees"),
        },
        {
          id: "attendance",
          label: "Attendance",
          href: "/attendance",
          icon: Fingerprint,
          active: pathname.startsWith("/attendance"),
          badge: pendingAttCount > 0 ? pendingAttCount : null,
        },
        {
          id: "leave",
          label: "Leave",
          href: "/leave",
          icon: CalendarDays,
          active: pathname.startsWith("/leave"),
          badge: pendingLeavesCount > 0 ? pendingLeavesCount : null,
        },
        {
          id: "more",
          label: "More",
          href: "#",
          icon: Menu,
          active: moreOpen || primaryMorePaths.some((p) => pathname.startsWith(p)),
          badge:
            unreadNotifs + pendingDocsCount > 0 ? unreadNotifs + pendingDocsCount : null,
          onClick: () => setMoreOpen(true),
        },
      ];

  const handleQuickRoleSwitch = async (targetRole: Role) => {
    setMoreOpen(false);
    try {
      const res = await fetch("/api/auth/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetRole }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Failed to switch mode");
        return;
      }
      switchRole(targetRole);
      toast.success(
        targetRole === "employee"
          ? "Switched to My Employee Account"
          : `Switched back to ${ROLE_LABELS[targetRole]}`
      );
      router.push("/dashboard");
      router.refresh();
    } catch {
      toast.error("Failed to switch account");
    }
  };

  type DrawerItem = {
    href: string;
    title: string;
    sub: string;
    icon: typeof Bell;
    tone: string;
  };

  const drawerItems: DrawerItem[] = isResigned
    ? [
        {
          href: "/documents",
          title: "Documents",
          sub: "Experience letter & records",
          icon: FileText,
          tone: "bg-emerald-500/10 text-emerald-600",
        },
        {
          href: "/payroll",
          title: "My Payslips",
          sub: "Salary statements & PDF",
          icon: Wallet,
          tone: "bg-violet-500/10 text-violet-600",
        },
      ]
    : isAdmin
    ? [
        {
          href: "/payroll",
          title: "Payroll",
          sub: "Pay runs & slips",
          icon: Wallet,
          tone: "bg-violet-500/10 text-violet-600",
        },
        {
          href: pendingDocsCount > 0 ? "/documents?tab=pending" : "/documents",
          title: "Documents",
          sub: pendingDocsCount > 0 ? `${pendingDocsCount} pending HR` : "Letters & policies",
          icon: FileText,
          tone: "bg-emerald-500/10 text-emerald-600",
        },
        {
          href: "/biometric",
          title: "Biometric",
          sub: unmappedBioCount > 0 ? `${unmappedBioCount} unmapped IDs` : "Devices & sync",
          icon: Fingerprint,
          tone: "bg-teal-500/10 text-teal-600",
        },
        {
          href: "/onboarding",
          title: "Onboarding",
          sub: "Joiners & exits",
          icon: UserPlus,
          tone: "bg-orange-500/10 text-orange-600",
        },
        {
          href: "/analytics",
          title: "Analytics",
          sub: "Reports & insights",
          icon: BarChart3,
          tone: "bg-cyan-500/10 text-cyan-600",
        },
        {
          href: "/organization",
          title: "Org Chart",
          sub: "Teams & reporting",
          icon: Building2,
          tone: "bg-indigo-500/10 text-indigo-600",
        },
        {
          href: "/mail",
          title: "Mail Log",
          sub: "Emails & dispatch",
          icon: Mails,
          tone: "bg-pink-500/10 text-pink-600",
        },
        {
          href: "/assets",
          title: "Assets",
          sub: "Laptop & hardware",
          icon: Boxes,
          tone: "bg-purple-500/10 text-purple-600",
        },
        {
          href: "/holidays",
          title: "Holidays",
          sub: "Official calendar",
          icon: CalendarHeart,
          tone: "bg-rose-500/10 text-rose-600",
        },
        {
          href: "/notifications",
          title: "Alerts & News",
          sub: unreadNotifs > 0 ? `${unreadNotifs} unread` : "Announcements",
          icon: Bell,
          tone: "bg-sky-500/10 text-sky-600",
        },
        ...(role === "super_admin"
          ? [
              {
                href: "/admin",
                title: "Admin Settings",
                sub: "System config",
                icon: Settings,
                tone: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
              },
              {
                href: "/audit-logs",
                title: "Audit Logs",
                sub: "Activity trail",
                icon: ScrollText,
                tone: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
              },
            ]
          : []),
        ...(uid
          ? [
              {
                href: `/employees/${uid}`,
                title: "My Profile",
                sub: "Bank & details",
                icon: User,
                tone: "bg-amber-500/10 text-amber-600",
              },
            ]
          : []),
      ]
    : [
        ...(isManager
          ? [
              {
                href: "/organization",
                title: "Org Chart",
                sub: "Teams & reporting",
                icon: Building2,
                tone: "bg-indigo-500/10 text-indigo-600",
              },
              {
                href: "/analytics",
                title: "Analytics",
                sub: "Reports & insights",
                icon: BarChart3,
                tone: "bg-cyan-500/10 text-cyan-600",
              },
              {
                href: "/payroll",
                title: "My Payslips",
                sub: "Salary & slips",
                icon: Wallet,
                tone: "bg-violet-500/10 text-violet-600",
              },
            ]
          : []),
        {
          href: "/notifications",
          title: "Alerts & News",
          sub: unreadNotifs > 0 ? `${unreadNotifs} unread` : "Announcements",
          icon: Bell,
          tone: "bg-sky-500/10 text-sky-600",
        },
        {
          href: "/documents",
          title: "Documents",
          sub: "Letters & policies",
          icon: FileText,
          tone: "bg-emerald-500/10 text-emerald-600",
        },
        {
          href: "/assets",
          title: isEmployee ? "My Assets" : "Assets",
          sub: "Laptop & hardware",
          icon: Boxes,
          tone: "bg-purple-500/10 text-purple-600",
        },
        {
          href: "/holidays",
          title: "Holidays",
          sub: "Official calendar",
          icon: CalendarHeart,
          tone: "bg-rose-500/10 text-rose-600",
        },
        ...(uid
          ? [
              {
                href: `/employees/${uid}`,
                title: "My Profile",
                sub: "Bank & details",
                icon: User,
                tone: "bg-amber-500/10 text-amber-600",
              },
            ]
          : []),
      ];

  return (
    <>
      {/* Native Bottom Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 block border-t border-border/80 bg-background/95 backdrop-blur-lg lg:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="flex h-16 items-center justify-around px-1 sm:px-2">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const content = (
              <div
                className={cn(
                  "relative flex flex-col items-center justify-center py-1 px-2 sm:px-3 rounded-2xl transition-all duration-200 select-none",
                  tab.active
                    ? "text-primary font-semibold scale-105"
                    : "text-muted-foreground hover:text-foreground active:scale-95"
                )}
              >
                <div className={cn(
                  "relative flex h-8 w-11 items-center justify-center rounded-full transition-colors",
                  tab.active && "bg-primary/12"
                )}>
                  <Icon className={cn("h-5 w-5 transition-transform", tab.active && "stroke-[2.3]")} />
                  {tab.badge && (
                    <span className="absolute -top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white shadow">
                      {tab.badge > 9 ? "9+" : tab.badge}
                    </span>
                  )}
                </div>
                <span className="mt-0.5 text-[10px] tracking-tight">{tab.label}</span>
              </div>
            );

            if (tab.onClick) {
              return (
                <button
                  key={tab.id}
                  onClick={tab.onClick}
                  className="focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded-2xl"
                  aria-label={tab.label}
                >
                  {content}
                </button>
              );
            }

            return (
              <Link
                key={tab.id}
                href={tab.href}
                className="focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded-2xl"
                aria-label={tab.label}
              >
                {content}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* "More" Native Action Drawer Sheet */}
      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl border-border bg-background p-6 max-h-[85vh] overflow-y-auto">
          <SheetHeader className="text-left pb-4 border-b border-border pr-8">
            <div className="flex items-center gap-3">
              <EmployeeAvatar id={currentEmp?.id || uid || "USER"} name={currentEmp?.name || session?.name || "User"} size={44} />
              <div className="min-w-0">
                <SheetTitle className="text-base font-bold text-foreground truncate">
                  {currentEmp?.name || session?.name || "User"}
                </SheetTitle>
                <p className="text-xs text-muted-foreground truncate">
                  {ROLE_LABELS[role]} · {currentEmp?.designation || currentEmp?.department || uid}
                </p>
              </div>
            </div>
          </SheetHeader>

          <div className="py-4 space-y-4">
            {/* Quick PWA Install Callout if installable */}
            {isInstallable && !isStandalone && (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-blue-600/10 via-indigo-600/10 to-purple-600/10 border border-primary/20 p-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow">
                    <Download className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-foreground">Install Mobile App</p>
                    <p className="text-[11px] text-muted-foreground">Add to phone home screen</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setMoreOpen(false);
                    promptInstall();
                  }}
                  className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-95"
                >
                  Install
                </button>
              </div>
            )}

            {/* Branch Filter inside Mobile More Sheet for Admins */}
            {isAdmin && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
                <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <MapPin className="h-4 w-4 text-primary" />
                  <span>Active Branch</span>
                </div>
                <Select
                  value={prefs.branch}
                  onValueChange={(v) => setPref({ branch: v as typeof prefs.branch })}
                >
                  <SelectTrigger className="h-8 w-[145px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All Branches">All Branches</SelectItem>
                    {BRANCHES.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Menu Links Grid */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {drawerItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href + item.title}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl border border-border bg-card p-3 font-medium text-foreground hover:bg-muted/50 active:scale-95 transition-transform"
                  >
                    <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", item.tone)}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{item.title}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{item.sub}</p>
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* Role Switch Actions on Mobile */}
            {!isResigned && originalRole === "manager" && (
              <button
                onClick={() => handleQuickRoleSwitch(role === "manager" ? "employee" : "manager")}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/15 active:scale-95 transition-transform"
              >
                {role === "manager" ? (
                  <>
                    <UserCheck className="h-4 w-4" /> Switch to My Employee Account
                  </>
                ) : (
                  <>
                    <Briefcase className="h-4 w-4" /> Switch back to Manager
                  </>
                )}
              </button>
            )}

            {originalRole === "hr_admin" && (
              <button
                onClick={() => handleQuickRoleSwitch(role === "hr_admin" ? "employee" : "hr_admin")}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 py-2.5 text-xs font-semibold text-blue-800 dark:text-blue-300 hover:bg-blue-500/15 active:scale-95 transition-transform"
              >
                {role === "hr_admin" ? (
                  <>
                    <UserCheck className="h-4 w-4" /> Switch to My Employee Account
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" /> Switch back to HR Admin
                  </>
                )}
              </button>
            )}

            {originalRole === "super_admin" && role !== "super_admin" && (
              <button
                onClick={() => handleQuickRoleSwitch("super_admin")}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 py-2.5 text-xs font-semibold text-primary hover:bg-primary/15 active:scale-95 transition-transform"
              >
                <Undo2 className="h-4 w-4" /> Return to Super Admin
              </button>
            )}

            {/* Sign Out Button */}
            <div className="pt-1">
              <button
                type="button"
                disabled={signingOut}
                onClick={async () => {
                  setSigningOut(true);
                  try {
                    await fetch("/api/auth/logout", {
                      method: "POST",
                      cache: "no-store",
                      credentials: "same-origin",
                    });
                  } catch {}
                  signOut();
                  setMoreOpen(false);
                  window.location.replace("/login");
                }}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/5 py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 active:scale-95 transition-transform disabled:opacity-60"
              >
                <LogOut className="h-4 w-4" /> {signingOut ? "Signing Out..." : "Sign Out"}
              </button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
