import Link from "next/link";
import { Suspense } from "react";
import { signIn, signOut } from "@/features/auth/actions";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

async function HeaderAuthControls() {
  const { user, profile } = await getAuthenticatedProfile();

  if (!user || !profile) {
    return (
      <form action={signIn}>
        <Button type="submit" size="sm">
          Log in with Discord
        </Button>
      </form>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <Link
        href="/my/submissions"
        className="text-sm text-muted-foreground transition hover:text-foreground"
      >
        My Submissions
      </Link>
      <Link
        href="/judge"
        className="text-sm text-muted-foreground transition hover:text-foreground"
      >
        Judge
      </Link>
      <Link
        href="/messages"
        className="text-sm text-muted-foreground transition hover:text-foreground"
      >
        Messages
      </Link>
      {profile.role === "admin" ? (
        <Link
          href="/admin"
          className="rounded-md border border-primary/40 bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary transition hover:bg-primary/25"
        >
          Admin
        </Link>
      ) : null}
      <span className="hidden text-sm text-muted-foreground sm:inline">
        {profile.username}
      </span>
      <form action={signOut}>
        <Button type="submit" variant="outline" size="sm">
          Log out
        </Button>
      </form>
    </div>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="font-serif text-lg font-semibold tracking-tight text-foreground"
          >
            UNPUBLISHED
          </Link>
          <nav className="flex items-center gap-4 text-sm text-muted-foreground">
            <Link href="/events" className="transition hover:text-foreground">
              Events
            </Link>
            <Link href="/stories" className="transition hover:text-foreground">
              Stories
            </Link>
            <Link href="/hall" className="transition hover:text-foreground">
              Hall
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Suspense
            fallback={
              <div className="h-8 w-28 animate-pulse rounded-md bg-muted" />
            }
          >
            <HeaderAuthControls />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
