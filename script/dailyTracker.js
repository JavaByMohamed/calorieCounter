// ===== User Profiles & Daily Tracker =====
// All data lives in Firebase. No localStorage/sessionStorage.
// Active user session stored in a cookie.

// --- Cookie helpers ---
function getCookie(name) {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : "";
}

// --- User Profile helpers (Firebase only) ---
async function getUsers() {
  if (typeof cloudLoadAllUsers === "function" && typeof isFirebaseReady === "function" && isFirebaseReady()) {
    const users = await cloudLoadAllUsers();
    return users || {};
  }
  return {};
}

async function saveUser(key, userData) {
  if (typeof cloudSaveUser === "function" && typeof isFirebaseReady === "function" && isFirebaseReady()) {
    await cloudSaveUser(key, userData);
    console.log(`☁️ User "${key}" saved to database`);
  }
}

function getActiveUsername() {
  return getCookie("activeUser");
}

async function getActiveUser() {
  const key = getActiveUsername();
  if (!key) return null;
  if (typeof cloudLoadUser === "function" && typeof isFirebaseReady === "function" && isFirebaseReady()) {
    const user = await cloudLoadUser(key);
    return user || null;
  }
  return null;
}

async function updateUserGoals(username, goals) {
  const key = username.toLowerCase();
  const user = await getActiveUser();
  if (!user) return;
  user.goals = {
    calories: parseFloat(goals.calories) || 0,
    caloriesMin: user.goals?.caloriesMin || 0,
    caloriesMax: user.goals?.caloriesMax || 0,
    protein: parseFloat(goals.protein) || 0,
    fat: parseFloat(goals.fat) || 0,
    carbs: parseFloat(goals.carbs) || 0,
    fiber: parseFloat(goals.fiber) || 0,
  };
  await saveUser(key, user);
}

// --- Meal History (Firebase only) ---
async function getMealHistory() {
  if (typeof cloudLoadAllMealHistory === "function" && typeof isFirebaseReady === "function" && isFirebaseReady()) {
    const meals = await cloudLoadAllMealHistory();
    return meals || [];
  }
  return [];
}

function getMealsForUserAndDate(allMeals, username, dateStr) {
  return allMeals.filter((meal) => {
    const mealUser = (meal.username || "").toLowerCase();
    const mealDate = meal.date ? meal.date.substring(0, 10) : "";
    // Only show meals that were explicitly added to the tracker (eaten meals)
    return meal.addedToTracker && mealUser === username.toLowerCase() && mealDate === dateStr;
  });
}

// --- Workout History (Firebase only) ---
async function getWorkoutsForUser(username) {
  if (typeof cloudLoadWorkouts === "function" && typeof isFirebaseReady === "function" && isFirebaseReady()) {
    const workouts = await cloudLoadWorkouts(username);
    return workouts || [];
  }
  return [];
}

function getWorkoutsForDate(workouts, dateStr) {
  return workouts.filter((w) => w.date === dateStr);
}

// --- Compute daily totals ---
// Tracker entries already store the correct eaten amount in totals (perServing × servingsEaten)
function computeDayTotals(meals) {
  const totals = { calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 };
  meals.forEach((meal) => {
    totals.calories += (meal.totals.calories || 0);
    totals.protein += (meal.totals.protein || 0);
    totals.fat += (meal.totals.fat || 0);
    totals.carbs += (meal.totals.carbs || 0);
    totals.fiber += (meal.totals.fiber || 0);
  });
  return totals;
}

// --- UI Elements ---
const notLoggedInSection = document.getElementById("notLoggedInSection");
const profileSection = document.getElementById("profileSection");
const trackerContent = document.getElementById("trackerContent");
const trackerDate = document.getElementById("trackerDate");
const macroProgress = document.getElementById("macroProgress");
const dayMeals = document.getElementById("dayMeals");
const dayWorkouts = document.getElementById("dayWorkouts");
const updateGoalsBtn = document.getElementById("updateGoalsBtn");
const userStatsSection = document.getElementById("userStatsSection");
const userStatsContent = document.getElementById("userStatsContent");
const addMealViewBtn = document.getElementById("addMealViewBtn");
const quickTrackerEntryForm = document.getElementById("quickTrackerEntryForm");
const weeklyBmrSummary = document.getElementById("weeklyBmrSummary");

function formatDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTodayStr() {
  return formatDateInputValue(new Date());
}

function shiftDate(dateStr, days) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const d = new Date(year, month - 1, day);
  d.setDate(d.getDate() + days);
  return formatDateInputValue(d);
}

function parseDateInputValue(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function getWeekStartMonday(dateStr) {
  const d = parseDateInputValue(dateStr);
  const diffToMonday = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diffToMonday);
  return formatDateInputValue(d);
}

