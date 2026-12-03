// Page selectors, versioned separately so a marketplace layout change is a
// one-file fix (FSD "Selectors config"). Each list is tried in order.
globalThis.RESALE_SELECTORS = {
  version: "2026-12-03",
  ebay: {
    searchCard: ["li.s-card", "li.s-item", "ul.srp-results > li[data-listingid]"],
    title: [".s-card__title", ".s-item__title", "[role=heading]"],
    price: [".s-card__price", ".s-item__price"],
    caption: [".s-card__caption", ".s-item__caption", ".s-item__title--tag", ".POSITIVE"],
    condition: [".s-card__subtitle", ".s-item__subtitle .SECONDARY_INFO", ".SECONDARY_INFO"],
    link: ["a.su-link", "a.s-item__link", "a[href*='/itm/']"],
  },
};
