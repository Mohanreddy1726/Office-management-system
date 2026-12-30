"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[RenDesk Client Error]", error);
  }, [error]);

  const handleHardReload = () => {
    try {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem("rendesk-v5");
        window.localStorage.removeItem("rendesk-v4");
        window.location.reload();
      }
    } catch {
      reset();
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-600">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-foreground">Something went wrong</h1>
          <p className="text-xs text-muted-foreground leading-relaxed">
            A temporary display error occurred while loading your workspace. Tap Retry or Refresh to continue.
          </p>
          {error?.message && (
            <p className="mt-2 rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-[11px] text-muted-foreground break-words">
              {error.message}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button size="sm" onClick={() => reset()} className="gap-1.5 text-xs">
            <RefreshCcw className="h-3.5 w-3.5" /> Try Again
          </Button>
          <Button size="sm" variant="outline" onClick={handleHardReload} className="text-xs">
            Refresh App
          </Button>
          <Button size="sm" variant="ghost" asChild className="text-xs">
            <Link href="/login">Sign In</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
