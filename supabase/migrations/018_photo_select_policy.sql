-- 018: видалення свого старого фото.
-- Storage під час remove() спершу шукає об'єкт через SELECT-політику; без неї видаляється 0 файлів і помилки немає.
-- Публічні URL бакета photos працюють без політик, тому SELECT дозволяємо лише на свою теку <uid>/.
drop policy if exists "photos: select own" on storage.objects;
create policy "photos: select own" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

select count(*) as photo_policies from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'photos:%';
