import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

async function PublishedStoriesList() {
  const supabase = await createClient();
  const { data: stories, error } = await supabase
    .from("public_stories")
    .select("id, author_id, title, synopsis, tags, word_count, published_at")
    .eq("status", "published")
    .is("deleted_at", null)
    .order("published_at", { ascending: false, nullsFirst: false });

  if (error) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-red-300">
          Could not load stories: {error.message}
        </CardContent>
      </Card>
    );
  }

  const list = stories ?? [];
  if (list.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-neutral-400">
          No public stories published yet.
        </CardContent>
      </Card>
    );
  }

  const authorIds = Array.from(new Set(list.map((s) => s.author_id)));
  const { data: authors } = await supabase
    .from("v_public_profiles")
    .select("id, username")
    .in("id", authorIds);
  const authorMap = new Map((authors ?? []).map((a) => [a.id, a.username]));

  return (
    <div className="grid gap-4">
      {list.map((s) => (
        <Link key={s.id} href={`/stories/${s.id}`} className="block group">
          <Card className="transition group-hover:border-neutral-600">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="group-hover:text-white">{s.title}</CardTitle>
                <span className="text-xs text-neutral-400">
                  {s.word_count} words
                </span>
              </div>
              <CardDescription>
                by {authorMap.get(s.author_id) ?? "Writer"}
                {s.published_at
                  ? ` · ${new Date(s.published_at).toLocaleDateString()}`
                  : ""}
              </CardDescription>
            </CardHeader>
            {s.synopsis || s.tags.length > 0 ? (
              <CardContent className="space-y-2">
                {s.synopsis ? (
                  <p className="text-sm text-neutral-300">{s.synopsis}</p>
                ) : null}
                {s.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {s.tags.map((t) => (
                      <Badge key={t} variant="outline">
                        {t}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            ) : null}
          </Card>
        </Link>
      ))}
    </div>
  );
}

export default function StoriesPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-serif text-3xl tracking-tight">Public Stories</h1>
          <p className="text-sm text-neutral-400">
            Community stories submitted and approved for public reading.
          </p>
        </div>
        <Link href="/my/stories">
          <Button variant="outline" size="sm">
            Write / Manage My Stories
          </Button>
        </Link>
      </div>

      <Suspense
        fallback={
          <div className="h-40 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <PublishedStoriesList />
      </Suspense>
    </main>
  );
}
