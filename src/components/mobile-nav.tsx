"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { signIn, signOut } from "@/features/auth/actions";
import { Button } from "@/components/ui/button";

interface MobileNavProps {
  isAuthenticated: boolean;
  isAdmin: boolean;
  username: string | null;
}

export function MobileNav({
  isAuthenticated,
  isAdmin,
  username,
}: MobileNavProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="md:hidden">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? "Close menu" : "Open menu"}
        className="px-2"
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </Button>

      {open ? (
        <div className="absolute left-0 right-0 top-14 z-50 border-b border-border bg-background/95 px-4 py-4 shadow-lg backdrop-blur">
          <nav className="flex flex-col gap-3 text-sm">
            <Link
              href="/events"
              onClick={() => setOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              Events
            </Link>
            <Link
              href="/stories"
              onClick={() => setOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              Stories
            </Link>
            <Link
              href="/hall"
              onClick={() => setOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              Hall
            </Link>

            {isAuthenticated ? (
              <>
                <div className="my-1 border-t border-border" />
                <Link
                  href="/my/submissions"
                  onClick={() => setOpen(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  My Submissions
                </Link>
                <Link
                  href="/my/stories"
                  onClick={() => setOpen(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  My Stories
                </Link>
                <Link
                  href="/judge"
                  onClick={() => setOpen(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  Judge
                </Link>
                <Link
                  href="/messages"
                  onClick={() => setOpen(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  Messages
                </Link>
                {isAdmin ? (
                  <Link
                    href="/admin"
                    onClick={() => setOpen(false)}
                    className="font-medium text-primary hover:underline"
                  >
                    Admin Dashboard
                  </Link>
                ) : null}
                <div className="my-1 border-t border-border" />
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    Signed in as {username}
                  </span>
                  <form action={signOut}>
                    <Button type="submit" variant="outline" size="sm">
                      Log out
                    </Button>
                  </form>
                </div>
              </>
            ) : (
              <form action={signIn} className="pt-2">
                <Button type="submit" size="sm" className="w-full">
                  Log in with Discord
                </Button>
              </form>
            )}
          </nav>
        </div>
      ) : null}
    </div>
  );
}
