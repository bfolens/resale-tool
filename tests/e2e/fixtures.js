// Stand-in eBay pages for the extension end-to-end test. They copy the structure
// of eBay's real sell pages as seen on 2026-12-03 (class names, field names, the
// item-specific pickers, styled dropdowns over hidden selects, the description
// editor in an iframe) but are much simpler and are NOT eBay's code.

// /sl/prelist/suggest: "Tell us what you're selling" + Search.
exports.prelist = `<!doctype html><html><body>
<h1>Start your listing</h1>
<input type="text" class="textbox__control" aria-label="Tell us what you're selling" placeholder="Tell us what you're selling" id="kw">
<button type="button" class="keyword-suggestion__button btn btn--primary" aria-label="Search"
  onclick="location.href='/sl/prelist/identify?title='+encodeURIComponent(document.getElementById('kw').value)">Search</button>
</body></html>`;

// /sl/prelist/identify: catalog matches, "Continue without match", then the condition dialog.
exports.identify = `<!doctype html><html><body>
<h1>Find a match</h1>
<button type="button" class="product-button">Some catalog product</button>
<button type="button" class="textual-display prelist-radix__next-action btn btn--secondary"
  onclick="document.getElementById('dlg').style.display='block'">Continue without match</button>
<div id="dlg" role="dialog" style="display:none">
  <h2>Confirm details</h2>
  <div><input type="radio" name="condition" value="1000" id="c-1000"><label for="c-1000">New</label></div>
  <div><input type="radio" name="condition" value="1500" id="c-1500"><label for="c-1500">Open box</label></div>
  <div><input type="radio" name="condition" value="3000" id="c-3000"><label for="c-3000">Used</label></div>
  <div><input type="radio" name="condition" value="7000" id="c-7000"><label for="c-7000">For parts or not working</label></div>
  <button type="button" class="textual-display condition-dialog-radix__continue-btn btn btn--primary"
    onclick="const c=document.querySelector('input[name=condition]:checked'); if(c) location.href='/lstng?draftId=1&mode=AddItem&cond='+c.value">Continue to listing</button>
</div>
</body></html>`;

const specific = (name, current, options) => `
<div class="se-field">
  <button type="button" class="fake-link tooltip__host">${name}</button>
  <button type="button" name="attributes.${name}" class="se-expand-button__button fake-menu-button__button"
    onclick="this.nextElementSibling.style.display='block'">${current || name}</button>
  <div class="se-filter-menu-button__menu-container" style="display:none">
    <input type="text" name="search-box-attributes${name}" class="textbox__control" aria-label="Search or enter your own."
      oninput="const c=this.parentElement; const v=this.value.toLowerCase(); c.querySelectorAll('[role=menuitemradio]').forEach(o=>o.style.display=o.textContent.toLowerCase().includes(v)?'block':'none'); const a=c.querySelector('.se-filter-menu-button__add-custom-value'); a.innerHTML='<span>Add custom value</span>'+this.value; a.style.display=this.value?'block':'none';">
    ${options.map((o) => `<div role="menuitemradio" onclick="pick(this,'${name}')">${o}</div>`).join("")}
    <button type="button" class="se-filter-menu-button__add-custom-value" style="display:none" onclick="pick(this,'${name}')"></button>
  </div>
</div>`;

const listbox = (name, options, selected) => `
<div class="listbox-button listbox-button--fluid">
  <button type="button" class="listbox-button__control btn btn--form" onclick="this.parentElement.querySelector('.opts').style.display='block'">${options.find((o) => o[0] === selected)[1]}</button>
  <div class="opts" style="display:none">
    ${options.map(([v, t]) => `<div role="option" data-v="${v}" onclick="choose(this,'${name}')">${t}</div>`).join("")}
  </div>
  <select name="${name}" hidden>${options.map(([v, t]) => `<option value="${v}"${v === selected ? " selected" : ""}>${t}</option>`).join("")}</select>
</div>`;

