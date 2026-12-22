import Link from "next/link";
import { Suspense } from "react";
import { listVisibleEvents } from "@/features/events/queries";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function formatDate(iso: string | null, tz: string) {
  if (!iso) return "TBD";
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: tz,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toUTCString();
  }
}

async function EventsList() {
  const events = await listVisibleEvents();

  if (events.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-neutral-400">
          No events have been published yet.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      {events.map((ev) => (
        <Link key={ev.id} href={`/events/${ev.slug}`} className="block group">
          <Card className="transition group-hover:border-neutral-600">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="group-hover:text-white">{ev.title}</CardTitle>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{ev.mode}</Badge>
                  <Badge variant={ev.status === "open" ? "success" : "secondary"}>
                    {ev.status.replaceAll("_", " ")}
                  </Badge>
                </div>
              </div>
              {ev.theme ? (
                <CardDescription>Theme: {ev.theme}</CardDescription>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-wrap gap-6 text-xs text-neutral-400">
              <span>Deadline: {formatDate(ev.deadline_at, ev.timezone)}</span>
              <span>Results: {formatDate(ev.results_at, ev.timezone)}</span>
              <span>Timezone: {ev.timezone}</span>
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  );
}

export default function EventsPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="font-serif text-3xl tracking-tight">Writing Events</h1>
        <p className="text-sm text-neutral-400">
          Monthly competitions, rubrics, submission windows, and results.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="h-40 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <EventsList />
      </Suspense>
    </main>
  );
}
