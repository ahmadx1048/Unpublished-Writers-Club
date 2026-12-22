import Link from "next/link";
import { Suspense } from "react";
import { upsertAnnouncementAction } from "@/features/community/actions";
import { requireAdmin } from "@/features/admin/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

async function AdminAnnouncementsContent() {
  const { supabase } = await requireAdmin();
  const { data: announcements } = await supabase
    .from("announcements")
    .select("*")
    .is("deleted_at", null)
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>Create Announcement</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={upsertAnnouncementAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ann-title">Title</Label>
              <Input id="ann-title" name="title" required maxLength={160} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ann-body">Body</Label>
              <Textarea id="ann-body" name="body" required rows={4} />
            </div>
            <div className="flex flex-wrap gap-6 text-sm text-neutral-300">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="pinned" /> Pin to top
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="publish" defaultChecked /> Publish immediately
              </label>
            </div>
            <Button type="submit">Save Announcement</Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {(announcements ?? []).map((a) => (
          <Card key={a.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{a.title}</CardTitle>
                <div className="flex gap-2">
                  {a.pinned ? <Badge variant="warning">pinned</Badge> : null}
                  <Badge variant={a.published_at ? "success" : "secondary"}>
                    {a.published_at ? "published" : "draft"}
                  </Badge>
                </div>
              </div>
              <CardDescription>
                {new Date(a.created_at).toLocaleString()}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm text-neutral-300">{a.body}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

export default function AdminAnnouncementsPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div>
        <Link href="/admin" className="text-sm text-neutral-400 hover:text-white">
          ← Admin Dashboard
        </Link>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">Announcements</h1>
      </div>
      <Suspense
        fallback={
          <div className="h-48 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <AdminAnnouncementsContent />
      </Suspense>
    </main>
  );
}
