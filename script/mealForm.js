import { mockNutritionDB, syncFromCloud, addIngredient } from './mockDatabase.js';
import { searchSwedishFood, getFoodNutrition, searchSwedishStoreProducts } from './swedishFoodAPI.js';
import { searchFatSecretFood, getFatSecretFoodDetails, isFatSecretConfigured } from './fatSecretAPI.js';
import { attachBarcodeButtons } from './barcodeScanner.js';

// Example usage
console.log(mockNutritionDB);

// 🇸🇪 Swedish Food API Search Integration
let apiSelectedFood = null;
let currentSearchSource = "stores"; // "stores" (Open Food Facts), "fatsecret", or "livsmedelsverket"
let savedMealRecipes = [];
let editingMealId = null;
let editingMealOriginalDate = null;
let editingMealOriginalUsername = "anonymous";

function formatDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTodayStr() {
  return formatDateInputValue(new Date());
}

function buildLocalDateTimeString(dateStr) {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const seconds = String(now.getSeconds()).padStart(2, "0");
  return `${dateStr}T${hours}:${minutes}:${seconds}`;
}

function resolveInitialTrackerDate() {
  const params = new URLSearchParams(window.location.search);
  const urlDate = params.get("date");
  const storedDate = sessionStorage.getItem("trackerTargetDate");
  if (storedDate) {
    sessionStorage.removeItem("trackerTargetDate");
  }
  return urlDate || storedDate || getTodayStr();
}

function setTrackerDateInput(dateStr) {
  const trackerDateInput = document.getElementById("trackerMealDate");
  if (trackerDateInput) {
    trackerDateInput.value = dateStr || getTodayStr();
  }
}

function resetSaveButtonLabel() {
  const saveMealBtn = document.getElementById("saveMealBtn");
  if (saveMealBtn) {
    saveMealBtn.textContent = "💾 Save Meal to History";
  }
}

function setEditMode(meal) {
  editingMealId = meal.id;
  editingMealOriginalDate = meal.date;
  editingMealOriginalUsername = meal.username || "anonymous";

  const notice = document.getElementById("mealEditNotice");
  const noticeText = document.getElementById("mealEditNoticeText");
  const saveMealBtn = document.getElementById("saveMealBtn");

  if (notice) notice.style.display = "flex";
  if (noticeText) noticeText.textContent = `You are editing \"${meal.name}\" from your meal history.`;
  if (saveMealBtn) saveMealBtn.textContent = "💾 Update Saved Meal";
}

function clearEditMode(removeStoredEdit = true) {
  editingMealId = null;
  editingMealOriginalDate = null;
  editingMealOriginalUsername = "anonymous";

  const notice = document.getElementById("mealEditNotice");
  if (notice) notice.style.display = "none";

  if (removeStoredEdit) {
    sessionStorage.removeItem("editMeal");
  }
  resetSaveButtonLabel();
}

function ensureIngredientDataFromMealItems(items) {
  items.forEach(item => {
    const name = item.name.toLowerCase();
    if (!mockNutritionDB[name] && item.amount > 0) {
      const factor = 100 / item.amount;
      mockNutritionDB[name] = {
        calories: +(item.calories * factor).toFixed(2),
        protein: +(item.protein * factor).toFixed(2),
        fat: +(item.fat * factor).toFixed(2),
        carbs: +(item.carbs * factor).toFixed(2),
        fiber: +((item.fiber || 0) * factor).toFixed(2),
      };
    }
  });
}

function loadMealIntoEditor(meal, options = {}) {
  if (!meal?.items || meal.items.length === 0) return false;

  const { requestedPortions = 1, targetDate = null, editMode = false } = options;
  if (mealItems.length > 0) {
    const shouldReplace = confirm("Replace the current meal in the editor with this one?");
    if (!shouldReplace) return false;
  }

  ensureIngredientDataFromMealItems(meal.items);

  mealItems = meal.items.map(item => ({
    name: item.name.toLowerCase(),
    amount: item.amount,
    calories: item.calories,
    protein: item.protein,
    fat: item.fat,
    carbs: item.carbs,
    fiber: item.fiber || 0,
  }));

  const mealNameInput = document.getElementById("mealName");
  const cleanName = (meal.name || "").replace(/ \(x\d+\)$/, "");
  if (mealNameInput) mealNameInput.value = cleanName;

  const mealServingsInput = document.getElementById("mealServings");
  if (mealServingsInput) mealServingsInput.value = meal.servings || 1;

  const trackerServingsInput = document.getElementById("trackerServings");
  if (trackerServingsInput) trackerServingsInput.value = requestedPortions;

  setTrackerDateInput(targetDate || getTodayStr());

  renderIngredientList("", false);
  displayMeal();

  if (editMode) {
    setEditMode(meal);
  } else {
    clearEditMode();
  }

  return true;
}

