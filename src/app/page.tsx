import Link from "next/link";
import { Suspense } from "react";
import { signIn, signOut } from "@/features/auth/actions";
import { createClient, getAuthenticatedProfile } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ERROR_MESSAGES: Record<string, string> = {
  login: "Discord sign-in could not be completed. Please try again.",
  not_in_guild:
    "Your Discord account is not a member of the Unpublished Discord server.",
  guild_check_failed:
    "We could not verify your Discord server membership. Please try again.",
};

async function AuthPanel({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ error }, { user, profile }] = await Promise.all([
    searchParams,
    getAuthenticatedProfile(),
  ]);

  const errorMessage = error ? (ERROR_MESSAGES[error] ?? ERROR_MESSAGES.login) : null;

  return (
    <div className="space-y-4">
      {errorMessage ? (
        <div
          role="alert"
          className="rounded-md border border-red-500/40 bg-red-950/50 px-4 py-3 text-sm text-red-200"
        >
          {errorMessage}
        </div>
      ) : null}

      {profile?.deactivated_at ? (
        <div
          role="alert"
          className="rounded-md border border-amber-500/40 bg-amber-950/50 px-4 py-3 text-sm text-amber-200"
        >
          Your account is currently deactivated. Contact an administrator if you
          believe this is a mistake.
        </div>
      ) : null}

      {user && profile ? (
        <Card>
          <CardHeader>
            <CardTitle>Welcome back, {profile.username}</CardTitle>
            <CardDescription>
              Role: {profile.role}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link href="/events">
              <Button>Browse Events</Button>
            </Link>
            <Link href="/my/submissions">
              <Button variant="outline">My Submissions</Button>
            </Link>
            <form action={signOut}>
              <Button type="submit" variant="ghost">
                Log out
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-wrap gap-3">
          <form action={signIn}>
            <Button type="submit">Log in with Discord</Button>
          </form>
          <Link href="/events">
            <Button variant="outline">Browse Events</Button>
          </Link>
        </div>
      )}
    </div>
  );
}

async function AnnouncementsSection() {
  const supabase = await createClient();
  const { data: announcements } = await supabase
    .from("announcements")
    .select("id, title, body, pinned, published_at")
    .is("deleted_at", null)
    .not("published_at", "is", null)
    .order("pinned", { ascending: false })
    .order("published_at", { ascending: false })
    .limit(5);

  if (!announcements || announcements.length === 0) return null;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Announcements</h2>
      {announcements.map((a) => (
        <Card key={a.id}>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>{a.title}</CardTitle>
              {a.pinned ? <Badge variant="warning">pinned</Badge> : null}
            </div>
            {a.published_at ? (
              <CardDescription>
                {new Date(a.published_at).toLocaleDateString()}
              </CardDescription>
            ) : null}
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm text-neutral-300">{a.body}</p>
          </CardContent>
        </Card>
      ))}
    </section>
  );
}

export default function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <main className="mx-auto max-w-3xl space-y-8 px-4 py-12 sm:px-6">
      <div className="space-y-3">
        <h1 className="font-serif text-4xl tracking-tight sm:text-5xl">
          UNPUBLISHED
        </h1>
        <p className="text-lg text-neutral-400">
          Where unpublished stories find their voice.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="h-24 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <AuthPanel searchParams={searchParams} />
      </Suspense>

      <Suspense fallback={null}>
        <AnnouncementsSection />
      </Suspense>
    </main>
  );
}
