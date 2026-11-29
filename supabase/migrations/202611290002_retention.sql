begin;
create extension if not exists pg_cron;
select cron.schedule('wyl-hourly-retention', '17 * * * *', $job$
  select wyl_private.purge();
  delete from cron.job_run_details
  where end_time < now() - interval '7 days'
    and jobid in (select jobid from cron.job where jobname = 'wyl-hourly-retention' and username = current_user);
$job$);
commit;