async function refreshSavedMealRecipes() {
  const history = await getMealHistory();
  savedMealRecipes = history
    .filter((meal) => !meal.addedToTracker)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

function renderSavedMealSearchResults(query = "") {
  const resultsDiv = document.getElementById("savedMealSearchResults");
  if (!resultsDiv) return;

  const normalizedQuery = query.trim().toLowerCase();
  const matches = (normalizedQuery
    ? savedMealRecipes.filter((meal) => meal.name.toLowerCase().includes(normalizedQuery))
    : savedMealRecipes).slice(0, 8);

  if (matches.length === 0) {
    resultsDiv.innerHTML = '<div class="ingredient-option disabled">No saved meals found</div>';
    resultsDiv.style.display = "block";
    return;
  }

  resultsDiv.innerHTML = matches.map((meal) => {
    const totalWeight = (meal.items || []).reduce((sum, item) => sum + (item.amount || 0), 0);
    return `
      <div class="ingredient-option" data-id="${meal.id}">
        <strong>${meal.name}</strong><br />
        <small>${new Date(meal.date).toLocaleDateString()} · ${totalWeight.toFixed(0)}g total${meal.servings > 1 ? ` · ${meal.servings} servings` : ""}</small>
      </div>
    `;
  }).join("");

  resultsDiv.style.display = "block";
  resultsDiv.querySelectorAll(".ingredient-option:not(.disabled)").forEach((option) => {
    option.addEventListener("click", () => {
      const mealId = parseInt(option.getAttribute("data-id"));
      const selectedMeal = savedMealRecipes.find((meal) => meal.id === mealId);
      if (!selectedMeal) return;

      const searchInput = document.getElementById("savedMealSearch");
      if (searchInput) searchInput.value = selectedMeal.name;
      resultsDiv.style.display = "none";
      loadMealIntoEditor(selectedMeal, {
        requestedPortions: 1,
        targetDate: document.getElementById("trackerMealDate")?.value || resolveInitialTrackerDate(),
        editMode: false,
      });
    });
  });
}

async function initSavedMealSearch() {
  const searchInput = document.getElementById("savedMealSearch");
  const resultsDiv = document.getElementById("savedMealSearchResults");
  if (!searchInput || !resultsDiv) return;

  await refreshSavedMealRecipes();

  let debounceTimer = null;
  searchInput.addEventListener("input", function () {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => renderSavedMealSearchResults(this.value), 150);
  });

  searchInput.addEventListener("focus", function () {
    renderSavedMealSearchResults(this.value);
  });

  document.addEventListener("click", (event) => {
    if (!searchInput.parentElement.contains(event.target)) {
      resultsDiv.style.display = "none";
    }
  });
}

function loadMealFromSession() {
  const editMealRaw = sessionStorage.getItem("editMeal");
  if (editMealRaw) {
    try {
      const editMeal = JSON.parse(editMealRaw);
      loadMealIntoEditor(editMeal, {
        requestedPortions: editMeal.servingsEaten || 1,
        targetDate: document.getElementById("trackerMealDate")?.value || getTodayStr(),
        editMode: true,
      });
      sessionStorage.removeItem("editMeal");
      return;
    } catch (error) {
      console.error("Failed to load meal for editing:", error);
      sessionStorage.removeItem("editMeal");
    }
  }

  const reusedMealRaw = sessionStorage.getItem("reuseMeal");
  if (!reusedMealRaw) return;
  sessionStorage.removeItem("reuseMeal");

  try {
    const meal = JSON.parse(reusedMealRaw);
    loadMealIntoEditor(meal, {
      requestedPortions: meal._requestedPortions || 1,
      targetDate: meal._targetDate || document.getElementById("trackerMealDate")?.value || getTodayStr(),
      editMode: false,
    });
    console.log(`♻️ Reused meal \"${meal.name}\" loaded with ${meal.items.length} items`);
  } catch (error) {
    console.error("Failed to load reused meal:", error);
  }
}

