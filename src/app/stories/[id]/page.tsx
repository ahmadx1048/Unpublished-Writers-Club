import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { postStoryFeedbackAction } from "@/features/stories/actions";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

async function StoryDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, user, profile } = await getAuthenticatedProfile();

  const { data: story } = await supabase
    .from("public_stories")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!story) notFound();

  const [{ data: author }, { data: feedback }] = await Promise.all([
    supabase
      .from("v_public_profiles")
      .select("username")
      .eq("id", story.author_id)
      .maybeSingle(),
    supabase
      .from("public_feedback")
      .select("id, reviewer_id, body, created_at")
      .eq("story_id", story.id)
      .order("created_at", { ascending: true }),
  ]);

  const reviewerIds = Array.from(
    new Set((feedback ?? []).map((f) => f.reviewer_id)),
  );
  const { data: reviewers } =
    reviewerIds.length > 0
      ? await supabase
          .from("v_public_profiles")
          .select("id, username")
          .in("id", reviewerIds)
      : { data: [] };
  const reviewerMap = new Map((reviewers ?? []).map((r) => [r.id, r.username]));

  const isActiveUser = Boolean(user && profile && !profile.deactivated_at);

  return (
    <div className="space-y-8">
      <article className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={story.status === "published" ? "success" : "secondary"}>
            {story.status}
          </Badge>
          {story.tags.map((t) => (
            <Badge key={t} variant="outline">
              {t}
            </Badge>
          ))}
        </div>
        <h1 className="font-serif text-3xl tracking-tight sm:text-4xl">
          {story.title}
        </h1>
        <p className="text-sm text-neutral-400">
          by {author?.username ?? "Writer"} · {story.word_count} words
        </p>
        {story.synopsis ? (
          <p className="text-sm italic text-neutral-300">{story.synopsis}</p>
        ) : null}
        <Card>
          <CardContent className="pt-6">
            <div className="whitespace-pre-wrap leading-relaxed text-neutral-200">
              {story.content}
            </div>
          </CardContent>
        </Card>
      </article>

      <Card>
        <CardHeader>
          <CardTitle>Reader Feedback ({(feedback ?? []).length})</CardTitle>
          <CardDescription>
            Public feedback displays your Discord username.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {(feedback ?? []).map((f) => (
            <div
              key={f.id}
              className="rounded-md border border-neutral-800 bg-neutral-950/60 p-3 text-sm"
            >
              <div className="mb-1 flex justify-between text-xs text-neutral-400">
                <span>{reviewerMap.get(f.reviewer_id) ?? "Member"}</span>
                <span>{new Date(f.created_at).toLocaleDateString()}</span>
              </div>
              <p className="whitespace-pre-wrap text-neutral-200">{f.body}</p>
            </div>
          ))}

          {isActiveUser && story.status === "published" ? (
            <form action={postStoryFeedbackAction} className="space-y-3 border-t border-neutral-800 pt-4">
              <input type="hidden" name="storyId" value={story.id} />
              <Textarea
                name="body"
                required
                maxLength={4000}
                rows={3}
                placeholder="Share constructive feedback..."
              />
              <Button type="submit" size="sm">
                Post Public Feedback
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

export default function StoryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="mb-6">
        <Link href="/stories" className="text-sm text-neutral-400 hover:text-white">
          ← Public Stories
        </Link>
      </div>
      <Suspense
        fallback={
          <div className="h-64 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <StoryDetailContent params={params} />
      </Suspense>
    </main>
  );
}
