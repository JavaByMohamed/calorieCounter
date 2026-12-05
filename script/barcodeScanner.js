// Shared barcode scanner: camera -> barcode -> database lookup (local first, then Open Food Facts).
// Products not yet in the ingredient database are saved so they are searchable afterwards.
import { mockNutritionDB, addIngredient } from './mockDatabase.js';

const OFF_URL = 'https://world.openfoodfacts.org/api/v2/product/';
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

let stream = null;
let scanning = false;
let zxingControls = null;
let modal = null;
let onResult = null;

const $ = (id) => document.getElementById(id);

function setStatus(msg, isError = false) {
  const el = $('scanStatus');
  el.textContent = msg;
  el.style.color = isError ? '#c0392b' : '#555';
}

function findByBarcode(code) {
  const name = Object.keys(mockNutritionDB).find((k) => mockNutritionDB[k].barcode === code);
  return name ? { name, ...mockNutritionDB[name] } : null;
}

async function fetchProduct(code) {
  const res = await fetch(
    `${OFF_URL}${encodeURIComponent(code)}.json?fields=product_name,brands,nutriments`
  );
  if (!res.ok) throw new Error('Lookup failed');
  const data = await res.json();
  if (data.status !== 1 || !data.product || !data.product.product_name) return null;

  const p = data.product;
  const n = p.nutriments || {};
  const kcal = n['energy-kcal_100g'] ?? (n['energy_100g'] != null ? n['energy_100g'] / 4.184 : null);
  if (kcal == null) return null;
  const round = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const brand = p.brands ? p.brands.split(',')[0].trim() : '';
  return {
    name: [brand, p.product_name].filter(Boolean).join(' ').toLowerCase(),
    calories: round(kcal),
    protein: round(n.proteins_100g),
    fat: round(n.fat_100g),
    carbs: round(n.carbohydrates_100g),
    fiber: round(n.fiber_100g),
  };
}

// Returns { name, calories, protein, fat, carbs, fiber, isNew } or null when unknown.
async function resolveBarcode(code) {
  const local = findByBarcode(code);
  if (local) return { ...local, isNew: false };

  const product = await fetchProduct(code);
  if (!product) return null;

  // Same name already saved (e.g. added manually): keep it, just attach the barcode.
  if (mockNutritionDB[product.name]) {
    const e = mockNutritionDB[product.name];
    if (!e.barcode) {
      addIngredient(product.name, e.calories, e.protein, e.fat, e.carbs, e.fiber, null, code);
    }
    return { name: product.name, ...mockNutritionDB[product.name], isNew: false };
  }

  addIngredient(product.name, product.calories, product.protein, product.fat, product.carbs, product.fiber, null, code);
  return { ...product, barcode: code, isNew: true };
}

async function handleCode(code) {
  setStatus(`Barcode ${code} found. Looking up product...`);
  try {
    const product = await resolveBarcode(code);
    if (!product) {
      setStatus(`No product found for ${code}. Add it manually.`, true);
      return false;
    }
    closeScanner();
    if (onResult) onResult(product);
    return true;
  } catch (err) {
    setStatus('Could not reach the product database. Check your connection.', true);
    return false;
  }
}

async function startCamera() {
  const video = $('scanVideo');
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
  } catch (err) {
    setStatus('Camera unavailable. Enter the barcode number below instead.', true);
    return;
  }
  video.srcObject = stream;
  await video.play();
  setStatus('Point the camera at the barcode...');
  scanning = true;

  if ('BarcodeDetector' in window) {
    const detector = new BarcodeDetector({ formats: FORMATS });
    const tick = async () => {
      if (!scanning) return;
      try {
        const codes = await detector.detect(video);
        if (codes.length > 0) {
          scanning = false;
          if (!(await handleCode(codes[0].rawValue))) {
            scanning = true;
            setTimeout(tick, 1500);
          }
          return;
        }
      } catch (e) { /* keep scanning */ }
      requestAnimationFrame(tick);
    };
    tick();
  } else {
    // Fallback for browsers without BarcodeDetector (e.g. iOS Safari)
    try {
      const { BrowserMultiFormatReader } = await import('https://esm.sh/@zxing/browser@0.1.5');
      const reader = new BrowserMultiFormatReader();
      let busy = false;
      zxingControls = await reader.decodeFromVideoElement(video, async (result) => {
        if (!result || busy || !scanning) return;
        busy = true;
        if (await handleCode(result.getText())) scanning = false;
        else setTimeout(() => { busy = false; }, 1500);
      });
    } catch (e) {
      setStatus('Scanning not supported here. Enter the barcode number below.', true);
    }
  }
}

function stopCamera() {
  scanning = false;
  if (zxingControls) { try { zxingControls.stop(); } catch (e) { /* ignore */ } zxingControls = null; }
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  const video = $('scanVideo');
  if (video) video.srcObject = null;
}

function closeScanner() {
  stopCamera();
  if (modal) modal.style.display = 'none';
}

function buildModal() {
  modal = document.createElement('div');
  modal.className = 'cloud-modal';
  modal.style.display = 'none';
  modal.innerHTML = `
    <div class="cloud-modal-content" style="max-width:450px;">
      <div class="cloud-modal-header">
        <h4>📷 Scan Barcode</h4>
        <button type="button" id="closeScannerModal" class="close-modal-btn">&times;</button>
      </div>
      <video id="scanVideo" playsinline muted style="width:100%;border-radius:8px;background:#000;"></video>
      <p id="scanStatus" style="margin:8px 0;"></p>
      <div class="form-group">
        <label for="manualBarcode">Or enter barcode number</label>
        <input type="text" id="manualBarcode" inputmode="numeric" placeholder="e.g. 7310865001467" />
      </div>
      <button type="button" id="manualBarcodeBtn" class="secondary-btn">🔍 Look up</button>
    </div>`;
  document.body.appendChild(modal);
  $('closeScannerModal').addEventListener('click', closeScanner);
  $('manualBarcodeBtn').addEventListener('click', () => {
    const code = $('manualBarcode').value.replace(/\D/g, '');
    if (code.length < 8) return setStatus('Enter a valid barcode (8-13 digits).', true);
    handleCode(code);
  });
}

// Opens the scanner; callback receives the resolved (and saved) product.
export async function openBarcodeScanner(callback) {
  if (!modal) buildModal();
  onResult = callback;
  $('manualBarcode').value = '';
  modal.style.display = 'flex';
  startCamera();
}

// Wires up any button with class "scan-barcode-btn" to the given callback.
export function attachBarcodeButtons(callback) {
  document.querySelectorAll('.scan-barcode-btn').forEach((btn) => {
    btn.addEventListener('click', () => openBarcodeScanner(callback));
  });
}
