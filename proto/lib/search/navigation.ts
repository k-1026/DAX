type SearchRouter = {
  refresh: () => void;
  replace: (href: string, options: { scroll: boolean }) => void;
};

export function navigateSearch(router: SearchRouter, href: string, currentHref: string) {
  if (href === currentHref) router.refresh();
  else router.replace(href, { scroll: false });
}
