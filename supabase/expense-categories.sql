-- Custom expense categories saved per user (tool_records kind expense_category).
alter table public.tool_records drop constraint if exists tool_records_kind_check;
alter table public.tool_records add constraint tool_records_kind_check
  check(kind in('tool','snag','customer','timesheet','mileage','expense','cert','stock','reminder','review_request','rams','price_item','expense_category'));
notify pgrst,'reload schema';