function getWeekRangeFromDate(dateStr) {
  const start = getWeekStartMonday(dateStr);
  const end = shiftDate(start, 6);
  return { start, end };
}

function getMealsForUserAndDateRange(allMeals, username, startDate, endDate) {
  const normalizedUsername = (username || "").toLowerCase();
  return allMeals.filter((meal) => {
    const mealUser = (meal.username || "").toLowerCase();
    const mealDate = meal.date ? meal.date.substring(0, 10) : "";
    return meal.addedToTracker && mealUser === normalizedUsername && mealDate >= startDate && mealDate <= endDate;
  });
}

function buildLocalDateTimeString(dateStr) {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const seconds = String(now.getSeconds()).padStart(2, "0");
  return `${dateStr}T${hours}:${minutes}:${seconds}`;
}

// ==================== DONUT CHART (pure canvas) ====================
function drawDonutChart(canvas, consumed, goals) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  const cx = w / 2, cy = h / 2, radius = 80, thickness = 28;

  ctx.clearRect(0, 0, w, h);

  const macros = [
    { label: "Protein", value: consumed.protein, goal: goals.protein, color: "#3498db" },
    { label: "Fat", value: consumed.fat, goal: goals.fat, color: "#f39c12" },
    { label: "Carbs", value: consumed.carbs, goal: goals.carbs, color: "#9b59b6" },
    { label: "Fiber", value: consumed.fiber, goal: goals.fiber, color: "#1abc9c" },
  ];

  const total = macros.reduce((s, m) => s + (m.value || 0), 0);

  if (total === 0) {
    // Empty state
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = "#e0e0e0";
    ctx.lineWidth = thickness;
    ctx.stroke();
    ctx.fillStyle = "#999";
    ctx.font = "14px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("No data yet", cx, cy + 5);
    return macros;
  }

  let startAngle = -Math.PI / 2;
  macros.forEach((m) => {
    const sliceAngle = (m.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, startAngle + sliceAngle);
    ctx.strokeStyle = m.color;
    ctx.lineWidth = thickness;
    ctx.stroke();
    startAngle += sliceAngle;
  });

  // Center text
  ctx.fillStyle = "#333";
  ctx.font = "bold 18px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`${consumed.calories.toFixed(0)}`, cx, cy - 10);
  ctx.font = "11px Segoe UI, sans-serif";
  ctx.fillStyle = "#888";
  if (goals.caloriesMin && goals.caloriesMax) {
    ctx.fillText(`${goals.caloriesMin}–${goals.caloriesMax}`, cx, cy + 8);
    ctx.fillText(`kcal range`, cx, cy + 22);
  } else {
    ctx.fillText(`/ ${goals.calories.toFixed(0)} kcal`, cx, cy + 14);
  }

  return macros;
}

function renderDonutLegend(macros) {
  const legend = document.getElementById("donutLegend");
  legend.innerHTML = macros.map((m) =>
    `<span class="legend-item"><span class="legend-dot" style="background:${m.color}"></span>${m.label}: ${(m.value || 0).toFixed(1)}g / ${(m.goal || 0).toFixed(0)}g</span>`
  ).join("");
}

