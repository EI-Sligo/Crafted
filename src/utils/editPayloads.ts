// Pure edit-payload mapping (unit-tested): client MarketplaceItem fields ->
// marketplace_items DB row. Live schema column is price_euros (numeric);
// paid-placement fields are never included.
export interface MarketplaceEditable {
  title?: string;
  description?: string;
  price?: number;
  category?: string;
  condition?: string;
  images?: string[];
  isSold?: boolean;
  location?: { town: string; county: string; latitude: number; longitude: number };
}

export function buildMarketplaceEditRow(editable: MarketplaceEditable): Record<string, any> {
  const row: Record<string, any> = {};
  if (editable.title !== undefined) row.title = editable.title;
  if (editable.description !== undefined) row.description = editable.description;
  if (editable.price !== undefined) row.price_euros = Number(editable.price);
  if (editable.category !== undefined) row.category = editable.category;
  if (editable.condition !== undefined) row.condition = editable.condition;
  if (editable.images !== undefined) row.images = editable.images;
  if (editable.isSold !== undefined) row.is_sold = Boolean(editable.isSold);
  if (editable.location !== undefined) {
    row.town = editable.location.town;
    row.county = editable.location.county;
    row.latitude = editable.location.latitude;
    row.longitude = editable.location.longitude;
  }
  return row;
}
