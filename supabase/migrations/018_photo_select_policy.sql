-- 018: удаление своего старого фото.
-- Storage при remove() сначала ищет объект через SELECT-политику; без неё удаляется 0 файлов и ошибки нет.
-- Публичные URL бакета photos работают без политик, поэтому SELECT разрешаем только на свою папку <uid>/.
drop policy if exists "photos: select own" on storage.objects;
create policy "photos: select own" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

select count(*) as photo_policies from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'photos:%';
