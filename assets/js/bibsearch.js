import { highlightSearchTerm } from "./highlight-search-term.js";

document.addEventListener("DOMContentLoaded", function () {
  const input = document.getElementById("bibsearch");
  const status = document.getElementById("bibsearch-status");
  if (!input || !status) return;

  const selector = ".publications ol.bibliography > li";
  const normalize = (text) => text.toLowerCase().replace(/\s+/g, " ").trim();
  const papers = Array.from(document.querySelectorAll(selector), (item) => ({
    item,
    text: normalize(
      Array.from(item.querySelectorAll(".title, .author, .periodical"), (field) =>
        field.dataset.authors || field.textContent
      ).join(" ")
    ),
  }));
  let timer;

  function filterItems() {
    const term = normalize(input.value);
    let count = 0;
    for (const { item, text } of papers) {
      item.hidden = !text.includes(term);
      if (!item.hidden) count++;
    }

    // The site groups its bibliography by year, with a heading before each list.
    document.querySelectorAll(".publications ol.bibliography").forEach((list) => {
      list.hidden = !list.querySelector(":scope > li:not([hidden])");
      const heading = list.previousElementSibling;
      if (heading && heading.matches("h2.bibliography")) heading.hidden = list.hidden;
    });

    status.textContent = count === 0
      ? "No matching publications. Try another term or clear the search."
      : count + (count === 1 ? " publication" : " publications");

    if (window.CSS && CSS.highlights && window.Highlight) {
      highlightSearchTerm({ search: term, selector });
    }
  }

  function readHash() {
    clearTimeout(timer);
    const raw = window.location.hash.slice(1);
    let value = raw;
    try {
      value = decodeURIComponent(raw);
    } catch (error) {
      // A literal percent sign in the URL is valid search text.
    }
    // Preserve direct links to a paper instead of filtering by its citation key.
    input.value = value && document.getElementById(value) ? "" : value;
    filterItems();
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(filterItems, 200);
  });
  window.addEventListener("hashchange", readHash);
  readHash();
});
