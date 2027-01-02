-- Crafted Price Book: My Prices & Services stored as owner-only tool_records.
-- data: {category, unit, price (ex VAT), costPrice, vatRate, notes, trade}
alter table public.tool_records drop constraint if exists tool_records_kind_check;
alter table public.tool_records add constraint tool_records_kind_check
  check(kind in('tool','snag','customer','timesheet','mileage','expense','cert','stock','reminder','review_request','rams','price_item'));
notify pgrst,'reload schema';
