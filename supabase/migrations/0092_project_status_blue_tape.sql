-- Adds the project status 'blue_tape' (the punch-list / final-walkthrough
-- stage, shown as "Blue Tape", between Active and Closed). Does not update
-- or reassign any existing row.
alter table projects drop constraint if exists projects_status_check;
alter table projects add constraint projects_status_check
  check (status in (
    'lead', 'vetting', 'estimating', 'proposed', 'pre_construction',
    'active', 'blue_tape', 'closed', 'warranty', 'on_hold', 'punch_list', 'lost'
  ));
