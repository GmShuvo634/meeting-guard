"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, LogOut, Shield, User } from "lucide-react";

type HeaderProfileMenuProps = {
  email: string;
  name?: string | null;
  image?: string | null;
  signOutAction: () => Promise<void>;
};

function getInitials(name?: string | null, email?: string) {
  const source = (name || email || "U").trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function HeaderProfileMenu({ email, name, image, signOutAction }: HeaderProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-2 rounded-full border bg-background px-2 py-1 text-sm hover:bg-muted/60 transition-colors"
        aria-expanded={open}
        aria-haspopup="menu"
      >
        {image ? (
          <img
            src={image}
            alt={name ?? email}
            className="size-7 rounded-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {getInitials(name, email)}
          </span>
        )}
        <span className="hidden max-w-[180px] truncate text-foreground sm:inline">{email}</span>
        <ChevronDown className="size-4 text-muted-foreground" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-60 rounded-lg border bg-card p-1.5 shadow-lg"
        >
          <div className="flex items-center gap-2.5 border-b px-2.5 py-2">
            <User className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              {name && <p className="truncate text-sm font-medium text-foreground">{name}</p>}
              <p className="truncate text-xs text-muted-foreground">{email}</p>
            </div>
          </div>

          <div className="py-1">
            <Link
              href="/policies"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-foreground hover:bg-muted"
            >
              <Shield className="size-4 text-muted-foreground" />
              Manage policy
            </Link>
          </div>

          <div className="border-t pt-1">
            <form action={signOutAction}>
              <button
                type="submit"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-destructive hover:bg-destructive/10"
              >
                <LogOut className="size-4" />
                Logout
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
