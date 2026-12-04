export function categoryFromParam(value: string | string[] | undefined): number | undefined {
  return typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : undefined;
}

export function listingHref(id: string, categoryId?: number, token?: string) {
  const query = new URLSearchParams();
  if (categoryId !== undefined) query.set("category_id", String(categoryId));
  if (token) query.set("t", token);
  const suffix = query.toString();
  return `/listings/${id}${suffix ? `?${suffix}` : ""}`;
}
