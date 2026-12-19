const TYPE_LABELS = {
  running: "Бег",
  cycling: "Велосипед",
  walking: "Ходьба",
  swimming: "Плавание",
  strength_training: "Силовая",
  fitness_equipment: "Тренажёр",
  yoga: "Йога",
};

const cards = document.querySelector("#cards");
const bars = document.querySelector("#bars");
const activities = document.querySelector("#activities");
const setup = document.querySelector("#setup");
const banner = document.querySelector("#banner");
const form = document.querySelector("#key-form");

function text(value, suffix = "") {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value}${suffix}`;
}

function shortDate(iso) {
  if (!iso) return "";
  const [, month, day] = iso.split("-");
  return `${day}.${month}`;
}

function render(data) {
  cards.classList.remove("hidden");
  document.querySelector("#layout").classList.remove("hidden");
  const today = data.today || {};
  const items = [
    ["Шаги", text(today.steps), today.stepGoal ? `цель ${today.stepGoal}` : ""],
    ["Сон", text(today.sleepHours, " ч"), today.sleepScore ? `оценка ${today.sleepScore}` : ""],
    ["Пульс покоя", text(today.restingHr), "уд/мин"],
    ["Body Battery", text(today.bodyBattery), today.stress != null ? `стресс ${today.stress}` : ""],
  ];
  cards.innerHTML = items
    .map(
      ([label, value, note]) =>
        `<article class="card"><span>${label}</span><strong>${value}</strong><em>${note}</em></article>`
    )
    .join("");

  const maxSteps = Math.max(1, ...data.days.map((day) => day.steps || 0));
  bars.innerHTML = data.days
    .map((day) => {
      const height = Math.round(((day.steps || 0) / maxSteps) * 100);
      return `<div class="bar" title="${day.date}: ${day.steps || 0} шагов"><i style="height:${height}%"></i><b>${shortDate(day.date)}</b></div>`;
    })
    .join("");

  activities.innerHTML = data.activities.length
    ? data.activities
        .map((item) => {
          const bits = [
            TYPE_LABELS[item.type] || item.type,
            item.distanceKm ? `${item.distanceKm} км` : "",
            item.durationMin ? `${item.durationMin} мин` : "",
            item.avgHr ? `${item.avgHr} уд/мин` : "",
          ].filter(Boolean);
          return `<article class="activity"><strong>${item.name}</strong><span>${shortDate((item.start || "").slice(0, 10))}</span><span>${bits.join(" · ")}</span></article>`;
        })
        .join("")
    : `<p>За эти две недели тренировок нет.</p>`;
}

function showBanner(message, isError) {
  banner.textContent = message;
  banner.classList.toggle("error", Boolean(isError));
  banner.classList.toggle("hidden", !message);
}

async function loadDashboard(demo = false) {
  showBanner(demo ? "Это пример, не данные часов." : "", false);
  const response = await fetch(demo ? "/api/dashboard?demo=1" : "/api/dashboard");
  const data = await response.json();
  if (data.error === "missing_key" || data.hasKey === false && data.source === "none") {
    setup.classList.remove("hidden");
    showBanner("Ключ ещё не сохранён. Вставьте новый ключ Garmin локально или откройте пример.", false);
    return;
  }
  if (!response.ok || data.error) {
    showBanner("Garmin не отдал данные. Проверьте, что ключ новый и активный.", true);
    return;
  }
  setup.classList.add("hidden");
  if (data.source === "demo") showBanner("Это пример, не данные часов.", false);
  else if (data.warnings && data.warnings.length) {
    showBanner("Часть показателей Garmin не ответила. Показано то, что пришло.", false);
  }
  render(data);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const apiKey = new FormData(form).get("apiKey");
  const response = await fetch("/api/key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey }),
  });
  if (!response.ok) {
    showBanner("Ключ не похож на Personal API key. Он должен начинаться с GCDC_.", true);
    return;
  }
  form.reset();
  loadDashboard(false);
});

document.querySelector("#refresh").addEventListener("click", () => loadDashboard(false));
document.querySelector("#demo").addEventListener("click", () => loadDashboard(true));
loadDashboard(new URLSearchParams(location.search).get("demo") === "1");