function initAPISearch() {
  const searchInput = document.getElementById("apiSearch");
  const resultsDiv = document.getElementById("apiSearchResults");
  const previewDiv = document.getElementById("apiNutritionPreview");
  if (!searchInput) return;

  // Source toggle buttons
  const sourceToggles = document.querySelectorAll(".api-source-btn");
  sourceToggles.forEach(btn => {
    btn.addEventListener("click", () => {
      sourceToggles.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentSearchSource = btn.getAttribute("data-source");
      // Re-trigger search if there's text
      if (searchInput.value.trim().length >= 2) {
        searchInput.dispatchEvent(new Event("input"));
      }
    });
  });

  let debounceTimer = null;

  searchInput.addEventListener("input", function () {
    clearTimeout(debounceTimer);
    const query = this.value.trim();
    if (query.length < 2) {
      resultsDiv.style.display = "none";
      return;
    }
    debounceTimer = setTimeout(async () => {
      resultsDiv.innerHTML = '<div class="ingredient-option disabled">Searching...</div>';
      resultsDiv.style.display = "block";
      console.log("[API Search] Source:", currentSearchSource, "Query:", query);

      if (currentSearchSource === "fatsecret") {
        // FatSecret — large food database (Swedish region)
        if (!isFatSecretConfigured()) {
          resultsDiv.innerHTML = '<div class="ingredient-option disabled">⚠️ FatSecret not configured. Set API credentials in fatSecretAPI.js</div>';
          return;
        }
        let results = [];
        try {
          results = await searchFatSecretFood(query);
        } catch (e) {
          console.error("FatSecret search failed:", e);
        }
        if (results.length === 0) {
          resultsDiv.innerHTML = '<div class="ingredient-option disabled">No results found on FatSecret.</div>';
        } else {
          window._fatSecretSearchResults = results;
          resultsDiv.innerHTML = results.map((item, idx) =>
            `<div class="ingredient-option" data-index="${idx}">
              <strong>${item.name}</strong>${item.brand ? ` <small>(${item.brand})</small>` : ""}
              ${item.type ? `<br><small>${item.type === "Brand" ? "🏷️ Brand" : "🥗 Generic"}</small>` : ""}
              ${item.description ? `<br><small class="food-desc">${item.description}</small>` : ""}
            </div>`
          ).join("");
          resultsDiv.querySelectorAll(".ingredient-option:not(.disabled)").forEach(opt => {
            opt.addEventListener("click", async () => {
              const item = window._fatSecretSearchResults[parseInt(opt.getAttribute("data-index"))];
              searchInput.value = item.name;
              resultsDiv.style.display = "none";
              previewDiv.style.display = "block";
              previewDiv.innerHTML = "<p>Loading detailed nutrition from FatSecret...</p>";

              const nutrition = await getFatSecretFoodDetails(item.id);
              if (nutrition) {
                showNutritionPreview(previewDiv, nutrition);
              } else {
                // Fall back to basic info from search results
                showNutritionPreview(previewDiv, {
                  name: `${item.name}${item.brand ? " (" + item.brand + ")" : ""}`,
                  calories: item.calories,
                  protein: item.protein,
                  fat: item.fat,
                  carbs: item.carbs,
                  fiber: item.fiber,
                  source: "FatSecret",
                });
              }
            });
          });
        }
      } else if (currentSearchSource === "stores") {
        // Willys API — Swedish grocery store products
        let results = [];
        try {
          results = await searchSwedishStoreProducts(query);
        } catch (e) {
          console.error("Store search failed:", e);
        }
        if (results.length === 0) {
          resultsDiv.innerHTML = '<div class="ingredient-option disabled">No store products found.</div>';
        } else {
          // Store results in a temporary array to avoid JSON-in-attribute issues
          window._storeSearchResults = results;
          resultsDiv.innerHTML = results.map((item, idx) => {
            const hasNutrition = item.calories > 0 || item.protein > 0;
            const nutritionBadge = hasNutrition
              ? `<small style="color:#2ecc71">✅ ${item.calories} kcal</small>`
              : `<small style="color:#999">⏳ Nutrition not available</small>`;
            return `<div class="ingredient-option" data-index="${idx}">
              <strong>${item.name}</strong>${item.brand ? ` <small>(${item.brand})</small>` : ""}
              ${item.volume ? ` <small>${item.volume}</small>` : ""}
              <br>${item.stores ? `<small>🏪 ${item.stores}</small> · ` : ""}${item.price ? `<small>💰 ${item.price}</small> · ` : ""}${nutritionBadge}
            </div>`;
          }).join("");
          resultsDiv.querySelectorAll(".ingredient-option:not(.disabled)").forEach(opt => {
            opt.addEventListener("click", () => {
              const item = window._storeSearchResults[parseInt(opt.getAttribute("data-index"))];
              searchInput.value = item.name;
              resultsDiv.style.display = "none";
              if (item.calories > 0 || item.protein > 0) {
                showNutritionPreview(previewDiv, {
                  name: `${item.name}${item.brand ? " (" + item.brand + ")" : ""}`,
                  calories: item.calories,
                  protein: item.protein,
                  fat: item.fat,
                  carbs: item.carbs,
                  fiber: item.fiber,
                  source: item.source,
                  stores: item.stores,
                });
              } else {
                // No nutrition data — show product info with a note
                previewDiv.style.display = "block";
                previewDiv.innerHTML = `
                  <p><strong>${item.name}</strong>${item.brand ? ` (${item.brand})` : ""}</p>
                  <p>🏪 ${item.stores}${item.price ? ` · 💰 ${item.price}` : ""}${item.volume ? ` · ${item.volume}` : ""}</p>
                  <p style="color:#e67e22">⚠️ Nutrition data not found in Open Food Facts database. You can add it manually below.</p>
                  <p><small>💡 Tip: Check the product packaging or the store's website for accurate nutrition info.</small></p>
                `;
                apiSelectedFood = {
                  name: `${item.name}${item.brand ? " (" + item.brand + ")" : ""}`,
                  calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0,
                };
              }
            });
          });
        }
      } else {
        // Livsmedelsverket — generic Swedish foods
        const results = await searchSwedishFood(query);
        if (results.length === 0) {
          resultsDiv.innerHTML = '<div class="ingredient-option disabled">No results found. Try searching in Swedish.</div>';
        } else {
          resultsDiv.innerHTML = results.map(item =>
            `<div class="ingredient-option" data-id="${item.id}">${item.name}</div>`
          ).join("");
          resultsDiv.querySelectorAll(".ingredient-option:not(.disabled)").forEach(opt => {
            opt.addEventListener("click", async () => {
              searchInput.value = opt.textContent;
              resultsDiv.style.display = "none";
              previewDiv.style.display = "block";
              previewDiv.innerHTML = "<p>Loading nutritional data...</p>";

              const nutrition = await getFoodNutrition(opt.getAttribute("data-id"));
              if (nutrition) {
                showNutritionPreview(previewDiv, nutrition);
              } else {
                previewDiv.innerHTML = "<p>❌ Could not load nutrition data for this item.</p>";
              }
            });
          });
        }
      }
    }, 400);
  });

  // Close results on outside click
  document.addEventListener("click", (e) => {
    if (!searchInput.parentElement.contains(e.target)) {
      resultsDiv.style.display = "none";
    }
  });
}

