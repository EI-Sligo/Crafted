// Canonical subscription-plan ordering, shared by the user Subscriptions
// page and Admin → Prices so both always show the same order:
// type group first (Homeowner → Tradesperson → Employer →
// Supplier/Manufacturer → Training Provider), then price ascending.
// sort_order (admin-editable) only breaks ties between equal-priced plans.
export const PLAN_TYPE_GROUPS = [
  { id: 'homeowner', label: 'Homeowner' },
  { id: 'tradesperson', label: 'Tradesperson' },
  { id: 'employer', label: 'Employer' },
  { id: 'supplier_manufacturer', label: 'Supplier / Manufacturer' },
  { id: 'training_provider', label: 'Training Provider' },
] as const;
export type PlanTypeGroupId = (typeof PLAN_TYPE_GROUPS)[number]['id'];

const PLAN_GROUP_BY_PRODUCT: Record<string, PlanTypeGroupId> = {
  homeowner_free: 'homeowner',
  apprentice_sponsor: 'tradesperson',
  master_contractor: 'tradesperson',
  bus_tier_2: 'employer',
  bus_tier_3: 'supplier_manufacturer',
  provider_public: 'training_provider',
  provider_private: 'training_provider',
};

export const SUBSCRIPTION_PRODUCT_IDS = Object.keys(PLAN_GROUP_BY_PRODUCT);
export const isSubscriptionProduct = (productId: string): boolean => productId in PLAN_GROUP_BY_PRODUCT;
export const planTypeGroup = (productId: string): PlanTypeGroupId | null => PLAN_GROUP_BY_PRODUCT[productId] ?? null;
export const planTypeGroupLabel = (productId: string): string =>
  PLAN_TYPE_GROUPS.find((g) => g.id === planTypeGroup(productId))?.label ?? 'Other';
const groupIndex = (productId: string): number => {
  const i = PLAN_TYPE_GROUPS.findIndex((g) => g.id === planTypeGroup(productId));
  return i === -1 ? PLAN_TYPE_GROUPS.length : i;
};

export interface PlanOrderKeys { productId: string; price: number; sortOrder?: number | null; name?: string; }

/** Compare two plans by type group, then price ascending, then sort_order, then name. */
export function comparePlans(a: PlanOrderKeys, b: PlanOrderKeys): number {
  return groupIndex(a.productId) - groupIndex(b.productId)
    || (Number(a.price) || 0) - (Number(b.price) || 0)
    || (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    || (a.name || a.productId).localeCompare(b.name || b.productId);
}

export function sortPlans<T>(items: readonly T[], keys: (item: T) => PlanOrderKeys): T[] {
  return [...items].sort((a, b) => comparePlans(keys(a), keys(b)));
}

/** Plans bucketed into type groups in display order; empty groups omitted. */
export function groupPlans<T>(items: readonly T[], keys: (item: T) => PlanOrderKeys):
  { id: PlanTypeGroupId; label: string; items: T[] }[] {
  const sorted = sortPlans(items, keys);
  return PLAN_TYPE_GROUPS
    .map((g) => ({ id: g.id, label: g.label, items: sorted.filter((i) => planTypeGroup(keys(i).productId) === g.id) }))
    .filter((g) => g.items.length > 0);
}
