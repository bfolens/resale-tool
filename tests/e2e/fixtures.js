// Stand-in eBay pages for the extension end-to-end test. They mimic the kinds
// of controls eBay uses (labelled inputs, selects, file input, contenteditable)
// but are NOT eBay's real markup.
exports.prelist = `<!doctype html><html><body>
<h1>List an item</h1>
<input type="text" aria-label="Tell us what you're selling" id="kw">
<button id="go">Search</button>
</body></html>`;

exports.form = ({ withPrice = true } = {}) => `<!doctype html><html><body>
<form id="f" onsubmit="event.preventDefault(); window.__submitted = true; document.title='SUBMITTED'">
  <div><label>Photos <input type="file" accept="image/*" multiple id="photos"></label></div>
  <div><label for="t">Item title</label><input id="t" name="title"></div>
  <div><label for="c">Condition</label><select id="c" name="condition"><option value="">Select</option><option value="1000">New</option><option value="3000">Used</option><option value="7000">For parts or not working</option></select></div>
  <div><label for="b">Brand</label><input id="b"></div>
  <div><label for="m">Model</label><input id="m"></div>
  <div><label>Description</label><div contenteditable="true" aria-label="Item description" id="d" style="min-height:40px;border:1px solid #ccc"></div></div>
  <div><label for="fmt">Format</label><select id="fmt" name="format"><option value="Auction">Auction</option><option value="FixedPrice">Buy It Now</option></select></div>
  ${withPrice ? '<div><label for="p">Price</label><input id="p" name="price"></div>' : '<div id="p-missing">Price (moved)</div>'}
  <div><label><input type="checkbox" id="lp"> Local pickup</label></div>
  <button type="submit" id="listit">List it</button>
</form></body></html>`;

exports.success = (id) => `<!doctype html><html><body>
<h1>Your listing is now live</h1><a href="https://www.ebay.com/itm/${id}">View listing</a>
</body></html>`;

// Sold-search results page in eBay's card layout (li.s-card). `fewer` adds eBay's
// "Results matching fewer words" divider followed by unrelated cards.
exports.search = ({ cards, fewer = [] }) => {
  const li = ([title, price], i) =>
    `<li class="s-card"><a class="su-link" href="https://www.ebay.com/itm/${100000000000 + i * 1000 + price}"><div class="s-card__title">${title}</div></a>` +
    `<div class="s-card__caption">Sold  Nov ${10 + (i % 15)}, 2026</div><div class="s-card__price">$${price}.00</div></li>`;
  return `<!doctype html><html><body><ul class="srp-results">
${cards.map(li).join("\n")}
${fewer.length ? `<li class="srp-river-answer srp-river-answer--REWRITE_START"><h3>Results matching fewer words</h3></li>` : ""}
${fewer.map((c, i) => li(c, 50 + i)).join("\n")}
</ul></body></html>`;
};
