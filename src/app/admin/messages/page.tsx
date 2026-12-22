import Link from "next/link";
import { Suspense } from "react";
import {
  replyAdminMessageAction,
  updateMessageStatusAction,
} from "@/features/community/actions";
import { requireAdmin } from "@/features/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type { Database } from "@/types/database";

type ReplyRow = Database["public"]["Tables"]["admin_message_replies"]["Row"];

async function AdminMessagesContent() {
  const { supabase } = await requireAdmin();
  const { data: messages } = await supabase
    .from("admin_messages")
    .select("*")
    .order("updated_at", { ascending: false });

  const list = messages ?? [];
  const msgIds = list.map((m) => m.id);
  const senderIds = Array.from(new Set(list.map((m) => m.sender_id)));

  const admin = createAdminClient();
  const [{ data: replies }, { data: senders }] = await Promise.all([
    msgIds.length > 0
      ? supabase
          .from("admin_message_replies")
          .select("*")
          .in("message_id", msgIds)
          .order("created_at", { ascending: true })
      : { data: [] },
    senderIds.length > 0
      ? admin.from("profiles").select("id, username").in("id", senderIds)
      : { data: [] },
  ]);

  const senderMap = new Map((senders ?? []).map((s) => [s.id, s.username]));
  const repliesByMsg = new Map<string, ReplyRow[]>();
  for (const r of replies ?? []) {
    const arr = repliesByMsg.get(r.message_id) ?? [];
    arr.push(r);
    repliesByMsg.set(r.message_id, arr);
  }

  return (
    <div className="space-y-4">
      {list.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-neutral-400">
            No member messages yet.
          </CardContent>
        </Card>
      ) : (
        list.map((m) => {
          const threadReplies = repliesByMsg.get(m.id) ?? [];
          return (
            <Card key={m.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>{m.subject}</CardTitle>
                  <Badge variant="outline">{m.status.replaceAll("_", " ")}</Badge>
                </div>
                <CardDescription>
                  From {senderMap.get(m.sender_id) ?? m.sender_id} ·{" "}
                  {new Date(m.created_at).toLocaleString()}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="whitespace-pre-wrap text-sm text-neutral-200">{m.body}</p>

                <form action={updateMessageStatusAction} className="flex items-center gap-2">
                  <input type="hidden" name="messageId" value={m.id} />
                  <select
                    name="status"
                    defaultValue={m.status}
                    className="h-8 rounded border border-neutral-700 bg-neutral-950 px-2 text-xs"
                  >
                    <option value="open">open</option>
                    <option value="in_progress">in_progress</option>
                    <option value="resolved">resolved</option>
                    <option value="closed">closed</option>
                  </select>
                  <Button type="submit" size="sm" variant="outline">
                    Update Status
                  </Button>
                </form>

                {threadReplies.map((r) => (
                  <div
                    key={r.id}
                    className="rounded border border-neutral-800 bg-neutral-950/60 p-3 text-xs"
                  >
                    <div className="mb-1 flex justify-between text-neutral-400">
                      <span>{r.is_admin_reply ? "Admin" : "Member"}</span>
                      <span>{new Date(r.created_at).toLocaleString()}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-neutral-200">{r.body}</p>
                  </div>
                ))}

                {m.status !== "closed" ? (
                  <form action={replyAdminMessageAction} className="space-y-2 pt-2">
                    <input type="hidden" name="messageId" value={m.id} />
                    <Textarea name="body" required rows={2} placeholder="Write admin reply..." />
                    <Button type="submit" size="sm">
                      Send Reply
                    </Button>
                  </form>
                ) : null}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}

export default function AdminMessagesPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div>
        <Link href="/admin" className="text-sm text-neutral-400 hover:text-white">
          ← Admin Dashboard
        </Link>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">Member Inbox</h1>
      </div>
      <Suspense
        fallback={
          <div className="h-48 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <AdminMessagesContent />
      </Suspense>
    </main>
  );
}
