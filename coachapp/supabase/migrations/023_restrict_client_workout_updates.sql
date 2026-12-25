-- Restrict client updates to the workout fields used by the client UI.
-- This migration is idempotent and can be safely reapplied.

begin;

create or replace function public.guard_client_workout_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Server-side service-role operations have no end-user UID. Trainers keep
  -- their existing ability to edit the full workout row.
  if auth.uid() is null or auth.uid() = old.trainer_id then
    return new;
  end if;

  if tg_table_name = 'workout_assignments' then
    if exists (
      select 1
      from public.clients c
      where c.id = old.client_id
        and c.profile_id = auth.uid()
    ) and (to_jsonb(new) - array[
      'completed', 'completed_at', 'client_scores', 'liked_by', 'fatigue'
    ]) is distinct from (to_jsonb(old) - array[
      'completed', 'completed_at', 'client_scores', 'liked_by', 'fatigue'
    ]) then
      raise insufficient_privilege using message = 'Clients may only update workout results';
    end if;
  elsif tg_table_name = 'group_workouts' then
    if public.is_group_member(old.group_id)
      and (to_jsonb(new) - array['liked_by']) is distinct from (to_jsonb(old) - array['liked_by']) then
      raise insufficient_privilege using message = 'Clients may only update workout likes';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_client_workout_assignment_update on public.workout_assignments;
create trigger guard_client_workout_assignment_update
before update on public.workout_assignments
for each row execute function public.guard_client_workout_update();

drop trigger if exists guard_client_group_workout_update on public.group_workouts;
create trigger guard_client_group_workout_update
before update on public.group_workouts
for each row execute function public.guard_client_workout_update();

drop policy if exists "workouts_client_update_completed" on public.workout_assignments;
create policy "workouts_client_update_completed" on public.workout_assignments
  for update
  using (client_id in (select id from public.clients where profile_id = auth.uid()))
  with check (client_id in (select id from public.clients where profile_id = auth.uid()));

drop policy if exists "group_workouts_member_update" on public.group_workouts;
create policy "group_workouts_member_update" on public.group_workouts
  for update
  using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id));

commit;