// ==================== PROGRESS BARS ====================
function renderMacroProgress(goals, consumed) {
  const caloriesMin = goals.caloriesMin || 0;
  const caloriesMax = goals.caloriesMax || goals.calories || 0;
  const calEaten = consumed.calories || 0;
  const hasCalorieRange = caloriesMin > 0 && caloriesMax > 0;

  const macros = [
    { label: "Protein", key: "protein", unit: "g", color: "#3498db" },
    { label: "Fat", key: "fat", unit: "g", color: "#f39c12" },
    { label: "Carbs", key: "carbs", unit: "g", color: "#9b59b6" },
    { label: "Fiber", key: "fiber", unit: "g", color: "#1abc9c" },
  ];

  let html = '<div class="macro-progress-container">';

  // Calorie range bar (BMR – TDEE)
  if (caloriesMin > 0 && caloriesMax > 0) {
    const pct = caloriesMax > 0 ? Math.min(100, (calEaten / caloriesMax) * 100) : 0;
    const minPct = caloriesMax > 0 ? (caloriesMin / caloriesMax) * 100 : 0;
    const belowMin = calEaten < caloriesMin;
    const overMax = calEaten > caloriesMax;
    const barColor = overMax ? '#e74c3c' : (belowMin ? '#f39c12' : '#27ae60');

    let statusText;
    if (overMax) {
      statusText = `⚠️ Over TDEE by ${(calEaten - caloriesMax).toFixed(0)} kcal`;
    } else if (belowMin) {
      statusText = `⚠️ Below BMR — eat at least ${(caloriesMin - calEaten).toFixed(0)} more kcal`;
    } else {
      statusText = `✅ In range — ${(caloriesMax - calEaten).toFixed(0)} kcal left until TDEE`;
    }

    html += `
      <div class="macro-row">
        <div class="macro-label">
          <strong>Calories</strong>
          <span class="macro-numbers">${calEaten.toFixed(0)} kcal</span>
        </div>
        <div class="macro-bar-bg" style="position:relative;">
          <div class="macro-bar-fill" style="width:${pct}%; background:${barColor};"></div>
          <div class="calorie-range-marker" style="position:absolute; left:${minPct}%; top:0; bottom:0; width:2px; background:#333; opacity:0.5;" title="BMR (${caloriesMin} kcal)"></div>
        </div>
        <div class="macro-range-labels" style="display:flex; justify-content:space-between; font-size:11px; color:#888; margin-top:2px;">
          <span>BMR: ${caloriesMin} kcal</span>
          <span>TDEE: ${caloriesMax} kcal</span>
        </div>
        <div class="macro-remaining ${overMax ? 'over-text' : ''}" style="margin-top:2px;">
          ${statusText}
        </div>
      </div>
    `;
  } else {
    // No BMR/TDEE set — show basic calorie bar
    const goal = goals.calories || 0;
    const pct = goal > 0 ? Math.min(100, (calEaten / goal) * 100) : 0;
    const over = calEaten > goal && goal > 0;
    html += `
      <div class="macro-row">
        <div class="macro-label">
          <strong>Calories</strong>
          <span class="macro-numbers">${calEaten.toFixed(1)} / ${goal.toFixed(0)} kcal</span>
        </div>
        <div class="macro-bar-bg">
          <div class="macro-bar-fill ${over ? 'over' : ''}" style="width:${pct}%; background:${over ? '#e74c3c' : '#e74c3c'};"></div>
        </div>
        <div class="macro-remaining">
          ${goal === 0 ? '⚠️ <a href="bmi-bmr.html">Calculate BMI & BMR</a> to set your calorie range' : (over ? `⚠️ Over by ${(calEaten - goal).toFixed(1)} kcal` : `✅ ${(goal - calEaten).toFixed(1)} kcal left`)}
        </div>
      </div>
    `;
  }

  // Other macros
  macros.forEach((m) => {
    const goal = goals[m.key] || 0;
    const eaten = consumed[m.key] || 0;

    if (hasCalorieRange && goal > 0) {
      // Scale macro range by calorie range ratio (BMR/TDEE)
      const rangeMax = goal;
      const rangeMin = (goal * (caloriesMin / caloriesMax));
      const pct = Math.min(100, (eaten / rangeMax) * 100);
      const minPct = (rangeMin / rangeMax) * 100;
      const belowMin = eaten < rangeMin;
      const overMax = eaten > rangeMax;
      const barColor = overMax ? '#e74c3c' : m.color;

      let statusText;
      if (overMax) {
        statusText = `⚠️ Over range by ${(eaten - rangeMax).toFixed(1)} ${m.unit}`;
      } else if (belowMin) {
        statusText = `⚠️ Below range — add ${(rangeMin - eaten).toFixed(1)} ${m.unit}`;
      } else {
        statusText = `✅ In range — ${(rangeMax - eaten).toFixed(1)} ${m.unit} left until max`;
      }

      html += `
        <div class="macro-row">
          <div class="macro-label">
            <strong>${m.label}</strong>
            <span class="macro-numbers">${eaten.toFixed(1)} ${m.unit}</span>
          </div>
          <div class="macro-bar-bg" style="position:relative;">
            <div class="macro-bar-fill" style="width:${pct}%; background:${barColor};"></div>
            <div class="calorie-range-marker" style="position:absolute; left:${minPct}%; top:0; bottom:0; width:2px; background:#333; opacity:0.5;" title="Min range (${rangeMin.toFixed(1)} ${m.unit})"></div>
          </div>
          <div class="macro-range-labels" style="display:flex; justify-content:space-between; font-size:11px; color:#888; margin-top:2px;">
            <span>Min: ${rangeMin.toFixed(1)} ${m.unit}</span>
            <span>Max: ${rangeMax.toFixed(1)} ${m.unit}</span>
          </div>
          <div class="macro-remaining ${overMax ? 'over-text' : ''}" style="margin-top:2px;">
            ${statusText}
          </div>
        </div>
      `;
      return;
    }

    const remaining = Math.max(0, goal - eaten);
    const pct = goal > 0 ? Math.min(100, (eaten / goal) * 100) : 0;
    const over = eaten > goal && goal > 0;

    html += `
      <div class="macro-row">
        <div class="macro-label">
          <strong>${m.label}</strong>
          <span class="macro-numbers">${eaten.toFixed(1)} / ${goal.toFixed(0)} ${m.unit}</span>
        </div>
        <div class="macro-bar-bg">
          <div class="macro-bar-fill ${over ? 'over' : ''}" style="width:${pct}%; background:${over ? '#e74c3c' : m.color};"></div>
        </div>
        <div class="macro-remaining ${over ? 'over-text' : ''}">
          ${goal === 0 ? '—' : (over ? `⚠️ Over by ${(eaten - goal).toFixed(1)} ${m.unit}` : `✅ ${remaining.toFixed(1)} ${m.unit} left`)}
        </div>
      </div>
    `;
  });
  html += "</div>";
  macroProgress.innerHTML = html;
}

