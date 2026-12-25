import Link from "next/link";
import { Suspense } from "react";
import { setUserRoleAction, toggleUserActiveAction } from "@/features/admin/actions";
import { listAdminUsers } from "@/features/admin/queries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

async function UsersList() {
  const users = await listAdminUsers();

  return (
    <div className="space-y-4">
      {users.map((u) => (
        <Card key={u.id}>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{u.username}</CardTitle>
              <div className="flex items-center gap-2">
                <Badge variant={u.role === "admin" ? "warning" : "secondary"}>
                  {u.role}
                </Badge>
                {u.deactivated_at ? (
                  <Badge variant="destructive">deactivated</Badge>
                ) : (
                  <Badge variant="success">active</Badge>
                )}
              </div>
            </div>
            <CardDescription className="font-mono text-xs">
              {u.id} · Joined {new Date(u.created_at).toLocaleDateString()}
              {u.deactivated_reason ? ` · Reason: ${u.deactivated_reason}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-4">
            <form action={setUserRoleAction} className="flex items-center gap-2">
              <input type="hidden" name="targetId" value={u.id} />
              <input
                type="hidden"
                name="newRole"
                value={u.role === "admin" ? "member" : "admin"}
              />
              <Input
                name="reason"
                required
                minLength={5}
                placeholder="Role change reason (>=5 chars)"
                className="h-8 w-full text-xs sm:w-52"
              />
              <Button type="submit" variant="outline" size="sm">
                {u.role === "admin" ? "Demote to Member" : "Promote to Admin"}
              </Button>
            </form>

            {!u.anonymized_at ? (
              <form action={toggleUserActiveAction} className="flex items-center gap-2">
                <input type="hidden" name="targetId" value={u.id} />
                <input
                  type="hidden"
                  name="mode"
                  value={u.deactivated_at ? "reactivate" : "deactivate"}
                />
                <Input
                  name="reason"
                  required
                  minLength={5}
                  placeholder="Status reason (>=5 chars)"
                  className="h-8 w-full text-xs sm:w-48"
                />
                <Button
                  type="submit"
                  variant={u.deactivated_at ? "secondary" : "destructive"}
                  size="sm"
                >
                  {u.deactivated_at ? "Reactivate" : "Deactivate"}
                </Button>
              </form>
            ) : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6">
      <div>
        <Link href="/admin" className="text-sm text-neutral-400 hover:text-white">
          ← Admin Dashboard
        </Link>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">User Management</h1>
        <p className="text-sm text-neutral-400">
          Manage roles and account activation. Last-admin protection and separation-of-duties are enforced in PostgreSQL.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="h-48 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <UsersList />
      </Suspense>
    </main>
  );
}
