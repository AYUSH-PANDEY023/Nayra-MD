// Filters the list of every command while you type.
const form = document.querySelector("#search");
const box = form.querySelector("input");
const status = form.querySelector("[role=status]");
const sections = [...document.querySelectorAll(".everything section")].map(
  (section) => ({
    section,
    title: section.querySelector("h2").textContent.toLowerCase(),
    rows: [...section.querySelectorAll("li")].map((row) => ({
      row,
      text: row.textContent.toLowerCase(),
    })),
  }),
);

function filter() {
  const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const { section, title, rows } of sections) {
    let here = 0;
    for (const { row, text } of rows) {
      row.hidden = !words.every(
        (word) => text.includes(word) || title.includes(word),
      );
      if (!row.hidden) here++;
    }
    section.hidden = !here;
    section.querySelector("h2 span").textContent = here;
    shown += here;
  }
  status.textContent = shown === 1 ? "1 command" : `${shown} commands`;
  document.querySelector("#nothing").hidden = shown > 0;
}
box.addEventListener("input", filter);
form.addEventListener("submit", (event) => event.preventDefault());
if (box.value) filter();
