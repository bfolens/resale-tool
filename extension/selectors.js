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
  // eBay listing flow. Checked against eBay's real signed-in sell pages on 2026-12-03
  // (prelist suggest -> identify -> condition dialog -> /lstng form).
  ebayPrelist: {
    search: {
      css: ["input[aria-label*='selling' i]", "input[placeholder*='selling' i]", "input[name='keywords']"],
      labels: [/tell us what you.re selling/i, /what are you selling/i],
    },
    searchButton: { css: ["button.keyword-suggestion__button", "button[aria-label='Search']"], labels: [] },
    noMatch: { css: ["button.prelist-radix__next-action"], text: /continue without match/i },
    categorySuggestion: ".category-picker__suggested-section button.se-field-card__body",
    conditionRadio: "input[type='radio'][name='condition']",
    conditionGrade: "button.condition-button",
    conditionGradeLabel: ".bold-text",
    conditionGradeContinue: { css: ["button.prelist-radix__condition-grading-cta"], text: /^continue$/i },
    conditionContinue: { css: ["button.condition-dialog-radix__continue-btn"], text: /continue to listing/i },
  },
  ebayForm: {
    photos: { css: ["input[type='file'][accept*='image']", "input[type='file']"], labels: [] },
    title: { css: ["input[name='title']"], labels: [/^item title/i] },
    // Item specifics are buttons that open a search box with options (or "add your own").
    specificButton: (name) => `button[name="attributes.${name}"]`,
    specificSearch: (name) => `input[name="search-box-attributes${name.replace(/\s+/g, "")}"]`,
    specificOption: "[role='menuitemradio'], [role='menuitemcheckbox']",
    specificCustom: "button.se-filter-menu-button__add-custom-value",
    // "Suggested item specifics ... Apply all" (eBay's own suggestions from the photos and title).
    specificsApplyAll: { css: ["button.fake-link"], text: /^apply all$/i },
    // The "Required" group of item specifics.
    specificsSection: ".summary__attributes--section-container",
    requiredLabel: /^required$/i,
    conditionValue: { css: ["button[name='condition']", "#summary-condition-field-value"], labels: [] },
    descriptionFrame: "iframe#se-rte-frame__summary, iframe[title='Description']",
    descriptionEditor: ".se-rte-editor__rich, [contenteditable='true']",
    format: "select[name='format']",
    price: { css: ["input[name='price']"], labels: [/^item price/i, /^buy it now/i] },
    bestOffer: "input[name='bestOfferEnabled']",
    shippingType: "select[name='domesticShippingType']",
    weightLb: "input[name='majorWeight']",
    weightOz: "input[name='minorWeight']",
    flatShippingCost: "input[name='domesticShippingPrice1']",
    freeShipping: "input[name='freeShipping'][type='checkbox']",
    addLocalPickup: "input[name='localPickup'][type='checkbox']",
    // The platform's own List it button: only ever highlighted, never clicked.
    postButton: { css: ["button[aria-label='List it']"], labels: [/^list it$/i] },
  },
};
