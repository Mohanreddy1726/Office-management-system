"use client";

import { useRef, useState } from "react";
import { Camera, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { avatarColor, initials } from "@/lib/format";
import { compressAvatarImage } from "@/lib/image-upload";

interface AvatarUploadFieldProps {
  value: string;
  onChange: (nextUrl: string) => void;
  name?: string;
  employeeId?: string;
  disabled?: boolean;
}

/**
 * Reusable profile photo picker with client-side resizing, preview, and removal.
 */
export function AvatarUploadField({
  value,
  onChange,
  name = "",
  employeeId = "NEW",
  disabled = false,
}: AvatarUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setProcessing(true);
    try {
      const dataUrl = await compressAvatarImage(file, 256, 0.82);
      onChange(dataUrl);
      toast.success("Photo ready");
    } catch (err: any) {
      toast.error(err?.message || "Failed to process photo");
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-muted/20 p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3.5">
        <button
          type="button"
          disabled={disabled || processing}
          onClick={() => inputRef.current?.click()}
          className="group relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border bg-background shadow-sm transition hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-60"
          title="Upload employee photo"
        >
          {value ? (
            <img src={value} alt={name || "Employee photo"} className="h-full w-full object-cover" />
          ) : (
            <span
              className="flex h-full w-full items-center justify-center text-base font-bold text-white"
              style={{ backgroundColor: avatarColor(employeeId) }}
            >
              {name.trim() ? initials(name) : <Camera className="h-5 w-5 opacity-90" />}
            </span>
          )}
          <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
            {processing ? (
              <Loader2 className="h-4 w-4 animate-spin text-white" />
            ) : (
              <Camera className="h-4 w-4 text-white" />
            )}
          </span>
        </button>

        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">Employee Photo (Optional)</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            JPG, PNG or WebP · Auto-resized for fast profile &amp; directory loading.
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/*"
          className="hidden"
          onChange={handleFileChange}
          disabled={disabled || processing}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || processing}
          onClick={() => inputRef.current?.click()}
          className="h-8 gap-1.5 text-xs"
        >
          {processing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {value ? "Change Photo" : "Upload Photo"}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || processing}
            onClick={() => onChange("")}
            className="h-8 gap-1 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
          >
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </Button>
        )}
      </div>
    </div>
  );
}