function showNutritionPreview(previewDiv, nutrition) {
  apiSelectedFood = nutrition;
  previewDiv.style.display = "block";
  previewDiv.innerHTML = `
    <h5>📊 ${nutrition.name} (per 100g)</h5>
    <p>
      <strong>Calories:</strong> ${nutrition.calories} kcal |
      <strong>Protein:</strong> ${nutrition.protein}g |
      <strong>Fat:</strong> ${nutrition.fat}g |
      <strong>Carbs:</strong> ${nutrition.carbs}g |
      <strong>Fiber:</strong> ${nutrition.fiber || 0}g
    </p>
    ${nutrition.stores ? `<p><small>🏪 Sold at: ${nutrition.stores}</small></p>` : ""}
    <p><small>Source: ${nutrition.source}</small></p>
    <p><small style="color:#999">ℹ️ Values are approximate. Check product packaging for exact nutrition info.</small></p>
    <button type="button" id="useApiDataBtn">✅ Use this ingredient</button>
  `;
  document.getElementById("useApiDataBtn").addEventListener("click", () => {
    useApiFood(nutrition);
  });
}

// Use API food data — adds it as a temporary entry to the local DB and fills the form
function useApiFood(nutrition) {
  const name = nutrition.name.toLowerCase();
  // Add to local mock DB so the meal form can use it
  mockNutritionDB[name] = {
    calories: nutrition.calories,
    protein: nutrition.protein,
    fat: nutrition.fat,
    carbs: nutrition.carbs,
    fiber: nutrition.fiber,
  };
  // Fill in the ingredient input and focus on amount
  const ingredientInput = document.getElementById("ingredient");
  if (ingredientInput) {
    ingredientInput.value = name;
  }
  const amountInput = document.getElementById("amount");
  if (amountInput) {
    amountInput.focus();
    amountInput.value = 100;
  }
  // Update unit selector for this ingredient
  updateAmountUnitSelector(name);
  // Refresh dropdown (but don't show it — user is moving to amount field)
  renderIngredientList("", false);
}

// Populate the ingredient dropdown with search/filter capability
function populateIngredientDropdown() {
  const ingredientDropdown = document.getElementById("ingredient");
  if (!ingredientDropdown) {
    console.error("Element with id 'ingredient' not found.");
    return;
  }

  // Convert select to a searchable input if not already done
  if (ingredientDropdown.tagName === "SELECT") {
    const wrapper = document.createElement("div");
    wrapper.className = "ingredient-search-wrapper";
    wrapper.style.position = "relative";

    const searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.id = "ingredient";
    searchInput.placeholder = "Search ingredients...";
    searchInput.autocomplete = "off";
    searchInput.required = true;

    const dropdown = document.createElement("div");
    dropdown.id = "ingredientDropdownList";
    dropdown.className = "ingredient-dropdown-list";

    ingredientDropdown.parentNode.replaceChild(wrapper, ingredientDropdown);
    wrapper.appendChild(searchInput);
    wrapper.appendChild(dropdown);

    // Build the filtered list
    searchInput.addEventListener("input", function () {
      renderIngredientList(this.value);
    });

    searchInput.addEventListener("focus", function () {
      renderIngredientList(this.value);
    });

    // Close dropdown when clicking outside
    document.addEventListener("click", function (e) {
      if (!wrapper.contains(e.target)) {
        dropdown.style.display = "none";
      }
    });
  }
}

