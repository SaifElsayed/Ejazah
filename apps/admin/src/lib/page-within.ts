// 002:T154: a list read by page number never stays past its last page. What empties that page (a
// decision on its one row, another administrator's) would otherwise leave an empty tab with no pager
// to leave it by; the list goes back to the last page its answer counts.

/** Moves `page` back to the last page `listed` counts, while it is past it. Called in the render. */
export function keepPageWithin(
  page: number,
  setPage: (page: number) => void,
  listed: { readonly total: number; readonly pageSize: number } | undefined,
): void {
  if (listed === undefined) return;
  const last = Math.max(1, Math.ceil(listed.total / listed.pageSize));
  if (page > last) setPage(last);
}