// --- Save meal history helper ---
async function saveMealHistory(history) {
  if (typeof cloudSaveAllMealHistory === "function" && typeof isFirebaseReady === "function" && isFirebaseReady()) {
    await cloudSaveAllMealHistory(history);
  }
}

// ==================== DAY MEALS ====================
function renderDayMeals(meals, dateStr) {
  if (meals.length === 0) {
    dayMeals.innerHTML = `<p>No meals logged for this day. <a href="meal.html?date=${encodeURIComponent(dateStr)}">Add a meal →</a></p>`;
    return;
  }

  let html = `<h4>🍽️ Meals Eaten (${meals.length})</h4>`;
  meals.forEach((meal) => {
    const time = new Date(meal.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const servingsEaten = meal.servingsEaten || 1;
    const totalServings = meal.servings || 1;
    const isQuickEntry = meal.isQuickEntry || !Array.isArray(meal.items) || meal.items.length === 0;
    html += `
      <div class="saved-meal-card">
        <div class="meal-card-header">
          <h4>${meal.name}</h4>
          <span class="meal-date">🕐 ${time}</span>
          ${isQuickEntry ? '<span class="serving-badge">⚡ Quick entry</span>' : ''}
          ${!isQuickEntry && totalServings > 1 ? `<span class="serving-badge">🍽️ ${servingsEaten} of ${totalServings} portions</span>` : ''}
          <div class="meal-card-actions">
            <button class="edit-tracker-meal-btn" data-id="${meal.id}" title="Change portions eaten">✏️ Edit</button>
            ${isQuickEntry ? '' : `<button class="reuse-meal-btn" data-id="${meal.id}" title="Reuse this meal">♻️ Reuse</button>`}
            <button class="delete-btn delete-tracker-meal-btn" data-id="${meal.id}" title="Remove from tracker">🗑️ Delete</button>
          </div>
        </div>
        ${isQuickEntry ? `
          <div class="quick-entry-card">
            <p><strong>Logged directly:</strong> ${meal.totals.calories.toFixed(1)} cal | ${meal.totals.protein.toFixed(1)}g protein | ${meal.totals.fat.toFixed(1)}g fat | ${meal.totals.carbs.toFixed(1)}g carbs | ${(meal.totals.fiber || 0).toFixed(1)}g fiber</p>
          </div>
        ` : `
          <table>
            <thead><tr><th>Ingredient</th><th>Amount (g)</th><th>Calories</th><th>Protein</th><th>Fat</th><th>Carbs</th><th>Fiber</th></tr></thead>
            <tbody>
              ${meal.items.map((item) => `<tr><td>${item.name}</td><td>${item.amount.toFixed(1)}</td><td>${item.calories.toFixed(1)}</td><td>${item.protein.toFixed(1)}</td><td>${item.fat.toFixed(1)}</td><td>${item.carbs.toFixed(1)}</td><td>${(item.fiber || 0).toFixed(1)}</td></tr>`).join("")}
            </tbody>
          </table>
        `}
        <p class="meal-totals">
          <strong>Logged:</strong> ${meal.totals.calories.toFixed(1)} cal |
          ${meal.totals.protein.toFixed(1)}g protein |
          ${meal.totals.fat.toFixed(1)}g fat |
          ${meal.totals.carbs.toFixed(1)}g carbs |
          ${(meal.totals.fiber || 0).toFixed(1)}g fiber
        </p>
        ${meal.perServing ? `<p class="meal-totals" style="color:#888;"><strong>Per portion:</strong> ${meal.perServing.calories} cal | ${meal.perServing.protein}g P | ${meal.perServing.fat}g F | ${meal.perServing.carbs}g C | ${meal.perServing.fiber || 0}g fiber</p>` : ''}
      </div>`;
  });
  dayMeals.innerHTML = html;

  // Attach delete handlers — remove meal from tracker
  dayMeals.querySelectorAll(".delete-tracker-meal-btn").forEach((btn) => {
    btn.addEventListener("click", async function () {
      const id = parseInt(this.getAttribute("data-id"));
      if (confirm(`Remove this entry from ${dateStr}?`)) {
        let allHistory = await getMealHistory();
        allHistory = allHistory.filter((m) => m.id !== id);
        await saveMealHistory(allHistory);
        refreshTracker();
      }
    });
  });

  // Attach edit handlers — change how many portions were eaten
  dayMeals.querySelectorAll(".edit-tracker-meal-btn").forEach((btn) => {
    btn.addEventListener("click", async function () {
      const id = parseInt(this.getAttribute("data-id"));
      let allHistory = await getMealHistory();
      const meal = allHistory.find((m) => m.id === id);
      if (!meal) {
        return;
      }

      if (meal.isQuickEntry) {
        const updatedName = prompt("Edit entry name:", meal.name || "Quick entry");
        if (updatedName === null) return;

        const calories = prompt("Calories (kcal):", meal.totals?.calories ?? 0);
        if (calories === null) return;
        const protein = prompt("Protein (g):", meal.totals?.protein ?? 0);
        if (protein === null) return;
        const fat = prompt("Fat (g):", meal.totals?.fat ?? 0);
        if (fat === null) return;
        const carbs = prompt("Carbs (g):", meal.totals?.carbs ?? 0);
        if (carbs === null) return;
        const fiber = prompt("Fiber (g):", meal.totals?.fiber ?? 0);
        if (fiber === null) return;

        const totals = {
          calories: +(parseFloat(calories) || 0).toFixed(1),
          protein: +(parseFloat(protein) || 0).toFixed(1),
          fat: +(parseFloat(fat) || 0).toFixed(1),
          carbs: +(parseFloat(carbs) || 0).toFixed(1),
          fiber: +(parseFloat(fiber) || 0).toFixed(1),
        };

        if (totals.calories < 0 || totals.protein < 0 || totals.fat < 0 || totals.carbs < 0 || totals.fiber < 0) {
          alert("Please enter valid positive values.");
          return;
        }

        meal.name = updatedName.trim() || "Quick entry";
        meal.totals = totals;
        meal.perServing = { ...totals };
        meal.items = [];

        await saveMealHistory(allHistory);
        refreshTracker();
        return;
      }

      if (!meal.perServing) {
        alert("Cannot edit this meal — no per-serving data available.");
        return;
      }

      const totalServings = meal.servings || 1;
      const currentEaten = meal.servingsEaten || 1;
      const newServings = prompt(
        `This recipe makes ${totalServings} portion${totalServings > 1 ? 's' : ''}.\nCurrently logged: ${currentEaten} portion${currentEaten > 1 ? 's' : ''}.\n\nHow many portions did you eat?`,
        currentEaten
      );
      if (newServings === null) return;

      const parsed = parseInt(newServings);
      if (isNaN(parsed) || parsed < 1) {
        alert("Please enter a valid number (1 or more).");
        return;
      }

      // Recalculate totals based on new servings eaten
      meal.servingsEaten = parsed;
      meal.totals = {
        calories: +(meal.perServing.calories * parsed).toFixed(1),
        protein: +(meal.perServing.protein * parsed).toFixed(1),
        fat: +(meal.perServing.fat * parsed).toFixed(1),
        carbs: +(meal.perServing.carbs * parsed).toFixed(1),
        fiber: +((meal.perServing.fiber || 0) * parsed).toFixed(1),
      };
      meal.name = meal.name.replace(/ \(x\d+\)$/, "") + (parsed > 1 ? ` (x${parsed})` : "");

      await saveMealHistory(allHistory);
      refreshTracker();
    });
  });

  // Attach reuse handlers — reuse meal with portion selection
  dayMeals.querySelectorAll(".reuse-meal-btn").forEach((btn) => {
    btn.addEventListener("click", async function () {
      const id = parseInt(this.getAttribute("data-id"));
      let allHistory = await getMealHistory();
      const meal = allHistory.find((m) => m.id === id);
      if (!meal) return;

      const totalServings = meal.servings || 1;
      let portionsToLog = 1;

      if (totalServings > 1 && meal.perServing) {
        const input = prompt(
          `This recipe makes ${totalServings} portions.\nHow many portions do you want to log?`,
          "1"
        );
        if (input === null) return;
        portionsToLog = Math.max(1, parseInt(input) || 1);
      }

      // Store meal data with portion selection in sessionStorage
      const reuseData = {
        ...meal,
        _requestedPortions: portionsToLog,
        _targetDate: trackerDate.value || getTodayStr(),
      };
      sessionStorage.setItem("reuseMeal", JSON.stringify(reuseData));
      window.location.href = `meal.html?date=${encodeURIComponent(trackerDate.value || getTodayStr())}`;
    });
  });
}

// ==================== DAY WORKOUTS ====================
function renderDayWorkouts(workouts) {
  if (workouts.length === 0) {
    dayWorkouts.innerHTML = '<p>No workouts logged for this day. <a href="workout.html">Log a workout →</a></p>';
    return;
  }

  let html = `<h4>💪 Workouts (${workouts.length} exercises)</h4>
    <table class="workout-table"><thead><tr><th>Muscle</th><th>Exercise</th><th>Weight (kg)</th><th>Sets</th><th>Reps</th></tr></thead><tbody>`;
  workouts.forEach((w) => {
    html += `<tr>
      <td><span class="muscle-tag ${w.muscleGroup}">${capitalize(w.muscleGroup)}</span></td>
      <td>${w.name}</td><td>${w.weight}</td><td>${w.sets}</td><td>${w.reps}</td>
    </tr>`;
  });
  html += "</tbody></table>";
  dayWorkouts.innerHTML = html;
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// ==================== USER STATS (BMI/BMR/Diet Plan) ====================
function renderUserStats(user) {
  if (!user.bmi && !user.bmr && !user.dietPlan) {
    userStatsSection.style.display = "none";
    return;
  }
  userStatsSection.style.display = "block";

  let html = '<div class="stats-cards">';
  if (user.bmi) {
    html += `<div class="stat-card">
      <span class="stat-icon">⚖️</span>
      <div><strong>BMI:</strong> ${user.bmi} <span class="stat-sub">(${user.bmiCategory || ''})</span></div>
    </div>`;
  }
  if (user.bmr) {
    html += `<div class="stat-card">
      <span class="stat-icon">🔥</span>
      <div><strong>BMR:</strong> ${user.bmr} kcal/day <span class="stat-sub">(minimum)</span></div>
    </div>`;
  }
  if (user.tdee) {
    html += `<div class="stat-card">
      <span class="stat-icon">⚡</span>
      <div><strong>TDEE:</strong> ${user.tdee} kcal/day <span class="stat-sub">(maximum)</span></div>
    </div>`;
  }
  if (user.bmr && user.tdee) {
    html += `<div class="stat-card" style="background:linear-gradient(135deg,#e8f8f0,#e8f0f8);border:2px solid #27ae60;">
      <span class="stat-icon">🎯</span>
      <div><strong>Allowed Range:</strong> ${user.bmr} – ${user.tdee} kcal/day</div>
    </div>`;
  }
  if (user.dietPlan) {
    html += `<div class="stat-card">
      <span class="stat-icon">🥗</span>
      <div><strong>Diet Plan:</strong> ${user.dietPlan}</div>
    </div>`;
  }
  html += '</div>';

  if (user.bodyStats) {
    html += `<p class="body-stats-line">
      <strong>Age:</strong> ${user.bodyStats.age || '—'} |
      <strong>Height:</strong> ${user.bodyStats.height || '—'} cm |
      <strong>Weight:</strong> ${user.bodyStats.weight || '—'} kg |
      <strong>Gender:</strong> ${user.bodyStats.gender === 'm' ? 'Male' : 'Female'} |
      <strong>Activity:</strong> ${user.bodyStats.activityLabel || '—'}
    </p>`;
  }

  html += `<p style="margin-top:10px;"><a href="bmi-bmr.html">📊 Recalculate BMI & BMR →</a></p>`;
  userStatsContent.innerHTML = html;
}

// ==================== WEEK SUMMARY ====================
function renderWeeklyBmrSummary(user, username, currentDate, allMeals) {
  if (!weeklyBmrSummary) return;

  const { start, end } = getWeekRangeFromDate(currentDate);
  const weekMeals = getMealsForUserAndDateRange(allMeals, username, start, end);
  const weekTotals = computeDayTotals(weekMeals);

  const bmrPerDay = Number(user?.bmr) || Number(user?.goals?.caloriesMin) || 0;
  const weekTarget = bmrPerDay > 0 ? bmrPerDay * 7 : 0;
  const consumed = weekTotals.calories || 0;

  const weekStartLabel = parseDateInputValue(start).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const weekEndLabel = parseDateInputValue(end).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  if (weekTarget <= 0) {
    weeklyBmrSummary.innerHTML = `
      <div class="weekly-goal-card">
        <div class="weekly-goal-header">Week window: ${weekStartLabel} - ${weekEndLabel}</div>
        <div class="weekly-goal-text">⚠️ Calculate <a href="bmi-bmr.html">BMI & BMR</a> to enable full-week BMR tracking.</div>
      </div>
    `;
    return;
  }

  const pct = Math.min(100, (consumed / weekTarget) * 100);
  const remaining = weekTarget - consumed;
  const isOver = remaining < 0;
  const statusText = isOver
    ? `⚠️ You exceeded your weekly BMR target by ${Math.abs(remaining).toFixed(0)} kcal.`
    : `✅ You have ${remaining.toFixed(0)} kcal left for this week.`;

  weeklyBmrSummary.innerHTML = `
    <div class="weekly-goal-card">
      <div class="weekly-goal-header">Week window: ${weekStartLabel} - ${weekEndLabel} (Mon 00:00 to Sun 23:59)</div>
      <div class="weekly-goal-values">
        <strong>${consumed.toFixed(0)} kcal</strong> eaten / <strong>${weekTarget.toFixed(0)} kcal</strong> BMR target
      </div>
      <div class="weekly-goal-bar-bg">
        <div class="weekly-goal-bar-fill ${isOver ? "over" : ""}" style="width:${pct}%;"></div>
      </div>
      <div class="weekly-goal-text ${isOver ? "over-text" : ""}">${statusText}</div>
    </div>
  `;
}

function renderWeekSummaryAsync(username, currentDate, allMeals, allWorkouts) {
  const container = document.getElementById("weekSummary");
  const { start } = getWeekRangeFromDate(currentDate);
  let html = '<div class="week-grid">';

  for (let i = 0; i < 7; i++) {
    const dateStr = shiftDate(start, i);
    const meals = getMealsForUserAndDate(allMeals, username, dateStr);
    const totals = computeDayTotals(meals);
    const workouts = getWorkoutsForDate(allWorkouts, dateStr);
    const isToday = dateStr === getTodayStr();
    const dayLabel = new Date(dateStr + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

    html += `
      <div class="week-day-card ${isToday ? 'today' : ''} ${meals.length === 0 ? 'empty' : ''}">
        <div class="week-day-label">${dayLabel}</div>
        <div class="week-day-cal">${totals.calories.toFixed(0)} kcal</div>
        <div class="week-day-detail">
          🍽️ ${meals.length} meal${meals.length !== 1 ? 's' : ''} · 💪 ${workouts.length} exercise${workouts.length !== 1 ? 's' : ''}
        </div>
      </div>
    `;
  }
  html += "</div>";
  container.innerHTML = html;
}

// ==================== MAIN REFRESH ====================
async function refreshTracker() {
  const username = getActiveUsername();

  if (!username) {
    notLoggedInSection.style.display = "block";
    profileSection.style.display = "none";
    trackerContent.style.display = "none";
    userStatsSection.style.display = "none";
    return;
  }

  // Load user from Firebase
  const user = await getActiveUser();
  if (!user) {
    notLoggedInSection.style.display = "block";
    profileSection.style.display = "none";
    trackerContent.style.display = "none";
    userStatsSection.style.display = "none";
    return;
  }

  // Logged in — show only this user's data
  notLoggedInSection.style.display = "none";
  profileSection.style.display = "block";
  document.getElementById("profileUsername").textContent = user.name;

  // Fill goals from database
  const goals = user.goals || { calories: 0, caloriesMin: 0, caloriesMax: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 };
  document.getElementById("editCalories").value = goals.calories || 0;
  document.getElementById("editProtein").value = goals.protein || 0;
  document.getElementById("editFat").value = goals.fat || 0;
  document.getElementById("editCarbs").value = goals.carbs || 0;
  document.getElementById("editFiber").value = goals.fiber || 0;

  // User stats (BMI/BMR/Diet)
  renderUserStats(user);

  // Show tracker
  trackerContent.style.display = "block";
  if (!trackerDate.value) trackerDate.value = getTodayStr();

  const dateStr = trackerDate.value;

  // Load meal history and workouts from Firebase
  const allMeals = await getMealHistory();
  const dayMealsData = getMealsForUserAndDate(allMeals, username, dateStr);
  const consumed = computeDayTotals(dayMealsData);

  const allWorkouts = await getWorkoutsForUser(username);
  const dayWorkoutsData = getWorkoutsForDate(allWorkouts, dateStr);

  // Donut chart
  const canvas = document.getElementById("macroDonut");
  const macros = drawDonutChart(canvas, consumed, goals);
  renderDonutLegend(macros);

  // Progress bars
  renderMacroProgress(goals, consumed);

  // Day meals & workouts
  renderDayMeals(dayMealsData, dateStr);
  renderDayWorkouts(dayWorkoutsData);

  // Week summary (calendar week, Monday 00:00 to Sunday 23:59)
  renderWeeklyBmrSummary(user, username, dateStr, allMeals);
  renderWeekSummaryAsync(username, dateStr, allMeals, allWorkouts);
}

// --- Event Listeners ---
trackerDate.addEventListener("change", refreshTracker);

document.getElementById("todayBtn").addEventListener("click", () => {
  trackerDate.value = getTodayStr();
  refreshTracker();
});

document.getElementById("prevDayBtn").addEventListener("click", () => {
  if (trackerDate.value) {
    trackerDate.value = shiftDate(trackerDate.value, -1);
    refreshTracker();
  }
});

document.getElementById("nextDayBtn").addEventListener("click", () => {
  if (trackerDate.value) {
    trackerDate.value = shiftDate(trackerDate.value, 1);
    refreshTracker();
  }
});

if (addMealViewBtn) {
  addMealViewBtn.addEventListener("click", () => {
    const selectedDate = trackerDate.value || getTodayStr();
    sessionStorage.setItem("trackerTargetDate", selectedDate);
    window.location.href = `meal.html?date=${encodeURIComponent(selectedDate)}`;
  });
}

if (quickTrackerEntryForm) {
  import("./barcodeScanner.js").then(({ attachBarcodeButtons }) => {
    attachBarcodeButtons((product) => {
      // Scanner already saved new products to the ingredient database
      const input = prompt(`Amount of "${product.name}" eaten (grams)?`, "100");
      const grams = parseFloat(input);
      if (!grams || grams <= 0) return;
      const f = grams / 100;
      const set = (id, v) => { document.getElementById(id).value = +(v * f).toFixed(1); };
      document.getElementById("quickEntryName").value = `${product.name} (${grams}g)`;
      set("quickEntryCalories", product.calories);
      set("quickEntryProtein", product.protein);
      set("quickEntryFat", product.fat);
      set("quickEntryCarbs", product.carbs);
      set("quickEntryFiber", product.fiber || 0);
    });
  });
  quickTrackerEntryForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const username = getActiveUsername();
    if (!username) {
      alert("You must be logged in to add entries to the tracker.");
      return;
    }

    const selectedDate = trackerDate.value || getTodayStr();
    const entryName = document.getElementById("quickEntryName").value.trim();
    const calories = parseFloat(document.getElementById("quickEntryCalories").value);
    const protein = parseFloat(document.getElementById("quickEntryProtein").value) || 0;
    const fat = parseFloat(document.getElementById("quickEntryFat").value) || 0;
    const carbs = parseFloat(document.getElementById("quickEntryCarbs").value) || 0;
    const fiber = parseFloat(document.getElementById("quickEntryFiber").value) || 0;

    if (!entryName || Number.isNaN(calories) || calories < 0) {
      alert("Please enter a valid name and calorie value.");
      return;
    }

    if ([protein, fat, carbs, fiber].some((value) => value < 0)) {
      alert("Macros must be 0 or higher.");
      return;
    }

    const totals = {
      calories: +calories.toFixed(1),
      protein: +protein.toFixed(1),
      fat: +fat.toFixed(1),
      carbs: +carbs.toFixed(1),
      fiber: +fiber.toFixed(1),
    };

    const entry = {
      id: Date.now(),
      username,
      name: entryName,
      servings: 1,
      servingsEaten: 1,
      date: buildLocalDateTimeString(selectedDate),
      items: [],
      totals,
      perServing: { ...totals },
      addedToTracker: true,
      isQuickEntry: true,
    };

    const allHistory = await getMealHistory();
    allHistory.unshift(entry);
    await saveMealHistory(allHistory);

    quickTrackerEntryForm.reset();
    document.getElementById("quickEntryProtein").value = 0;
    document.getElementById("quickEntryFat").value = 0;
    document.getElementById("quickEntryCarbs").value = 0;
    document.getElementById("quickEntryFiber").value = 0;
    alert(`Quick entry added to ${selectedDate}.`);
    refreshTracker();
  });
}

updateGoalsBtn.addEventListener("click", async () => {
  const username = getActiveUsername();
  if (!username) return;
  await updateUserGoals(username, {
    calories: document.getElementById("editCalories").value,
    protein: document.getElementById("editProtein").value,
    fat: document.getElementById("editFat").value,
    carbs: document.getElementById("editCarbs").value,
    fiber: document.getElementById("editFiber").value,
  });
  alert("Goals updated and saved to database!");
  refreshTracker();
});

// --- Init ---
if (typeof waitForFirebase === "function") {
  waitForFirebase().then(() => refreshTracker());
} else {
  refreshTracker();
}
