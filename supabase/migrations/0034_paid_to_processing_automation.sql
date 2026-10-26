-- 0034: automate Paid -> Processing after 24 hours

alter table public.orders add column if not exists paid_at timestamptz;

create or replace function public.move_paid_orders_to_processing()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  moved integer := 0;
  o record;
begin
  for o in
    select id from public.orders
    where status = 'paid'
      and paid_at is not null
      and paid_at <= now() - interval '24 hours'
  loop
    update public.orders set status = 'processing' where id = o.id and status = 'paid';
    if found then
      insert into public.order_status_history (order_id, status)
      values (o.id, 'processing');
      moved := moved + 1;
    end if;
  end loop;
  return moved;
end;
$$;

select cron.schedule(
  'move-paid-orders-to-processing',
  '17 * * * *',
  $$ select public.move_paid_orders_to_processing(); $$
);
