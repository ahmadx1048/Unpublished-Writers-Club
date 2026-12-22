import Link from "next/link";
import { Suspense } from "react";
import { signIn, signOut } from "@/features/auth/actions";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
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
        className="text-sm text-neutral-300 transition hover:text-white"
      >
        My Submissions
      </Link>
      <Link
        href="/judge"
        className="text-sm text-neutral-300 transition hover:text-white"
      >
        Judge
      </Link>
      <Link
        href="/messages"
        className="text-sm text-neutral-300 transition hover:text-white"
      >
        Messages
      </Link>
      {profile.role === "admin" ? (
        <Link
          href="/admin"
          className="rounded border border-amber-700/50 bg-amber-950/50 px-2 py-0.5 text-xs text-amber-200 transition hover:bg-amber-900/60"
        >
          Admin
        </Link>
      ) : null}
      <span className="hidden text-sm text-neutral-400 sm:inline">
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
    <header className="border-b border-neutral-800/80 bg-neutral-950/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="font-serif text-lg font-semibold tracking-tight">
            UNPUBLISHED
          </Link>
          <nav className="flex items-center gap-4 text-sm text-neutral-400">
            <Link href="/events" className="transition hover:text-white">
              Events
            </Link>
            <Link href="/stories" className="transition hover:text-white">
              Stories
            </Link>
            <Link href="/hall" className="transition hover:text-white">
              Hall
            </Link>
          </nav>
        </div>

        <Suspense
          fallback={
            <div className="h-8 w-28 animate-pulse rounded-md bg-neutral-900" />
          }
        >
          <HeaderAuthControls />
        </Suspense>
      </div>
    </header>
  );
}
