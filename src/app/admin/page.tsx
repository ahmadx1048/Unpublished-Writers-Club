import Link from "next/link";
import { Suspense } from "react";
import { createEventAction } from "@/features/admin/actions";
import { getAdminEvents } from "@/features/admin/queries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

async function AdminOverview() {
  const events = await getAdminEvents();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl tracking-tight">Admin Dashboard</h1>
          <p className="text-sm text-neutral-400">
            Manage events, rubrics, judges, PDF review queues, and members.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/users">
            <Button variant="outline" size="sm">Users</Button>
          </Link>
          <Link href="/admin/messages">
            <Button variant="outline" size="sm">Inbox</Button>
          </Link>
          <Link href="/admin/announcements">
            <Button variant="outline" size="sm">Announcements</Button>
          </Link>
          <Link href="/admin/governance">
            <Button variant="outline" size="sm">Governance &amp; Audit</Button>
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Create Event (Draft)</CardTitle>
          <CardDescription>
            Events start in draft mode so you can set dates, rubric, and weights before freezing.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={createEventAction} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ev-title">Title</Label>
                <Input id="ev-title" name="title" required placeholder="UNWRITTEN #2" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ev-slug">Slug</Label>
                <Input id="ev-slug" name="slug" required placeholder="unwritten-2" pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ev-mode">Mode</Label>
                <select
                  id="ev-mode"
                  name="mode"
                  defaultValue="anonymous"
                  className="flex h-9 w-full rounded-md border border-neutral-700 bg-neutral-950 px-3 text-sm text-neutral-100"
                >
                  <option value="anonymous">anonymous</option>
                  <option value="public">public</option>
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ev-theme">Theme (optional)</Label>
                <Input id="ev-theme" name="theme" placeholder="NO-MC" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ev-tz">Official Timezone</Label>
                <Input id="ev-tz" name="timezone" defaultValue="UTC" placeholder="UTC or America/New_York" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-desc">Description</Label>
              <Textarea id="ev-desc" name="description" placeholder="Short overview" />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-rules">Rules (Markdown)</Label>
              <Textarea id="ev-rules" name="rulesMarkdown" placeholder="Competition rules..." />
            </div>

            <Button type="submit">Create Draft Event</Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">All Events ({events.length})</h2>
        {events.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-neutral-400">
              No events created yet.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3">
            {events.map((ev) => (
              <Link key={ev.id} href={`/admin/events/${ev.id}`} className="block group">
                <Card className="transition group-hover:border-neutral-600">
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="group-hover:text-white">
                        {ev.title}
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{ev.mode}</Badge>
                        {ev.scoring_frozen_at ? (
                          <Badge variant="warning">frozen</Badge>
                        ) : null}
                        <Badge variant={ev.status === "open" ? "success" : "secondary"}>
                          {ev.status.replaceAll("_", " ")}
                        </Badge>
                      </div>
                    </div>
                    <CardDescription>
                      /{ev.slug} · {ev.timezone}
                    </CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <Suspense
        fallback={
          <div className="h-64 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <AdminOverview />
      </Suspense>
    </main>
  );
}