function renderIngredientList(filter, show = true) {
  const dropdown = document.getElementById("ingredientDropdownList");
  if (!dropdown) return;

  const query = filter.toLowerCase().trim();
  const sorted = Object.keys(mockNutritionDB).sort();
  const filtered = query
    ? sorted.filter(name => name.includes(query))
    : sorted;

  if (filtered.length === 0) {
    dropdown.innerHTML = '<div class="ingredient-option disabled">No ingredients found</div>';
    if (show) dropdown.style.display = "block";
    return;
  }

  dropdown.innerHTML = filtered.map(name =>
    `<div class="ingredient-option" data-value="${name}">${name.charAt(0).toUpperCase() + name.slice(1)}</div>`
  ).join("");

  if (show) {
    dropdown.style.display = "block";
  } else {
    dropdown.style.display = "none";
  }

  // Click handlers for options
  dropdown.querySelectorAll(".ingredient-option:not(.disabled)").forEach(opt => {
    opt.addEventListener("click", function () {
      const input = document.getElementById("ingredient");
      input.value = this.getAttribute("data-value");
      dropdown.style.display = "none";
      updateAmountUnitSelector(input.value);
    });
  });
}

// Call the function to populate the dropdown on page load
document.addEventListener("DOMContentLoaded", async () => {
  if (typeof waitForFirebase === "function") {
    await waitForFirebase();
  }
  await syncFromCloud();
  setTrackerDateInput(resolveInitialTrackerDate());
  populateIngredientDropdown();
  initAPISearch();
  initInlineIngredientForm();
  attachBarcodeButtons((product) => {
    // Product is already in the database (saved by the scanner if new)
    const ingredientInput = document.getElementById("ingredient");
    if (ingredientInput) ingredientInput.value = product.name;
    const amountInput = document.getElementById("amount");
    if (amountInput) {
      amountInput.value = 100;
      amountInput.focus();
    }
    updateAmountUnitSelector(product.name);
    renderIngredientList("", false);
  });
  await initSavedMealSearch();
  loadMealFromSession();

  const cancelEditBtn = document.getElementById("cancelMealEditBtn");
  if (cancelEditBtn) {
    cancelEditBtn.addEventListener("click", () => {
      clearEditMode();
    });
  }

  // Unit selector change — show conversion hint and update placeholder
  const unitSelect = document.getElementById("amountUnit");
  const amountInput = document.getElementById("amount");
  if (unitSelect) {
    unitSelect.addEventListener("change", () => {
      updateUnitHint();
      updateAmountPlaceholder();
    });
  }
  if (amountInput) {
    amountInput.addEventListener("input", updateUnitHint);
  }
});

// Update the unit selector when an ingredient is chosen
function updateAmountUnitSelector(ingredientName) {
  const unitSelect = document.getElementById("amountUnit");
  if (!unitSelect) return;

  // Reset to grams only
  unitSelect.innerHTML = '<option value="grams">grams</option>';

  const data = mockNutritionDB[ingredientName];
  if (data && data.servingUnits && data.servingUnits.length > 0) {
    data.servingUnits.forEach(unit => {
      const option = document.createElement("option");
      option.value = unit.name;
      option.textContent = `${unit.name} (${unit.grams}g each)`;
      unitSelect.appendChild(option);
    });
  }

  updateUnitHint();
  updateAmountPlaceholder();
}

// Update placeholder based on selected unit
function updateAmountPlaceholder() {
  const unitSelect = document.getElementById("amountUnit");
  const amountInput = document.getElementById("amount");
  if (!unitSelect || !amountInput) return;

  const selectedUnit = unitSelect.value;
  if (selectedUnit === "grams") {
    amountInput.placeholder = "e.g. 150";
    amountInput.step = "0.1";
  } else {
    amountInput.placeholder = `e.g. 2 ${selectedUnit}s`;
    amountInput.step = "0.5";
  }
}

// Show a hint about the conversion
function updateUnitHint() {
  const hint = document.getElementById("unitConversionHint");
  const unitSelect = document.getElementById("amountUnit");
  const amountInput = document.getElementById("amount");
  const ingredientInput = document.getElementById("ingredient");
  if (!hint || !unitSelect || !amountInput || !ingredientInput) return;

  const selectedUnit = unitSelect.value;
  const amount = parseFloat(amountInput.value);

  if (selectedUnit === "grams" || isNaN(amount) || amount <= 0) {
    hint.style.display = "none";
    return;
  }

  const data = mockNutritionDB[ingredientInput.value.trim().toLowerCase()];
  if (data && data.servingUnits) {
    const unit = data.servingUnits.find(u => u.name === selectedUnit);
    if (unit) {
      const totalGrams = (amount * unit.grams).toFixed(1);
      hint.textContent = `= ${totalGrams}g (${amount} × ${unit.grams}g per ${unit.name})`;
      hint.style.display = "block";
      return;
    }
  }
  hint.style.display = "none";
}

