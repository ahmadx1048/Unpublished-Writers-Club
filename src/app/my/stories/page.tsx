import Link from "next/link";
import { Suspense } from "react";
import { saveStoryDraftAction, submitStoryAction } from "@/features/stories/actions";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

async function MyStoriesContent() {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-neutral-400">
          Please{" "}
          <Link href="/" className="underline text-white">
            log in with Discord
          </Link>{" "}
          to write stories.
        </CardContent>
      </Card>
    );
  }
  if (profile.deactivated_at) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-amber-300">
          Your account is deactivated.
        </CardContent>
      </Card>
    );
  }

  const { data: stories } = await supabase
    .from("public_stories")
    .select("id, title, synopsis, content, tags, word_count, status, rejection_reason, updated_at")
    .eq("author_id", user.id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false });

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>New Story Draft</CardTitle>
          <CardDescription>
            Save as a draft, then submit for administrator review to publish.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveStoryDraftAction} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="st-title">Title</Label>
                <Input id="st-title" name="title" required maxLength={160} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-tags">Tags (comma-separated)</Label>
                <Input id="st-tags" name="tags" placeholder="fantasy, short-story" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="st-syn">Synopsis</Label>
              <Textarea id="st-syn" name="synopsis" rows={2} maxLength={1000} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="st-body">Story Text</Label>
              <Textarea id="st-body" name="content" required rows={8} />
            </div>
            <Button type="submit">Save Draft</Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold">My Stories ({(stories ?? []).length})</h2>
        {(stories ?? []).map((s) => (
          <Card key={s.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{s.title}</CardTitle>
                <Badge
                  variant={
                    s.status === "published"
                      ? "success"
                      : s.status === "rejected"
                        ? "destructive"
                        : "secondary"
                  }
                >
                  {s.status}
                </Badge>
              </div>
              <CardDescription>{s.word_count} words</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {s.rejection_reason ? (
                <div className="rounded border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                  Rejection reason: {s.rejection_reason}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Link href={`/stories/${s.id}`}>
                  <Button variant="outline" size="sm">
                    Read
                  </Button>
                </Link>
                {s.status === "draft" || s.status === "rejected" ? (
                  <form action={submitStoryAction}>
                    <input type="hidden" name="storyId" value={s.id} />
                    <Button type="submit" size="sm">
                      Submit for Review
                    </Button>
                  </form>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

export default function MyStoriesPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div>
        <Link href="/stories" className="text-sm text-neutral-400 hover:text-white">
          ← Public Stories
        </Link>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">My Stories</h1>
      </div>
      <Suspense
        fallback={
          <div className="h-48 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <MyStoriesContent />
      </Suspense>
    </main>
  );
}
