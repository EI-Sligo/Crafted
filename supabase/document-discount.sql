-- Manual discount on quotations/invoices/POs: percentage or fixed amount,
-- applied to the ex-VAT subtotal before VAT (see src/utils/businessDocuments.ts).
alter table public.business_documents
 add column if not exists discount_type text not null default 'none'
   check(discount_type in('none','percent','fixed')),
 add column if not exists discount_value numeric not null default 0
   check(discount_value>=0 and (discount_type<>'percent' or discount_value<=100));
notify pgrst,'reload schema';