// 🥗 Meal Form Handling
const form = document.getElementById("mealForm");
const output = document.getElementById("mealOutput");
let mealItems = []; // In-memory only — no localStorage

// 📋 Handle form submission for adding meal items
form.addEventListener("submit", function (e) {
  e.preventDefault();

  const ingredientInput = document.getElementById("ingredient").value.trim().toLowerCase();
  let amountInput = parseFloat(document.getElementById("amount").value);
  const unitSelect = document.getElementById("amountUnit");
  const selectedUnit = unitSelect ? unitSelect.value : "grams";

  // Validate inputs
  if (!ingredientInput || isNaN(amountInput) || amountInput <= 0) {
    alert("Please enter a valid ingredient and amount.");
    return;
  }

  // Check if ingredient exists in the database
  const ingredientData = mockNutritionDB[ingredientInput];
  if (!ingredientData) {
    alert("Ingredient not found in the database.");
    return;
  }

  // Convert unit to grams if needed
  let amountInGrams = amountInput;
  if (selectedUnit !== "grams" && ingredientData.servingUnits) {
    const unit = ingredientData.servingUnits.find(u => u.name === selectedUnit);
    if (unit) {
      amountInGrams = amountInput * unit.grams;
    }
  }

  // Calculate nutritional values
  const factor = amountInGrams / 100;
  const entry = {
    name: ingredientInput,
    amount: amountInGrams,
    calories: +(ingredientData.calories * factor).toFixed(1),
    protein: +(ingredientData.protein * factor).toFixed(1),
    fat: +(ingredientData.fat * factor).toFixed(1),
    carbs: +(ingredientData.carbs * factor).toFixed(1),
    fiber: +((ingredientData.fiber || 0) * factor).toFixed(1),
  };

  // Add entry to meal items and update the display
  mealItems.push(entry);
  displayMeal();
  form.reset();
  // Reset unit selector
  if (unitSelect) {
    unitSelect.innerHTML = '<option value="grams">grams</option>';
  }
  const hint = document.getElementById("unitConversionHint");
  if (hint) hint.style.display = "none";
});


// 🖥️ Display meal summary
function displayMeal() {
  if (mealItems.length === 0) {
    output.innerHTML = "<p>No ingredients added yet.</p>";
    return;
  }

  // Group ingredients by name and calculate totals
  const groupedItems = {};
  mealItems.forEach((item) => {
    if (!groupedItems[item.name]) {
      groupedItems[item.name] = {
        name: item.name,
        amount: 0,
        calories: 0,
        protein: 0,
        fat: 0,
        carbs: 0,
        fiber: 0,
      };
    }
    groupedItems[item.name].amount += item.amount;
    groupedItems[item.name].calories += item.calories;
    groupedItems[item.name].protein += item.protein;
    groupedItems[item.name].fat += item.fat;
    groupedItems[item.name].carbs += item.carbs;
    groupedItems[item.name].fiber += (item.fiber || 0);
  });

  let html = `
    <table>
      <thead>
        <tr>
          <th>Ingredient</th>
          <th>Amount (g)</th>
          <th>Calories</th>
          <th>Protein (g)</th>
          <th>Fat (g)</th>
          <th>Carbs (g)</th>
          <th>Fiber (g)</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
  `;

  let total = { calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 };

  Object.values(groupedItems).forEach((item) => {
    html += `
      <tr>
        <td>${item.name}</td>
        <td>
          <input type="number" class="edit-amount" data-name="${item.name}" value="${item.amount.toFixed(1)}" step="0.1" />
        </td>
        <td>${item.calories.toFixed(1)}</td>
        <td>${item.protein.toFixed(1)}</td>
        <td>${item.fat.toFixed(1)}</td>
        <td>${item.carbs.toFixed(1)}</td>
        <td>${item.fiber.toFixed(1)}</td>
        <td>
          <button class="delete-btn" data-name="${item.name}">Delete</button>
        </td>
      </tr>
    `;
    total.calories += item.calories;
    total.protein += item.protein;
    total.fat += item.fat;
    total.carbs += item.carbs;
    total.fiber += item.fiber;
  });

  html += `
      </tbody>
    </table>
    <h4>Total</h4>
    <p>
      <strong>Calories:</strong> ${total.calories.toFixed(1)} |
      <strong>Protein:</strong> ${total.protein.toFixed(1)}g |
      <strong>Fat:</strong> ${total.fat.toFixed(1)}g |
      <strong>Carbs:</strong> ${total.carbs.toFixed(1)}g |
      <strong>Fiber:</strong> ${total.fiber.toFixed(1)}g
    </p>
    <button id="clearMealBtn">Clear Meal</button>
  `;

  output.innerHTML = html;

  // Add event listener for clear meal button
  document.getElementById("clearMealBtn").addEventListener("click", function () {
    if (confirm("Clear all meal items?")) {
      mealItems = [];
      displayMeal();
    }
  });

  // Add event listeners for delete buttons
  document.querySelectorAll(".delete-btn").forEach((button) => {
    button.addEventListener("click", function () {
      const name = this.getAttribute("data-name");
      deleteMealItem(name);
    });
  });

  // Add event listeners for editing amounts
  document.querySelectorAll(".edit-amount").forEach((input) => {
    input.addEventListener("change", function () {
      const name = this.getAttribute("data-name");
      const newAmount = parseFloat(this.value);
      if (isNaN(newAmount) || newAmount <= 0) {
        alert("Please enter a valid amount.");
        return;
      }
      editMealItem(name, newAmount);
    });
  });
}

