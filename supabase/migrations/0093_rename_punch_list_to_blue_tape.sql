-- Punch List was the project status for the walkthrough. Blue Tape replaces
-- it. Jobs already on punch_list move to blue_tape; the check constraint no
-- longer accepts punch_list. Task-level is_punch_list is a different flag
-- and is not touched.
update projects set status = 'blue_tape' where status = 'punch_list';

alter table projects drop constraint if exists projects_status_check;
alter table projects add constraint projects_status_check
  check (status in (
    'lead', 'vetting', 'estimating', 'proposed', 'pre_construction',
    'active', 'blue_tape', 'closed', 'warranty', 'on_hold', 'lost'
  ));