// /lstng: the listing form.
exports.form = ({ withPrice = true } = {}) => `<!doctype html><html><head><script>
function pick(el, name) {
  const btn = document.querySelector('button[name="attributes.' + name + '"]');
  btn.textContent = el.textContent.replace(/^Add custom value/, '');
  el.closest('.se-filter-menu-button__menu-container').style.display = 'none';
}
function choose(el, name) {
  const wrap = el.closest('.listbox-button');
  wrap.querySelector('select').value = el.dataset.v;
  wrap.querySelector('button').textContent = el.textContent;
  wrap.querySelector('.opts').style.display = 'none';
  if (name === 'format') renderPricing();
}
function renderPricing() {
  const fixed = document.querySelector('select[name=format]').value === 'FixedPrice';
  document.getElementById('pricing').innerHTML = fixed
    ? (${withPrice} ? '<label for="p">Item price</label><input id="p" name="price" type="text">' : '<div id="p-missing">Price (moved)</div>')
    : '<label for="sb">Starting bid</label><input id="sb" name="startPrice" value="3.90">';
}
</script></head><body onload="renderPricing()">
<h1>Complete your listing</h1>
<section><h2>Photos & video</h2><div id="cnt">0/25</div>
  <input type="file" accept="image/*,image/heic,video/mp4" multiple id="photos" style="display:none"
    onchange="const n=this.files.length; window.__uploaded=(window.__uploaded||0)+n; setTimeout(()=>{document.getElementById('cnt').textContent=window.__uploaded+'/25'; this.value='';}, 300)"></section>
<section><label for="t">Item title</label><input id="t" name="title" type="text" value="Sony WH-1000XM4 headphones"></section>
<section><h2>Item specifics</h2>
  <div>Suggested item specifics<div>Type: Over-Ear</div>
    <button type="button" class="fake-link" onclick="document.querySelector('button[name=&quot;attributes.Type&quot;]').textContent='Over-Ear'">Apply all</button></div>
  <div class="summary__attributes--section-container"><span class="textual-display">Required</span>
    ${specific("Brand", "", ["Sony", "Bose", "Sennheiser"])}
    ${specific("Type", "", ["Over-Ear", "In-Ear"])}
    ${specific("Model", "", [])}
  </div>
  <div class="summary__attributes--section-container"><span class="textual-display">Additional (optional)</span>
    ${specific("Color", "", ["Black", "Silver"])}
  </div>
</section>
<section><h2>Condition</h2><button type="button" name="condition" id="summary-condition-field-value" class="smry--value fake-link">Used</button></section>
<section><h2>Description</h2>
  <textarea name="description" hidden></textarea>
  <iframe id="se-rte-frame__summary" title="Description" srcdoc="<body><div class='se-rte-editor__rich' contenteditable='true' role='textbox' aria-label='Description'></div></body>"></iframe>
</section>
<section><h2>Pricing</h2>
  ${listbox("format", [["ChineseAuction", "Auction"], ["FixedPrice", "Buy It Now"]], "ChineseAuction")}
  <div id="pricing"></div>
  <label><input type="checkbox" name="bestOfferEnabled" checked> Allow offers</label>
</section>
<section><h2>Delivery</h2>
  ${listbox("domesticShippingType", [["ACTUAL_RATE", "Standard shipping: Small to medium items"], ["FREIGHT_RATE", "Freight: Large items"], ["NOT_SPECIFIED", "No shipping. Local pickup only"]], "NOT_SPECIFIED")}
  <div>Package weight <input name="majorWeight" value="2"> lbs. <input name="minorWeight" value=""> oz.</div>
  <div>Cost type ${listbox("domesticShippingType", [["FLAT_RATE", "Flat: Same cost to all buyers"], ["ACTUAL_RATE", "Calculated: Cost varies by buyer location"]], "FLAT_RATE")}</div>
  <div>Cost <input name="domesticShippingPrice1" value=""></div>
  <label><input type="checkbox" name="freeShipping" checked> Offer free shipping</label>
  <label><input type="checkbox" name="localPickup"> Add local pickup</label>
</section>
<button type="button" class="btn btn--large btn--primary" aria-label="List it" id="listit" onclick="window.__submitted = true; document.title='SUBMITTED'">List it</button>
<button type="button" class="btn btn--large" aria-label="Save for later">Save for later</button>
</body></html>`;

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