// 🗑️ Function to delete a meal item
function deleteMealItem(name) {
  mealItems = mealItems.filter((item) => item.name !== name);
  displayMeal();
}

// ✏️ Function to edit a meal item's amount
function editMealItem(name, newAmount) {
  const ingredientData = mockNutritionDB[name];
  if (!ingredientData) {
    alert("Ingredient data is missing for this item.");
    return;
  }

  const factor = newAmount / 100;
  const updatedItem = {
    name,
    amount: newAmount,
    calories: +(ingredientData.calories * factor).toFixed(1),
    protein: +(ingredientData.protein * factor).toFixed(1),
    fat: +(ingredientData.fat * factor).toFixed(1),
    carbs: +(ingredientData.carbs * factor).toFixed(1),
    fiber: +((ingredientData.fiber || 0) * factor).toFixed(1),
  };

  mealItems = mealItems.filter((item) => item.name !== name);
  mealItems.push(updatedItem);
  displayMeal();
}

function calculateMealTotals(items) {
  return items.reduce((acc, item) => {
    acc.calories += item.calories;
    acc.protein += item.protein;
    acc.fat += item.fat;
    acc.carbs += item.carbs;
    acc.fiber += (item.fiber || 0);
    return acc;
  }, { calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 });
}

// 💾 Meal history — Firebase only
async function getMealHistory() {
  // Try Firebase first
  if (typeof cloudLoadAllMealHistory === "function" && typeof isFirebaseReady === "function" && isFirebaseReady()) {
    const cloudMeals = await cloudLoadAllMealHistory();
    if (cloudMeals) return cloudMeals;
  }
  return [];
}

async function saveMealHistory(history) {
  // Save to Firebase only
  if (typeof cloudSaveAllMealHistory === "function" && typeof isFirebaseReady === "function" && isFirebaseReady()) {
    await cloudSaveAllMealHistory(history);
    console.log("☁️ Meal history saved to database");
  }
}

document.getElementById("saveMealBtn").addEventListener("click", async function () {
  if (mealItems.length === 0) {
    alert("No items in the current meal to save.");
    return;
  }

  const mealNameInput = document.getElementById("mealName");
  const mealName = mealNameInput.value.trim() || `Meal ${new Date().toLocaleString()}`;

  const servingsInput = document.getElementById("mealServings");
  const servings = Math.max(1, parseInt(servingsInput.value) || 1);

  const totals = calculateMealTotals(mealItems);

  // Calculate per-serving totals
  const perServing = {
    calories: +(totals.calories / servings).toFixed(1),
    protein: +(totals.protein / servings).toFixed(1),
    fat: +(totals.fat / servings).toFixed(1),
    carbs: +(totals.carbs / servings).toFixed(1),
    fiber: +(totals.fiber / servings).toFixed(1),
  };

  const savedMeal = {
    id: editingMealId || Date.now(),
    username: editingMealOriginalUsername || getActiveUserFromCookie() || "anonymous",
    name: mealName,
    servings: servings,
    date: editingMealOriginalDate || buildLocalDateTimeString(getTodayStr()),
    items: [...mealItems],
    totals: totals,
    perServing: perServing,
    updatedAt: buildLocalDateTimeString(getTodayStr()),
  };

  const history = await getMealHistory();
  if (editingMealId) {
    const existingIndex = history.findIndex((meal) => meal.id === editingMealId);
    if (existingIndex >= 0) {
      history[existingIndex] = { ...history[existingIndex], ...savedMeal, addedToTracker: false };
    } else {
      history.unshift({ ...savedMeal, addedToTracker: false });
    }
  } else {
    history.unshift({ ...savedMeal, addedToTracker: false });
  }
  await saveMealHistory(history);
  await refreshSavedMealRecipes();

  const wasEditing = Boolean(editingMealId);
  alert(wasEditing ? `Meal "${mealName}" updated in history!` : `Meal "${mealName}" saved to database!`);
  clearEditMode();
  mealNameInput.value = mealName;

  // Optionally clear current meal
  if (!wasEditing && confirm("Clear current meal?")) {
    mealItems = [];
    displayMeal();
    mealNameInput.value = "";
  }
});

