-- Migration 0011: Storage buckets and storage.objects policies

-- 1. Public story covers (images only, max 2 MiB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('story-covers', 'story-covers', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Private quarantine bucket for direct signed PDF uploads (max 10 MiB)
--    No client SELECT/INSERT/UPDATE/DELETE policies; uploads use server-minted signed upload URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('submission-uploads', 'submission-uploads', false, 10485760, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 3. Private canonical anonymized PDF bucket (writes via service_role only -> owner_id stays NULL)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-submissions', 'event-submissions', false, 10485760, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- story-covers policies
create policy story_covers_public_read on storage.objects for select
  using (bucket_id = 'story-covers');

create policy story_covers_member_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'story-covers'
    and private.is_active()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy story_covers_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'story-covers'
    and (
      ((storage.foldername(name))[1] = auth.uid()::text and private.is_active())
      or private.is_admin()
    )
  );

-- event-submissions read policy (uses CASE-safe UUID extractor to avoid 22P02 across buckets)
create policy event_submissions_read on storage.objects for select
  using (
    bucket_id = 'event-submissions'
    and private.try_extract_submission_id(bucket_id, name) is not null
    and private.can_read_submission(private.try_extract_submission_id(bucket_id, name))
  );
