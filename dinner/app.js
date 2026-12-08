const aliases = new Map(Object.entries({
  "とり": "鶏肉", "とり肉": "鶏肉", "鶏もも": "鶏肉", "鶏もも肉": "鶏肉",
  "鶏むね": "鶏肉", "鶏むね肉": "鶏肉", "ささみ": "鶏肉",
  "豚バラ": "豚肉", "豚バラ肉": "豚肉", "豚こま": "豚肉", "豚ロース": "豚肉",
  "たまご": "卵", "玉子": "卵", "たまねぎ": "玉ねぎ", "タマネギ": "玉ねぎ",
  "とうふ": "豆腐", "じゃが芋": "じゃがいも", "長ねぎ": "ねぎ",
  "にんじん": "にんじん", "人参": "にんじん", "サーモン": "鮭", "サケ": "鮭",
  "サバ": "さば", "挽き肉": "ひき肉", "挽肉": "ひき肉", "ツナ缶": "ツナ"
}));

function parseIngredients(value) {
  return [...new Set(value.normalize("NFKC").trim().split(/[\s,、，]+/u)
    .filter(Boolean).map(word => aliases.get(word) ?? word))];
}

function dailyOrder(key) {
  // A repeatable order that changes with the local calendar date.
  let hash = 2166136261;
  for (const character of key) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

function rankRecipes(ingredients, maxMinutes, style, dateKey) {
  return recipes
    .filter(recipe => (!maxMinutes || recipe.minutes <= maxMinutes) && (!style || recipe.style === style))
    .map(recipe => ({
      recipe,
      matches: ingredients.filter(ingredient => recipe.ingredients.includes(ingredient)),
      order: dailyOrder(dateKey + ":" + recipe.id)
    }))
    .filter(entry => !ingredients.length || entry.matches.length)
    .sort((a, b) => b.matches.length - a.matches.length || a.order - b.order);
}

const form = document.querySelector("#filters");
const input = document.querySelector("#ingredients");
const suggestion = document.querySelector("#suggestion");
const next = document.querySelector("#next");
const dateLabel = document.querySelector("#date");
let candidates = [];
let position = 0;

function localDateKey(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, "0")).join("-");
}

function append(parent, tag, content, className) {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function render() {
  suggestion.replaceChildren();
  next.hidden = candidates.length < 2;
  append(suggestion, "p", "今夜の献立", "kicker");

  const entry = candidates[position];
  if (!entry) {
    append(suggestion, "h2", "候補が見つかりませんでした", "dish");
    append(suggestion, "p", "調理時間を長めにするか、食材や料理の気分を変えてみてください。");
    return;
  }

  const { recipe, matches } = entry;
  append(suggestion, "h2", recipe.name, "dish");
  append(suggestion, "p", `主菜 約${recipe.minutes}分 ・ ${recipe.style} ・ 候補 ${position + 1}/${candidates.length}`, "meta");

  const details = append(suggestion, "div", "", "details");
  append(details, "p", "主な食材　" + recipe.ingredients.join("、"));
  if (matches.length) append(details, "p", "使える食材　" + matches.join("、"));
  append(details, "p", "組み合わせ　" + recipe.side);

  const actions = append(suggestion, "div", "", "actions");
  const search = append(actions, "a", "主菜のレシピを検索（別タブ）");
  search.href = "https://www.google.com/search?" + new URLSearchParams({ q: recipe.name + " レシピ" });
  search.target = "_blank";
  search.rel = "noopener noreferrer";
}

function findDinner() {
  const today = new Date();
  const dateKey = localDateKey(today);
  dateLabel.dateTime = dateKey;
  dateLabel.textContent = new Intl.DateTimeFormat("ja-JP", {
    month: "long", day: "numeric", weekday: "short"
  }).format(today);
  candidates = rankRecipes(
    parseIngredients(input.value),
    Number(document.querySelector("#minutes").value),
    document.querySelector("#style").value,
    dateKey
  );
  position = 0;
  render();
}

form.addEventListener("submit", event => {
  event.preventDefault();
  findDinner();
});
document.querySelectorAll(".chips button").forEach(button => {
  button.addEventListener("click", () => {
    const ingredients = parseIngredients(input.value);
    const ingredient = button.textContent;
    if (!ingredients.includes(ingredient)) {
      input.value = [...ingredients, ingredient].join("、");
    }
    findDinner();
  });
});
next.addEventListener("click", () => {
  position = (position + 1) % candidates.length;
  render();
});
findDinner();