// 📅 Add to Tracker — requires login
document.getElementById("addToTrackerBtn").addEventListener("click", async function () {
  if (mealItems.length === 0) {
    alert("No items in the current meal. Add ingredients first.");
    return;
  }

  // Get active user from cookie
  const selectedUser = getActiveUserFromCookie();

  if (!selectedUser) {
    alert("⚠️ You must be logged in to add meals to your daily tracker.\n\nPlease log in from the Home page first.");
    return;
  }

  const mealNameInput = document.getElementById("mealName");
  const mealName = mealNameInput.value.trim() || `Meal ${new Date().toLocaleString()}`;

  const servingsInput = document.getElementById("mealServings");
  const totalServings = Math.max(1, parseInt(servingsInput.value) || 1);

  const trackerServingsInput = document.getElementById("trackerServings");
  const servingsEaten = Math.max(1, parseInt(trackerServingsInput.value) || 1);

  const trackerDateInput = document.getElementById("trackerMealDate");
  const selectedTrackerDate = trackerDateInput?.value || getTodayStr();

  const totals = calculateMealTotals(mealItems);

  // Per serving
  const perServing = {
    calories: +(totals.calories / totalServings).toFixed(1),
    protein: +(totals.protein / totalServings).toFixed(1),
    fat: +(totals.fat / totalServings).toFixed(1),
    carbs: +(totals.carbs / totalServings).toFixed(1),
    fiber: +(totals.fiber / totalServings).toFixed(1),
  };

  // What gets logged to tracker = perServing * servingsEaten
  const trackerEntry = {
    id: Date.now(),
    username: selectedUser,
    name: mealName + (servingsEaten > 1 ? ` (x${servingsEaten})` : ""),
    servings: totalServings,
    servingsEaten: servingsEaten,
    date: buildLocalDateTimeString(selectedTrackerDate),
    items: [...mealItems],
    totals: {
      calories: +(perServing.calories * servingsEaten).toFixed(1),
      protein: +(perServing.protein * servingsEaten).toFixed(1),
      fat: +(perServing.fat * servingsEaten).toFixed(1),
      carbs: +(perServing.carbs * servingsEaten).toFixed(1),
      fiber: +(perServing.fiber * servingsEaten).toFixed(1),
    },
    perServing: perServing,
    addedToTracker: true,
  };

  const history = await getMealHistory();
  history.unshift(trackerEntry);
  await saveMealHistory(history);

  alert(`✅ "${mealName}" (${servingsEaten} serving${servingsEaten > 1 ? 's' : ''}) added to ${selectedTrackerDate}!\n\nView your daily progress on the Daily Tracker page.`);
});

// Helper: get active user from cookie
function getActiveUserFromCookie() {
  const match = document.cookie.match(/(?:^|; )activeUser=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : "";
}

// ➕ Inline ingredient creation from the meal form page
function initInlineIngredientForm() {
  const form = document.getElementById("inlineAddIngredientForm");
  if (!form) return;

  form.addEventListener("submit", function (e) {
    e.preventDefault();

    const name = document.getElementById("newIngName").value.trim();
    const calories = parseFloat(document.getElementById("newIngCal").value);
    const protein = parseFloat(document.getElementById("newIngProtein").value);
    const fat = parseFloat(document.getElementById("newIngFat").value);
    const carbs = parseFloat(document.getElementById("newIngCarbs").value);
    const fiber = parseFloat(document.getElementById("newIngFiber").value) || 0;

    if (!name || isNaN(calories) || isNaN(protein) || isNaN(fat) || isNaN(carbs)) {
      alert("Please fill in all required fields with valid numbers.");
      return;
    }

    // Save to the database (persists to cloud)
    addIngredient(name, calories, protein, fat, carbs, fiber);

    // Refresh the ingredient dropdown (don't show it)
    renderIngredientList("", false);

    // Auto-select the new ingredient and focus amount
    const ingredientInput = document.getElementById("ingredient");
    if (ingredientInput) {
      ingredientInput.value = name.toLowerCase();
    }
    const amountInput = document.getElementById("amount");
    if (amountInput) {
      amountInput.focus();
      amountInput.value = 100;
    }

    // Reset the inline form
    form.reset();
    alert(`✅ "${name}" added to your ingredient database and selected!`);
  });
}


