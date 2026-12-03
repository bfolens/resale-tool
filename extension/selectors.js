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
    // When nothing matches exactly, eBay adds "Results matching fewer words" below a divider;
    // cards after it are other items and are ignored. Matched by class, then by text.
    fewerWordsDivider: [".srp-river-answer--REWRITE_START", "li.srp-river-answer"],
    fewerWordsText: /matching fewer words|fewer words/i,
  },
  // eBay listing flow. Each field: CSS candidates first, then label/aria text to
  // search for. Not yet verified on a live signed-in form: fix here if a step fails.
  ebayPrelist: {
    search: {
      css: ["input[name='keywords']", "input[aria-label*='selling' i]", "input[placeholder*='selling' i]", "input[type='search']"],
      labels: [/tell us what you.re selling/i, /what are you selling/i, /enter brand, model/i],
    },
  },
  ebayForm: {
    photos: { css: ["input[type='file'][accept*='image']", "input[type='file']"], labels: [] },
    title: { css: ["input[name='title']", "input#title", "textarea[name='title']"], labels: [/^item title/i, /^title$/i] },
    brand: { css: ["input[name='attributes.Brand']", "input[name*='Brand']"], labels: [/^brand$/i] },
    model: { css: ["input[name='attributes.Model']", "input[name*='Model']"], labels: [/^model$/i] },
    condition: { css: ["select[name='condition']", "select[name*='condition' i]"], labels: [/^condition$/i, /item condition/i] },
    description: {
      css: ["textarea[name='description']", "div[contenteditable='true'][aria-label*='description' i]", "iframe[title*='description' i]", "iframe#se-rte-frame__summary"],
      labels: [/^description$/i, /item description/i],
    },
    format: { css: ["select[name='format']", "select[name*='format' i]"], labels: [/^format$/i, /pricing format/i] },
    price: { css: ["input[name='price']", "input[name*='binPrice' i]", "input[name*='price' i]"], labels: [/^(buy it now )?price$/i, /item price/i] },
    localPickup: { css: ["input[name*='localPickup' i]", "input[value*='LocalPickup' i]"], labels: [/local pickup/i] },
    // The platform's own submit button: only ever highlighted, never clicked.
    postButton: { css: ["button[type='submit']"], labels: [/^list it$/i, /^list item$/i, /^post listing$/i] },
  },
};
