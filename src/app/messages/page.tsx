import Link from "next/link";
import { Suspense } from "react";
import {
  createAdminMessageAction,
  replyAdminMessageAction,
} from "@/features/community/actions";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Database } from "@/types/database";

type ReplyRow = Database["public"]["Tables"]["admin_message_replies"]["Row"];

async function MyMessagesContent() {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-neutral-400">
          Please{" "}
          <Link href="/" className="underline text-white">
            log in with Discord
          </Link>{" "}
          to message administrators.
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

  const { data: messages } = await supabase
    .from("admin_messages")
    .select("*")
    .eq("sender_id", user.id)
    .order("updated_at", { ascending: false });

  const msgIds = (messages ?? []).map((m) => m.id);
  const { data: replies } =
    msgIds.length > 0
      ? await supabase
          .from("admin_message_replies")
          .select("*")
          .in("message_id", msgIds)
          .order("created_at", { ascending: true })
      : { data: [] };

  const repliesByMsg = new Map<string, ReplyRow[]>();
  for (const r of replies ?? []) {
    const arr = repliesByMsg.get(r.message_id) ?? [];
    arr.push(r);
    repliesByMsg.set(r.message_id, arr);
  }

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>New Private Message to Admins</CardTitle>
          <CardDescription>
            Visible only to you and club administrators.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={createAdminMessageAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="msg-subject">Subject</Label>
              <Input id="msg-subject" name="subject" required maxLength={160} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="msg-body">Message</Label>
              <Textarea id="msg-body" name="body" required rows={4} maxLength={6000} />
            </div>
            <Button type="submit">Send Message</Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold">My Threads ({(messages ?? []).length})</h2>
        {(messages ?? []).map((m) => {
          const threadReplies = repliesByMsg.get(m.id) ?? [];
          return (
            <Card key={m.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>{m.subject}</CardTitle>
                  <Badge variant="outline">{m.status.replaceAll("_", " ")}</Badge>
                </div>
                <CardDescription>
                  Sent {new Date(m.created_at).toLocaleString()}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="whitespace-pre-wrap text-sm text-neutral-200">{m.body}</p>

                {threadReplies.map((r) => (
                  <div
                    key={r.id}
                    className="rounded border border-neutral-800 bg-neutral-950/60 p-3 text-xs"
                  >
                    <div className="mb-1 flex justify-between text-neutral-400">
                      <span>{r.is_admin_reply ? "Admin" : "You"}</span>
                      <span>{new Date(r.created_at).toLocaleString()}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-neutral-200">{r.body}</p>
                  </div>
                ))}

                {m.status !== "closed" ? (
                  <form action={replyAdminMessageAction} className="space-y-2 pt-2">
                    <input type="hidden" name="messageId" value={m.id} />
                    <Textarea name="body" required rows={2} placeholder="Write a reply..." />
                    <Button type="submit" size="sm" variant="outline">
                      Reply
                    </Button>
                  </form>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export default function MessagesPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="font-serif text-3xl tracking-tight">Admin Messages</h1>
        <p className="text-sm text-neutral-400">
          Private communication channel with Unpublished administrators.
        </p>
      </div>
      <Suspense
        fallback={
          <div className="h-48 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <MyMessagesContent />
      </Suspense>
    </main>
  );
}
