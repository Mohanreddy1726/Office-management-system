"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStore } from "@/lib/data/store";
import { Check, Copy, ExternalLink, Loader2, RefreshCw, Share2 } from "lucide-react";
import { toast } from "sonner";

export function ShareOnboardingDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { session } = useStore();
  const [shareUrl, setShareUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const generateLink = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/onboarding/invite", {
        method: "POST",
        headers: session?.role ? { "x-user-role": session.role } : undefined,
      });
      const json = await res.json();
      if (!res.ok || !json.shareUrl) {
        toast.error(json.error || "Failed to generate shareable onboarding link");
        return;
      }
      setShareUrl(json.shareUrl);
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate link");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && !shareUrl) {
      generateLink();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success("Shareable onboarding link copied!");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Please copy the link from the box above.");
    }
  };

  const whatsappHref = shareUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `Welcome to GVK Edutech Pvt. Ltd.! Please complete your onboarding details on phone or desktop using this link:\n${shareUrl}`
      )}`
    : "#";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-2xl p-6">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold">Share Self-Onboarding Form</DialogTitle>
              <DialogDescription className="text-xs">
                Send this mobile-friendly link so new employees can submit their own profile, salary, bank & KYC details directly.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs space-y-2">
            <p className="font-medium text-foreground">Shareable Employee Registration URL (Valid 30 Days)</p>
            {loading ? (
              <div className="flex items-center gap-2 py-2 text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>Generating secure invite link...</span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={shareUrl}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="h-9 font-mono text-[11px] bg-background"
                />
                <Button type="button" size="sm" onClick={handleCopy} className="h-9 shrink-0 gap-1.5 text-xs">
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            )}
          </div>

          <ul className="space-y-1 text-[11px] text-muted-foreground list-disc pl-4">
            <li>Works cleanly on mobile phones, tablets, and desktop browsers (no HR login required).</li>
            <li>Employees enter their Monthly Salary and the form auto-calculates Yearly CTC (× 12).</li>
            <li>Assigns sequential IDs (<span className="font-mono font-semibold text-foreground">GVKEMPYYYYDDMMXXXX</span>), sets their email for Work & Login, and sends a verification email.</li>
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={loading}
            onClick={generateLink}
            className="gap-1.5 text-xs text-muted-foreground"
          >
            <RefreshCw className={cnRefresh(loading)} /> New Link
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {shareUrl && (
              <>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                >
                  WhatsApp
                </a>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open Form
                </a>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function cnRefresh(loading: boolean) {
  return loading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5";
}
