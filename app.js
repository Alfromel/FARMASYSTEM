"use strict";

const DEFAULT_THEME = "#14785e";
const EXPIRY_WARNING_DAYS = 15;
const MINIMUM_STOCK = 12;
const $ = (selector) => document.querySelector(selector);
const modules = {
  resumen: { title: "Resumen", description: "Aquí tienes un resumen de lo que sucede en tu farmacia." },
  inventario: { title: "Inventario", description: "Administra tus productos y controla las existencias por lote." },
  ventas: { title: "Vender", description: "Busca productos, registra ventas y consulta sus comprobantes digitales." },
  categorias: { title: "Categorías", description: "Crea y organiza las categorías de tus productos." },
  movimientos: { title: "Movimientos", description: "Consulta el historial de ingresos y salidas de tu farmacia." },
  ganancias: { title: "Ganancias", description: "Consulta las ventas registradas y su ganancia bruta." },
  alertas: { title: "Alertas", description: "Revisa los productos con stock bajo y los lotes próximos a vencer o vencidos." }
};
let currentModule = "resumen";
let identity = { pharmacyName: "", ownerName: "" };
function showModule(requestedModule) {
  currentModule = Object.prototype.hasOwnProperty.call(modules, requestedModule) ? requestedModule : "resumen";
  document.body.dataset.module = currentModule;
  document.title = `${modules[currentModule].title} | Farma Sistem`;
  $("#breadcrumb-module").textContent = modules[currentModule].title;
  if (currentModule === "resumen") {
    $("#page-title").textContent = identity.ownerName ? `Hola, ${identity.ownerName} ` : "Hola, bienvenido de nuevo ";
    const decoration = document.createElement("span");
    decoration.textContent = "✳";
    $("#page-title").append(decoration);
  } else $("#page-title").textContent = modules[currentModule].title;
  $("#page-description").textContent = modules[currentModule].description;
  document.querySelectorAll(".nav-link").forEach((button) => {
    const active = button.dataset.module === currentModule;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}
showModule("resumen");
const emptyData = () => ({ version: 1, products: [], lots: [], movements: [], categories: [], sales: [] });
let data = emptyData();
let storedValue = null;
let storageReady = false;
let editingProductId = null;
let editingLotId = null;
let editingCategory = null;
let toastTimer;
let themeColor = DEFAULT_THEME;
let salesCart = [];
let salesCosts = new Map();
let currentReceiptId = null;
let salesRenderValue;
let salesRenderDay = "";
let currentUser = null;
let pharmacyName = "";
let saving = false;

function notify(message, error = false) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.className = `visible${error ? " error" : ""}`;
  document.querySelectorAll(".dialog-notice").forEach((notice) => notice.remove());
  const dialogs = [...document.querySelectorAll("dialog[open]")];
  if (dialogs.length) {
    const notice = document.createElement("p");
    notice.className = `dialog-notice${error ? " error" : ""}`;
    notice.setAttribute("role", "status");
    notice.textContent = message;
    dialogs[dialogs.length - 1].firstElementChild.prepend(notice);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.className = "";
    document.querySelectorAll(".dialog-notice").forEach((notice) => notice.remove());
  }, 6000);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function accessibleColor(hex) {
  let channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
  const luminance = (rgb) => rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  while (luminance(channels) > (1.05 / 4.5) - 0.05) channels = channels.map((value) => Math.floor(value * 0.95));
  return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function applyTheme(hex) {
  themeColor = hex.toLowerCase();
  const accent = accessibleColor(themeColor);
  const deep = `#${[1, 3, 5].map((index) => Math.round(parseInt(accent.slice(index, index + 2), 16) * 0.8).toString(16).padStart(2, "0")).join("")}`;
  const root = document.documentElement;
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-deep", deep);
  root.style.setProperty("--accent-soft", `color-mix(in srgb, ${accent} 10%, white)`);
  root.style.setProperty("--accent-tint", `color-mix(in srgb, ${accent} 4%, white)`);
  document.querySelector('meta[name="theme-color"]').content = accent;
}

function updateThemePreview(hex) {
  const accent = accessibleColor(hex);
  $("#theme-color").value = hex;
  $("#theme-preview").style.setProperty("--preview-color", accent);
  $("#theme-preview").style.setProperty("--preview-soft", `color-mix(in srgb, ${accent} 10%, white)`);
  $("#theme-preview-name").textContent = $("#theme-pharmacy").value.trim() || "Mi farmacia";
  $("#theme-preview-owner").textContent = $("#theme-owner").value.trim() || "Administrador local";
  document.querySelectorAll(".theme-swatch").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.color === hex)));
}

function applyIdentity(settings) {
  identity = { pharmacyName: settings.pharmacyName, ownerName: settings.ownerName };
  const pharmacyName = identity.pharmacyName || "Mi farmacia";
  const ownerName = identity.ownerName || "Administrador local";
  for (const selector of ["#workspace-name", "#profile-name"]) {
    $(selector).textContent = pharmacyName;
    $(selector).title = pharmacyName;
  }
  $("#profile-owner").textContent = ownerName;
  $("#profile-owner").title = ownerName;
  const name = identity.ownerName || identity.pharmacyName;
  const initials = name ? name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toLocaleUpperCase() : "FS";
  document.querySelectorAll(".avatar, .top-avatar").forEach((avatar) => { avatar.textContent = initials; });
  showModule(currentModule);
}

function loadTheme() {
  const settings = data.settings || { color: DEFAULT_THEME, pharmacyName: pharmacyName, ownerName: "" };
  if (!settings || typeof settings.color !== "string" || !/^#[0-9a-f]{6}$/i.test(settings.color) || typeof settings.pharmacyName !== "string" || settings.pharmacyName.length > 60 || typeof settings.ownerName !== "string" || settings.ownerName.length > 60) throw new Error("La personalización guardada no es válida.");
  applyTheme(settings.color);
  applyIdentity({ pharmacyName: settings.pharmacyName.trim(), ownerName: settings.ownerName.trim() });
}

const themeError = document.createElement("p");
themeError.className = "theme-error";
themeError.setAttribute("role", "alert");
themeError.hidden = true;
$("#theme-form").insertBefore(themeError, $("#theme-form .dialog-actions"));

$("#open-theme").addEventListener("click", () => {
  themeError.hidden = true;
  themeError.textContent = "";
  $("#theme-pharmacy").value = identity.pharmacyName;
  $("#theme-owner").value = identity.ownerName;
  updateThemePreview(themeColor);
  $("#theme-dialog").showModal();
});
$("#open-guide").addEventListener("click", () => $("#guide-dialog").showModal());
document.querySelectorAll(".theme-swatch").forEach((button) => button.addEventListener("click", () => updateThemePreview(button.dataset.color)));
$("#theme-color").addEventListener("input", (event) => updateThemePreview(event.currentTarget.value.toLowerCase()));
for (const selector of ["#theme-pharmacy", "#theme-owner"]) {
  $(selector).addEventListener("input", () => updateThemePreview($("#theme-color").value));
}
$("#theme-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const settings = { color: $("#theme-color").value.toLowerCase(), pharmacyName: $("#theme-pharmacy").value.trim(), ownerName: $("#theme-owner").value.trim() };
  const next = structuredClone(data);
  next.settings = settings;
  if (await save(next)) {
    applyTheme(settings.color);
    applyIdentity(settings);
    $("#theme-dialog").close();
    notify("Personalización guardada correctamente.");
  }
});

function missingBatch(batch) {
  return batch.trim().toLocaleLowerCase() === "no especificado";
}

function batchLabel(batch) {
  return missingBatch(batch) ? "Sin número de lote" : batch;
}

function validBatch(batch) {
  return batch.length > 0 && !missingBatch(batch);
}

function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function daysUntil(value) {
  return Math.round((Date.parse(`${value}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86400000);
}

function formatDate(value) {
  return new Intl.DateTimeFormat("es", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}

function number(value) {
  return new Intl.NumberFormat("es").format(value);
}

function validMoney(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1000000000;
}

function cents(value) {
  return BigInt(Math.round(value * 100));
}

function formatMoney(value) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const decimal = new Intl.NumberFormat("es", { minimumFractionDigits: 1 }).formatToParts(1.1).find((part) => part.type === "decimal").value;
  return `${negative ? "-" : ""}${number(absolute / 100n)}${decimal}${String(absolute % 100n).padStart(2, "0")}`;
}

function id() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function validData(candidate) {
  const text = (value, max, required = true) => typeof value === "string" && value.length <= max && (!required || value.trim().length > 0);
  const integer = (value, min = 0) => Number.isSafeInteger(value) && value >= min && value <= 1000000000;
  const money = validMoney;
  if (!candidate || candidate.version !== 1 || !Array.isArray(candidate.products) || !Array.isArray(candidate.lots) || !Array.isArray(candidate.movements)) return false;
  const categories = new Set();
  if (candidate.categories !== undefined) {
    if (!Array.isArray(candidate.categories)) return false;
    for (const category of candidate.categories) {
      if (!text(category, 60) || category !== category.trim() || categories.has(category.toLocaleLowerCase())) return false;
      categories.add(category.toLocaleLowerCase());
    }
  }
  const productIds = new Set();
  const codes = new Set();
  for (const product of candidate.products) {
    if (!product || !text(product.id, 100) || productIds.has(product.id) || !text(product.name, 100) || !text(product.code, 40) || codes.has(product.code.trim().toLocaleLowerCase()) || !text(product.category, 60) || (candidate.categories !== undefined && !candidate.categories.includes(product.category)) || (product.expiry !== undefined && !validDate(product.expiry)) || (product.defaultCost !== undefined && !money(product.defaultCost)) || !integer(product.minimum) || !money(product.price)) return false;
    productIds.add(product.id);
    codes.add(product.code.trim().toLocaleLowerCase());
  }
  const lotIds = new Set();
  for (const lot of candidate.lots) {
    if (!lot || !text(lot.id, 100) || lotIds.has(lot.id) || !productIds.has(lot.productId) || !text(lot.batch, 60) || !text(lot.supplier, 100, false) || !validDate(lot.received) || !validDate(lot.expiry) || lot.expiry < lot.received || !integer(lot.quantity) || (lot.cost !== null && !money(lot.cost))) return false;
    lotIds.add(lot.id);
  }
  const movementIds = new Set();
  const balances = new Map();
  for (const movement of candidate.movements) {
    if (!movement || !text(movement.id, 100) || movementIds.has(movement.id) || !lotIds.has(movement.lotId) || !["Ingreso", "Venta", "Ajuste", "Vencimiento", "Devolución", "Otro"].includes(movement.reason) || !integer(movement.quantity, 1) || !text(movement.note, 150, false) || typeof movement.date !== "string" || Number.isNaN(Date.parse(movement.date))) return false;
    if ((movement.unitPrice !== undefined && !money(movement.unitPrice)) || (movement.unitCost !== undefined && movement.unitCost !== null && !money(movement.unitCost))) return false;
    movementIds.add(movement.id);
    if (movement.reason === "Ingreso") {
      if (balances.has(movement.lotId)) return false;
      balances.set(movement.lotId, movement.quantity);
    } else {
      if (!balances.has(movement.lotId) || balances.get(movement.lotId) < movement.quantity) return false;
      balances.set(movement.lotId, balances.get(movement.lotId) - movement.quantity);
    }
  }
  if (candidate.lots.some((lot) => balances.get(lot.id) !== lot.quantity)) return false;
  if (candidate.sales !== undefined) {
    if (!Array.isArray(candidate.sales)) return false;
    const saleIds = new Set();
    for (const sale of candidate.sales) {
      if (!sale || !text(sale.id, 100) || saleIds.has(sale.id) || typeof sale.date !== "string" || Number.isNaN(Date.parse(sale.date)) || !["Efectivo", "QR"].includes(sale.payment) || !text(sale.pharmacyName, 60) || !text(sale.ownerName, 60, false) || !Array.isArray(sale.items) || !sale.items.length) return false;
      if (sale.items.some((item) => !item || !text(item.name, 100) || !text(item.code, 40) || !integer(item.quantity, 1) || !money(item.unitPrice))) return false;
      saleIds.add(sale.id);
    }
    if (candidate.movements.some((movement) => movement.saleId !== undefined && (!text(movement.saleId, 100) || movement.reason !== "Venta" || !saleIds.has(movement.saleId)))) return false;
  } else if (candidate.movements.some((movement) => movement.saleId !== undefined)) return false;
  return true;
}

function normalizeData(candidate) {
  if (candidate.categories !== undefined) return { ...candidate, sales: candidate.sales || [] };
  const categories = new Map();
  const products = candidate.products.map((product) => {
    const name = product.category.trim();
    const key = name.toLocaleLowerCase();
    if (!categories.has(key)) categories.set(key, name);
    return { ...product, category: categories.get(key) };
  });
  return { ...candidate, products, categories: Array.from(categories.values()), sales: candidate.sales || [] };
}

async function load(farmaciaId) {
  const rows = await databaseRpc("obtener_farmacia_prototipo", { p_id: farmaciaId });
  if (!Array.isArray(rows) || rows.length !== 1 || !validData(rows[0].datos) || !Number.isSafeInteger(rows[0].revision)) throw new Error("La farmacia no existe o sus datos no tienen un formato válido.");
  data = normalizeData(rows[0].datos);
  storedValue = rows[0].revision;
  pharmacyName = rows[0].nombre;
  loadTheme();
  storageReady = true;
}

async function save(next) {
  if (!storageReady || !currentUser || !currentUser.farmacia_id) {
    notify("El almacenamiento no está disponible. No se guardaron los cambios.", true);
    return false;
  }
  if (saving) {
    notify("Espera a que termine el guardado anterior.", true);
    return false;
  }
  saving = true;
  $("#pharmacy-app").inert = true;
  const openDialogs = [...document.querySelectorAll("dialog[open]")];
  openDialogs.forEach((dialog) => { dialog.inert = true; });
  try {
    if (!validData(next)) throw new Error("Los datos no son válidos.");
    const rows = await databaseRpc("guardar_farmacia_prototipo", { p_id: currentUser.farmacia_id, p_revision: storedValue, p_datos: next });
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0].revision !== storedValue + 1) throw new Error("Los datos cambiaron en otra sesión. Recarga la página e ingresa nuevamente antes de continuar.");
    storedValue = rows[0].revision;
    data = next;
    pharmacyName = next.settings && next.settings.pharmacyName ? next.settings.pharmacyName : pharmacyName;
    render();
    return true;
  } catch (error) {
    notify(`No se pudo confirmar el guardado: ${error.message} Recarga y comprueba los datos antes de reintentar.`, true);
    return false;
  } finally {
    saving = false;
    $("#pharmacy-app").inert = false;
    openDialogs.forEach((dialog) => { dialog.inert = false; });
  }
}

function usableFor(productId) {
  return data.lots.filter((lot) => lot.productId === productId && daysUntil(lot.expiry) >= 0).reduce((sum, lot) => sum + lot.quantity, 0);
}

function lotStatus(lot, product) {
  if (!lot && product.expiry && daysUntil(product.expiry) < 0) return ["expired", "Fecha vencida"];
  if (!lot && product.expiry && daysUntil(product.expiry) <= EXPIRY_WARNING_DAYS) return ["expiring", "Por vencer"];
  if (lot && lot.quantity > 0 && daysUntil(lot.expiry) < 0) return ["expired", "Vencido"];
  if (lot && lot.quantity > 0 && daysUntil(lot.expiry) <= EXPIRY_WARNING_DAYS) return ["expiring", "Por vencer"];
  if (usableFor(product.id) <= MINIMUM_STOCK) return ["low", "Stock bajo"];
  return ["ok", "Disponible"];
}

function render() {
  const products = new Map(data.products.map((product) => [product.id, product]));
  const lowProducts = data.products.filter((product) => usableFor(product.id) <= MINIMUM_STOCK);
  const expiring = data.lots.filter((lot) => lot.quantity > 0 && daysUntil(lot.expiry) >= 0 && daysUntil(lot.expiry) <= EXPIRY_WARNING_DAYS);
  const expired = data.lots.filter((lot) => lot.quantity > 0 && daysUntil(lot.expiry) < 0);
  const withoutLots = data.products.filter((product) => product.expiry && !data.lots.some((lot) => lot.productId === product.id));
  const expiringProducts = withoutLots.filter((product) => daysUntil(product.expiry) >= 0 && daysUntil(product.expiry) <= EXPIRY_WARNING_DAYS);
  const expiredProducts = withoutLots.filter((product) => daysUntil(product.expiry) < 0);
  $("#metric-products").textContent = number(data.products.length);
  $("#metric-units").textContent = number(data.lots.filter((lot) => daysUntil(lot.expiry) >= 0).reduce((sum, lot) => sum + lot.quantity, 0));
  $("#metric-low").textContent = number(lowProducts.length);
  $("#metric-expiring").textContent = number(expiring.length + expiringProducts.length);
  const alertCount = lowProducts.length + expiring.length + expired.length + expiringProducts.length + expiredProducts.length;
  $("#alert-count").textContent = number(alertCount);
  $("#nav-alert-count").textContent = number(alertCount);
  const categoryList = data.categories.slice().sort((a, b) => a.localeCompare(b, "es"));
  $("#category-list").innerHTML = categoryList.length ? categoryList.map((category) => {
    const count = data.products.filter((product) => product.category === category).length;
    return `<div class="category-row"><span class="section-icon"><svg><use href="#i-grid"/></svg></span><div><strong>${escapeHtml(category)}</strong><small>${number(count)} ${count === 1 ? "producto" : "productos"}</small></div><div class="category-actions"><button type="button" class="text-button edit-category" data-category="${escapeHtml(category)}">Editar</button><button type="button" class="text-button delete-category" data-category="${escapeHtml(category)}">Eliminar</button></div></div>`;
  }).join("") : '<div class="mini-empty"><span class="mini-symbol">＋</span><strong>Aún no hay categorías</strong>Crea una categoría para organizar tus productos.</div>';

  const query = $("#search").value.trim().toLocaleLowerCase();
  const filter = $("#status-filter").value;
  const rows = [];
  for (const product of data.products) {
    const lots = data.lots.filter((lot) => lot.productId === product.id);
    for (const lot of lots.length ? lots : [null]) {
      const status = lotStatus(lot, product);
      const matchesSearch = [product.name, product.code, product.category, lot ? lot.batch : ""].some((value) => value.toLocaleLowerCase().includes(query));
      const matchesFilter = filter === "all" || (filter === "low" ? usableFor(product.id) <= MINIMUM_STOCK : status[0] === filter);
      if (!matchesSearch || !matchesFilter) continue;
      rows.push({ product, lot, status });
    }
  }
  $("#inventory-body").innerHTML = rows.map(({ product, lot, status }) => `<tr>
    <td><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.code)} · ${escapeHtml(product.category)}</small></td>
    <td>${lot ? `${escapeHtml(batchLabel(lot.batch))}<small>Ingreso: ${formatDate(lot.received)}</small>` : "Sin ingresos"}</td>
    <td>${lot ? formatDate(lot.expiry) : product.expiry ? `${formatDate(product.expiry)}<small>Referencia del producto</small>` : "—"}</td>
    <td><strong>${lot && daysUntil(lot.expiry) >= 0 ? number(lot.quantity) : "0"} uds.</strong></td>
    <td><span class="status ${status[0]}">${status[1]}</span>${lot && lot.quantity > 0 && daysUntil(lot.expiry) < 0 ? `<small>${number(lot.quantity)} uds. vencidas</small>` : ""}</td>
    <td><div class="inventory-actions"><button type="button" class="text-button edit-product" data-id="${escapeHtml(product.id)}">Editar producto</button><button type="button" class="text-button delete-product" data-id="${escapeHtml(product.id)}">Eliminar producto</button>${lot ? `<button type="button" class="text-button edit-lot" data-id="${escapeHtml(lot.id)}">${missingBatch(lot.batch) ? "Completar lote" : "Editar lote"}</button><button type="button" class="text-button delete-lot" data-id="${escapeHtml(lot.id)}">Eliminar lote</button>` : ""}</div></td>
  </tr>`).join("");
  const empty = $("#inventory-empty");
  empty.hidden = rows.length > 0;
  if (rows.length === 0) {
    const noProducts = data.products.length === 0 && !query && filter === "all";
    empty.querySelector("strong").textContent = noProducts ? "Tu inventario empieza aquí" : "No encontramos resultados";
    empty.querySelector("p").textContent = noProducts ? "Agrega un producto e indica su stock inicial para comenzar a llevar el control." : "Prueba con otra búsqueda o cambia el filtro seleccionado.";
    $("#empty-product").hidden = !noProducts;
  }
  $("#inventory-count").textContent = `${number(rows.length)} ${rows.length === 1 ? "registro mostrado" : "registros mostrados"}`;

  const alerts = [
    ...expired.map((lot) => ({ title: "Lote vencido", detail: `${products.get(lot.productId).name} · ${batchLabel(lot.batch)} · venció ${formatDate(lot.expiry)}`, danger: true })),
    ...expiredProducts.map((product) => ({ title: "Fecha del producto vencida", detail: `${product.name} · sin ingreso · ${formatDate(product.expiry)}`, danger: true })),
    ...expiring.map((lot) => ({ title: "Próximo a vencer", detail: `${products.get(lot.productId).name} · ${batchLabel(lot.batch)} · ${formatDate(lot.expiry)}` })),
    ...expiringProducts.map((product) => ({ title: "Producto próximo a vencer", detail: `${product.name} · sin ingreso · ${formatDate(product.expiry)}` })),
    ...lowProducts.map((product) => ({ title: "Stock bajo", detail: `${product.name} · ${number(usableFor(product.id))} disponibles (mín. ${MINIMUM_STOCK})` }))
  ];
  $("#alerts-list").innerHTML = alerts.length ? alerts.map((alert) => `<div class="list-item"><span class="list-dot${alert.danger ? " danger" : ""}">!</span><div><strong>${alert.title}</strong><small>${escapeHtml(alert.detail)}</small></div></div>`).join("") : '<div class="mini-empty"><span class="mini-symbol">✓</span><strong>Todo está en orden</strong>Las alertas aparecerán aquí.</div>';
  const movements = data.movements.slice().reverse();
  $("#movements-list").innerHTML = movements.length ? movements.map((movement) => {
    const lot = data.lots.find((item) => item.id === movement.lotId);
    const product = products.get(lot.productId);
    return `<div class="list-item"><span class="list-dot movement">${movement.reason === "Ingreso" ? "↓" : "↑"}</span><div><strong>${escapeHtml(movement.reason)} · ${escapeHtml(product.name)}</strong><small>${number(movement.quantity)} uds. · ${escapeHtml(batchLabel(lot.batch))} · ${escapeHtml(new Date(movement.date).toLocaleString("es"))}${movement.note ? ` · ${escapeHtml(movement.note)}` : ""}</small></div></div>`;
  }).join("") : '<div class="mini-empty"><span class="mini-symbol">↗</span><strong>Aún no hay movimientos</strong>Tus ingresos y salidas aparecerán aquí.</div>';
  renderProfits(products);
  if (salesRenderValue !== storedValue || salesRenderDay !== today()) {
    salesRenderValue = storedValue;
    salesRenderDay = today();
    renderSales();
  }
}

function renderProfits(products) {
  const sales = data.movements.filter((movement) => movement.reason === "Venta").slice().reverse();
  let revenue = 0n;
  let profit = 0n;
  let incomplete = 0;
  const rows = sales.map((sale) => {
    const lot = data.lots.find((item) => item.id === sale.lotId);
    const product = products.get(lot.productId);
    const hasPrice = sale.unitPrice !== undefined;
    const hasCost = sale.unitCost !== undefined && sale.unitCost !== null;
    const quantity = BigInt(sale.quantity);
    const saleTotal = hasPrice ? cents(sale.unitPrice) * quantity : null;
    const saleProfit = hasPrice && hasCost ? (cents(sale.unitPrice) - cents(sale.unitCost)) * quantity : null;
    if (saleTotal !== null) revenue += saleTotal;
    if (saleProfit !== null) profit += saleProfit;
    else incomplete++;
    return `<tr><td>${escapeHtml(new Date(sale.date).toLocaleString("es"))}</td><td><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(batchLabel(lot.batch))}</small></td><td>${number(sale.quantity)}</td><td>${hasPrice ? formatMoney(cents(sale.unitPrice)) : "No registrado"}</td><td>${hasCost ? formatMoney(cents(sale.unitCost)) : "No registrado"}</td><td>${saleTotal === null ? "No registrado" : formatMoney(saleTotal)}</td><td>${saleProfit === null ? "No calculable" : formatMoney(saleProfit)}</td></tr>`;
  });
  $("#profit-sales").textContent = number(sales.length);
  $("#profit-revenue").textContent = formatMoney(revenue);
  $("#profit-total").textContent = formatMoney(profit);
  $("#profit-body").innerHTML = rows.join("");
  $("#profit-empty").hidden = sales.length > 0;
  $("#profit-notice").hidden = incomplete === 0;
  $("#profit-notice").textContent = incomplete ? `${number(incomplete)} ${incomplete === 1 ? "venta no tiene" : "ventas no tienen"} precio o costo histórico. Su ganancia no se incluye en el total; no se estiman valores anteriores.` : "";
}

function availableBatches() {
  return [...new Set(data.lots.map((lot) => lot.batch.trim()).filter(validBatch))].sort((a, b) => a.localeCompare(b, "es"));
}

function openProduct(product = null) {
  editingProductId = product ? product.id : null;
  const form = $("#product-form");
  form.reset();
  form.elements.existingBatch.setCustomValidity("");
  updateCategoryOptions(product ? product.category : "");
  const batches = availableBatches();
  $("#batch-results").hidden = true;
  $("#batch-results").replaceChildren();
  $("#batch-search-status").textContent = "";
  form.querySelector('input[name="batchMode"][value="existing"]').disabled = !batches.length;
  $("#batch-mode-help").textContent = batches.length ? "Elige el número del lote del envase. El lote será independiente para este producto." : "Aún no hay lotes registrados para buscar. Escribe un número nuevo.";
  $("#product-dialog-title").textContent = product ? "Editar producto" : "Nuevo producto";
  $("#initial-stock-field").hidden = Boolean(product);
  form.elements.initialStock.disabled = Boolean(product);
  updateInitialLotFields();
  if (product) ["name", "code", "category", "price"].forEach((key) => { form.elements[key].value = product[key]; });
  if (product && product.defaultCost !== undefined) form.elements.defaultCost.value = product.defaultCost;
  if (product && product.expiry) form.elements.expiry.value = product.expiry;
  $("#product-dialog").showModal();
}

function updateInitialLotFields() {
  const form = $("#product-form");
  const enabled = !editingProductId;
  const useExisting = enabled && form.elements.batchMode.value === "existing";
  const required = enabled && Number(form.elements.initialStock.value) > 0;
  $("#initial-batch-mode").hidden = !enabled;
  $("#initial-batch-field").hidden = !enabled || useExisting;
  $("#existing-batch-field").hidden = !useExisting;
  $("#initial-supplier-field").hidden = !enabled;
  form.elements.initialBatch.disabled = !enabled || useExisting;
  form.elements.existingBatch.disabled = !useExisting;
  form.elements.initialSupplier.disabled = !enabled;
  form.elements.initialBatch.required = required && !useExisting;
  form.elements.existingBatch.required = required && useExisting;
}
$("#product-form").elements.initialStock.addEventListener("input", () => {
  $("#product-form").elements.existingBatch.setCustomValidity("");
  updateInitialLotFields();
});
$("#product-form").elements.existingBatch.addEventListener("input", (event) => {
  const field = event.currentTarget;
  field.setCustomValidity("");
  const query = field.value.trim().toLocaleLowerCase();
  const matches = query ? availableBatches().filter((batch) => batch.toLocaleLowerCase().includes(query)) : [];
  const results = $("#batch-results");
  results.replaceChildren();
  matches.forEach((batch) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "batch-result";
    button.textContent = batch;
    results.append(button);
  });
  results.hidden = matches.length === 0;
  $("#batch-search-status").textContent = query ? (matches.length ? `${matches.length} ${matches.length === 1 ? "lote encontrado" : "lotes encontrados"}.` : "No se encontraron lotes con ese número.") : "";
});
$("#batch-results").addEventListener("click", (event) => {
  const button = event.target.closest(".batch-result");
  if (!button) return;
  const field = $("#product-form").elements.existingBatch;
  field.value = button.textContent;
  field.setCustomValidity("");
  $("#batch-results").hidden = true;
  $("#batch-search-status").textContent = "Número seleccionado.";
  field.focus();
});
document.querySelectorAll('#product-form input[name="batchMode"]').forEach((input) => input.addEventListener("change", () => {
  $("#product-form").elements.existingBatch.setCustomValidity("");
  updateInitialLotFields();
}));

function updateCategoryOptions(selected = "") {
  const select = $("#product-form").elements.category;
  select.innerHTML = '<option value="">Selecciona una categoría</option>' + data.categories.slice().sort((a, b) => a.localeCompare(b, "es")).map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join("");
  select.value = selected;
}

function openCategory(category = null) {
  editingCategory = category;
  const form = $("#category-form");
  form.reset();
  form.elements.name.value = category || "";
  $("#category-dialog-title").textContent = category ? "Editar categoría" : "Nueva categoría";
  $("#category-dialog").showModal();
}

$("#open-category").addEventListener("click", () => openCategory());
$("#product-add-category").addEventListener("click", () => openCategory());
$("#category-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = event.currentTarget.elements.name.value.trim();
  if (!name) return notify("Escribe el nombre de la categoría.", true);
  if (data.categories.some((category) => category !== editingCategory && category.toLocaleLowerCase() === name.toLocaleLowerCase())) return notify("Ya existe una categoría con ese nombre.", true);
  const next = structuredClone(data);
  if (editingCategory !== null) {
    const index = next.categories.indexOf(editingCategory);
    if (index < 0) return notify("La categoría ya no existe. Cierra el formulario y vuelve a intentarlo.", true);
    next.categories[index] = name;
    next.products.forEach((product) => { if (product.category === editingCategory) product.category = name; });
  } else next.categories.push(name);
  if (await save(next)) {
    $("#category-dialog").close();
    if ($("#product-dialog").open) updateCategoryOptions(name);
    notify("Categoría guardada correctamente.");
  }
});
$("#category-list").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-category]");
  if (!button) return;
  const category = button.dataset.category;
  if (button.classList.contains("edit-category")) return openCategory(category);
  if (data.products.some((product) => product.category === category)) return notify("No se puede eliminar una categoría que tiene productos asignados.", true);
  if (!confirm(`¿Eliminar la categoría "${category}"?`)) return;
  const next = structuredClone(data);
  next.categories = next.categories.filter((item) => item !== category);
  if (await save(next)) notify("Categoría eliminada.");
});

$("#open-product").addEventListener("click", () => openProduct());
$("#empty-product").addEventListener("click", () => openProduct());
$("#inventory-body").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-id]");
  if (!button) return;
  if (button.classList.contains("edit-product")) {
    const product = data.products.find((item) => item.id === button.dataset.id);
    if (product) openProduct(product);
    else notify("El producto ya no existe.", true);
    return;
  }
  if (button.classList.contains("edit-lot")) {
    const lot = data.lots.find((item) => item.id === button.dataset.id);
    if (!lot) return notify("El lote ya no existe.", true);
    editingLotId = lot.id;
    const form = $("#lot-form");
    form.reset();
    form.elements.batch.value = missingBatch(lot.batch) ? "" : lot.batch;
    form.elements.supplier.value = lot.supplier;
    $("#lot-dialog-description").textContent = `Producto: ${data.products.find((item) => item.id === lot.productId).name}`;
    $("#lot-dialog").showModal();
    return;
  }
  const next = structuredClone(data);
  if (button.classList.contains("delete-lot")) {
    const lot = data.lots.find((item) => item.id === button.dataset.id);
    if (!lot) return notify("El lote ya no existe.", true);
    const product = data.products.find((item) => item.id === lot.productId);
    if (!confirm(`¿Eliminar el lote "${lot.batch}" de "${product.name}"? Se borrarán sus ${number(lot.quantity)} unidades y todo su historial de movimientos. Esta acción no se puede deshacer.`)) return;
    next.lots = next.lots.filter((item) => item.id !== lot.id);
    next.movements = next.movements.filter((movement) => movement.lotId !== lot.id);
    if (await save(next)) notify("Lote y movimientos asociados eliminados.");
  } else if (button.classList.contains("delete-product")) {
    const product = data.products.find((item) => item.id === button.dataset.id);
    if (!product) return notify("El producto ya no existe.", true);
    const lotIds = new Set(data.lots.filter((lot) => lot.productId === product.id).map((lot) => lot.id));
    if (!confirm(`¿Eliminar el producto "${product.name}"? Se borrarán todos sus lotes, existencias y movimientos. Esta acción no se puede deshacer.`)) return;
    next.products = next.products.filter((item) => item.id !== product.id);
    next.lots = next.lots.filter((lot) => lot.productId !== product.id);
    next.movements = next.movements.filter((movement) => !lotIds.has(movement.lotId));
    if (await save(next)) notify("Producto, lotes y movimientos asociados eliminados.");
  }
});
document.querySelectorAll(".close-dialog").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));

$("#lot-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const batch = event.currentTarget.elements.batch.value.trim();
  if (!validBatch(batch)) return notify("Indica el número real del lote.", true);
  const next = structuredClone(data);
  const lot = next.lots.find((item) => item.id === editingLotId);
  if (!lot) return notify("El lote ya no existe. Cierra el formulario y vuelve a intentarlo.", true);
  lot.batch = batch;
  lot.supplier = event.currentTarget.elements.supplier.value.trim();
  if (await save(next)) { $("#lot-dialog").close(); notify("Lote actualizado correctamente."); }
});

$("#product-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const name = form.elements.name.value.trim();
  const code = form.elements.code.value.trim();
  const category = form.elements.category.value.trim();
  const expiry = form.elements.expiry.value;
  if (!name || !code || !data.categories.includes(category) || !validDate(expiry)) return notify("Completa todos los campos y selecciona una categoría y fecha válidas.", true);
  if (data.products.some((product) => product.id !== editingProductId && product.code.toLocaleLowerCase() === code.toLocaleLowerCase())) return notify("Ya existe un producto con ese código.", true);
  const initialStock = editingProductId ? 0 : Number(form.elements.initialStock.value);
  if (!Number.isSafeInteger(initialStock) || initialStock < 0 || initialStock > 1000000000) return notify("El stock inicial debe ser un número entero válido.", true);
  const useExisting = !editingProductId && form.elements.batchMode.value === "existing";
  let initialBatch = (useExisting ? form.elements.existingBatch.value : form.elements.initialBatch.value).trim();
  if (useExisting && initialBatch) {
    const batches = availableBatches();
    const matches = batches.filter((batch) => batch.toLocaleLowerCase() === initialBatch.toLocaleLowerCase());
    const matchedBatch = batches.find((batch) => batch === initialBatch) || (matches.length === 1 ? matches[0] : "");
    if (initialStock === 0 || !matchedBatch) {
      form.elements.existingBatch.setCustomValidity(initialStock === 0 ? "Indica una cantidad inicial mayor que cero para usar un lote." : "Elige un número registrado de los resultados o usa Nuevo lote.");
      form.elements.existingBatch.reportValidity();
      return;
    }
    initialBatch = matchedBatch;
  }
  if (!editingProductId && initialStock === 0 && (initialBatch || form.elements.initialSupplier.value.trim())) return notify("Indica una cantidad inicial mayor que cero para guardar los datos del lote.", true);
  if (initialStock > 0 && !validBatch(initialBatch)) return notify("Indica el número real del lote inicial.", true);
  if (initialStock > 0 && expiry < today()) return notify("El stock inicial disponible no puede tener una fecha de vencimiento anterior a hoy.", true);
  const defaultCost = Number(form.elements.defaultCost.value);
  const price = Number(form.elements.price.value);
  if (!form.elements.defaultCost.value || !form.elements.price.value || !validMoney(defaultCost) || !validMoney(price)) return notify("Indica precios de ingreso y venta válidos.", true);
  const product = { id: editingProductId || id(), name, code, category, expiry, minimum: MINIMUM_STOCK, defaultCost, price };
  const next = structuredClone(data);
  if (editingProductId) {
    const index = next.products.findIndex((item) => item.id === editingProductId);
    if (index < 0) return notify("El producto ya no existe. Cierra el formulario y vuelve a intentarlo.", true);
    next.products[index] = product;
  } else {
    next.products.push(product);
    if (initialStock > 0) {
      const lot = { id: id(), productId: product.id, batch: initialBatch, supplier: form.elements.initialSupplier.value.trim(), received: today(), expiry, quantity: initialStock, cost: defaultCost };
      next.lots.push(lot);
      next.movements.push({ id: id(), lotId: lot.id, reason: "Ingreso", quantity: initialStock, note: "Stock inicial", date: new Date().toISOString() });
    }
  }
  if (await save(next)) { $("#product-dialog").close(); notify("Producto guardado correctamente."); }
});

$("#open-entry").addEventListener("click", () => {
  if (!data.products.length) return notify("Primero registra un producto.", true);
  const form = $("#entry-form");
  form.reset();
  form.elements.productId.innerHTML = '<option value="">Selecciona un producto</option>' + data.products.map((product) => `<option value="${escapeHtml(product.id)}">${escapeHtml(product.name)} · ${escapeHtml(product.code)}</option>`).join("");
  form.elements.received.value = today();
  $("#entry-dialog").showModal();
});

$("#entry-form").elements.productId.addEventListener("change", (event) => {
  const product = data.products.find((item) => item.id === event.target.value);
  $("#entry-form").elements.expiry.value = product && product.expiry ? product.expiry : "";
  $("#entry-form").elements.cost.value = product && product.defaultCost !== undefined ? product.defaultCost : "";
});

$("#entry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const batch = form.elements.batch.value.trim();
  const received = form.elements.received.value;
  const expiry = form.elements.expiry.value;
  if (!validBatch(batch) || !data.products.some((product) => product.id === form.elements.productId.value)) return notify("Selecciona un producto y escribe el número real del lote.", true);
  if (!validDate(received) || !validDate(expiry) || expiry < received) return notify("Revisa las fechas: el vencimiento no puede ser anterior al ingreso.", true);
  if (received > today()) return notify("La fecha de ingreso no puede ser futura.", true);
  const lot = { id: id(), productId: form.elements.productId.value, batch, supplier: form.elements.supplier.value.trim(), received, expiry, quantity: Number(form.elements.quantity.value), cost: Number(form.elements.cost.value) };
  const next = structuredClone(data);
  next.lots.push(lot);
  next.movements.push({ id: id(), lotId: lot.id, reason: "Ingreso", quantity: lot.quantity, note: "", date: new Date().toISOString() });
  if (await save(next)) { $("#entry-dialog").close(); notify("Ingreso registrado correctamente."); }
});

function openOutput() {
  const lots = data.lots.filter((lot) => lot.quantity > 0).sort((a, b) => a.expiry.localeCompare(b.expiry));
  if (!lots.length) return notify("No hay existencias disponibles para registrar una salida.", true);
  const form = $("#output-form");
  form.reset();
  form.elements.lotId.innerHTML = '<option value="">Selecciona un lote</option>' + lots.map((lot) => {
    const product = data.products.find((item) => item.id === lot.productId);
    return `<option value="${escapeHtml(lot.id)}">${escapeHtml(product.name)} · ${escapeHtml(batchLabel(lot.batch))} · vence ${formatDate(lot.expiry)} · ${number(lot.quantity)} uds.</option>`;
  }).join("");
  updateSaleFields(true);
  $("#output-dialog").showModal();
}
$("#open-output").addEventListener("click", openOutput);
$("#open-output-movements").addEventListener("click", openOutput);

function updateSaleFields(resetValues = false) {
  const form = $("#output-form");
  const isSale = form.elements.reason.value === "Venta";
  const lot = data.lots.find((item) => item.id === form.elements.lotId.value);
  const product = lot ? data.products.find((item) => item.id === lot.productId) : null;
  for (const [fieldId, name] of [["sale-price-field", "unitPrice"], ["sale-cost-field", "unitCost"]]) {
    $(`#${fieldId}`).hidden = !isSale;
    form.elements[name].disabled = !isSale;
  }
  if (resetValues) {
    form.elements.unitPrice.value = product ? product.price : "";
    form.elements.unitCost.value = lot && lot.cost !== null ? lot.cost : "";
  }
  form.elements.unitCost.readOnly = Boolean(lot && lot.cost !== null);
  $("#sale-cost-help").textContent = lot && lot.cost === null ? "Este lote no tiene costo registrado. Indícalo para calcular la ganancia." : "Costo registrado para el lote seleccionado.";
}
$("#output-form").elements.lotId.addEventListener("change", () => updateSaleFields(true));
$("#output-form").elements.reason.addEventListener("change", () => updateSaleFields());

$("#output-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const lot = data.lots.find((item) => item.id === form.elements.lotId.value);
  const quantity = Number(form.elements.quantity.value);
  const reason = form.elements.reason.value;
  if (!lot || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > lot.quantity) return notify("La cantidad debe ser mayor que cero y no superar las existencias del lote.", true);
  if (reason === "Venta" && daysUntil(lot.expiry) < 0) return notify("No se puede registrar una venta de un lote vencido.", true);
  let unitPrice;
  let unitCost;
  if (reason === "Venta") {
    if (!form.elements.unitPrice.value || !form.elements.unitCost.value) return notify("Indica el precio de venta y el costo por unidad.", true);
    unitPrice = Number(form.elements.unitPrice.value);
    unitCost = lot.cost === null ? Number(form.elements.unitCost.value) : lot.cost;
    if (!validMoney(unitPrice) || !validMoney(unitCost)) return notify("Indica un precio de venta y un costo válidos.", true);
  }
  const next = structuredClone(data);
  const updatedLot = next.lots.find((item) => item.id === lot.id);
  updatedLot.quantity -= quantity;
  if (reason === "Venta" && updatedLot.cost === null) updatedLot.cost = unitCost;
  const movement = { id: id(), lotId: lot.id, reason, quantity, note: form.elements.note.value.trim(), date: new Date().toISOString() };
  if (reason === "Venta") {
    movement.unitPrice = unitPrice;
    movement.unitCost = unitCost;
  }
  next.movements.push(movement);
  if (await save(next)) { $("#output-dialog").close(); notify("Salida registrada correctamente."); }
});

function saleTotal(items) {
  return items.reduce((total, item) => total + cents(item.unitPrice) * BigInt(item.quantity), 0n);
}

function salePlan() {
  if (!salesCart.length) return { error: "Agrega al menos un producto a la venta." };
  const allocations = [];
  const items = [];
  for (const entry of salesCart) {
    const product = data.products.find((item) => item.id === entry.productId);
    if (!product) return { error: "Un producto del carrito ya no existe. Retíralo de la venta." };
    const quantity = Number(entry.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000000) return { error: `Indica una cantidad entera válida para ${product.name}.` };
    const lots = data.lots.filter((lot) => lot.productId === product.id && lot.quantity > 0 && daysUntil(lot.expiry) >= 0)
      .sort((a, b) => a.expiry.localeCompare(b.expiry) || a.received.localeCompare(b.received) || a.id.localeCompare(b.id));
    let remaining = quantity;
    for (const lot of lots) {
      const taken = Math.min(remaining, lot.quantity);
      if (taken) allocations.push({ lotId: lot.id, quantity: taken, unitPrice: product.price });
      remaining -= taken;
      if (!remaining) break;
    }
    if (remaining) return { error: `No hay suficientes unidades no vencidas de ${product.name}. Disponibles: ${number(quantity - remaining)}.` };
    items.push({ name: product.name, code: product.code, quantity, unitPrice: product.price });
  }
  return { allocations, items };
}

function renderSalesSearch() {
  const query = $("#sales-search").value.trim().toLocaleLowerCase();
  const results = $("#sales-search-results");
  if (!query) {
    results.innerHTML = '<div class="mini-empty"><strong>Busca un producto</strong>Escribe su nombre o código para comenzar.</div>';
    return;
  }
  const products = data.products.filter((product) => product.name.toLocaleLowerCase().includes(query) || product.code.toLocaleLowerCase().includes(query));
  results.innerHTML = products.length ? products.map((product) => {
    const stock = usableFor(product.id);
    return `<div class="sales-result"><div class="sales-result-info"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.code)} · ${number(stock)} disponibles</small></div><span class="sales-result-price"><small>Precio de venta</small><strong>${formatMoney(cents(product.price))}</strong></span><button type="button" class="button button-soft sales-add" data-id="${escapeHtml(product.id)}"${stock ? "" : " disabled"}>Agregar</button></div>`;
  }).join("") : '<div class="mini-empty"><strong>Sin resultados</strong>Prueba con otro nombre o código.</div>';
}

function renderSalesCart() {
  const container = $("#sales-cart-items");
  container.innerHTML = salesCart.length ? salesCart.map((entry) => {
    const product = data.products.find((item) => item.id === entry.productId);
    const name = escapeHtml(product ? product.name : "producto eliminado");
    const state = salesStepperState(entry, product);
    return `<div class="sales-cart-row"><div class="sales-cart-name"><strong>${escapeHtml(product ? product.name : "Producto eliminado")}</strong><small>${product ? `${escapeHtml(product.code)} · ${formatMoney(cents(product.price))} por unidad` : "Retíralo del carrito."}</small></div><div class="sales-quantity-control"><span>Cantidad</span><div class="sales-stepper"><button type="button" class="sales-step" data-step="-1" data-id="${escapeHtml(entry.productId)}" aria-label="Disminuir cantidad de ${name}"${state.canDecrease ? "" : " disabled"}>−</button><input type="number" class="sales-quantity" data-id="${escapeHtml(entry.productId)}" min="1" max="1000000000" step="1" value="${escapeHtml(entry.quantity)}" aria-label="Cantidad de ${name}"><button type="button" class="sales-step" data-step="1" data-id="${escapeHtml(entry.productId)}" aria-label="Aumentar cantidad de ${name}"${state.canIncrease ? "" : " disabled"}>+</button></div></div><button type="button" class="sales-remove" data-id="${escapeHtml(entry.productId)}" aria-label="Quitar ${name}">✕</button></div>`;
  }).join("") : '<div class="mini-empty"><strong>Tu venta está vacía</strong>Busca y agrega los productos que deseas vender.</div>';
  renderSaleTotals();
}

function salesStepperState(entry, product) {
  const quantity = Number(entry.quantity);
  const valid = product && Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 1000000000;
  return {
    canDecrease: valid && quantity > 1,
    canIncrease: valid && quantity < Math.min(usableFor(entry.productId), 1000000000)
  };
}

function updateSalesStepper(row, entry) {
  const product = data.products.find((item) => item.id === entry.productId);
  const state = salesStepperState(entry, product);
  row.querySelector('[data-step="-1"]').disabled = !state.canDecrease;
  row.querySelector('[data-step="1"]').disabled = !state.canIncrease;
}

function renderSaleTotals() {
  let total = 0n;
  let valid = true;
  for (const entry of salesCart) {
    const product = data.products.find((item) => item.id === entry.productId);
    const quantity = Number(entry.quantity);
    if (product && Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 1000000000) total += cents(product.price) * BigInt(quantity);
    else valid = false;
  }
  $("#sales-total").textContent = valid ? formatMoney(total) : "—";
  const plan = salePlan();
  const missing = plan.allocations ? plan.allocations.map((allocation) => data.lots.find((lot) => lot.id === allocation.lotId)).filter((lot) => lot.cost === null) : [];
  $("#sales-costs").innerHTML = missing.length ? `<div class="sales-cost-heading"><strong>Completa el costo de lotes anteriores</strong><small>Necesario para calcular la ganancia; se guardará para futuras ventas.</small></div>${missing.map((lot) => {
    const product = data.products.find((item) => item.id === lot.productId);
    return `<label class="sales-cost-label">${escapeHtml(product.name)} · ${escapeHtml(batchLabel(lot.batch))}<input type="number" class="sales-cost" data-id="${escapeHtml(lot.id)}" min="0" max="1000000000" step="0.01" value="${escapeHtml(salesCosts.get(lot.id) || "")}" placeholder="Costo por unidad"></label>`;
  }).join("")}` : "";
}

function renderSales() {
  renderSalesSearch();
  renderSalesCart();
  const sales = (data.sales || []).slice().reverse();
  $("#sales-history-list").innerHTML = sales.length ? sales.map((sale) => `<div class="sales-history-row"><div><strong>${escapeHtml(new Date(sale.date).toLocaleString("es"))} · ${escapeHtml(sale.payment)}</strong><small>${number(sale.items.length)} ${sale.items.length === 1 ? "producto" : "productos"} · ${escapeHtml(sale.id)}</small></div><strong>${formatMoney(saleTotal(sale.items))}</strong><button type="button" class="button button-outline view-receipt" data-id="${escapeHtml(sale.id)}">Ver comprobante</button></div>`).join("") : '<div class="mini-empty"><strong>Aún no hay comprobantes</strong>Las ventas registradas aquí aparecerán en este historial.</div>';
}

function salesError(message) {
  $("#sales-error").textContent = message;
  $("#sales-error").hidden = !message;
}

function addToSale(productId) {
  const product = data.products.find((item) => item.id === productId);
  if (!product) return salesError("El producto ya no existe. Vuelve a buscarlo.");
  const entry = salesCart.find((item) => item.productId === productId);
  const current = entry ? Number(entry.quantity) : 0;
  if (!Number.isSafeInteger(current) || current < 0) return salesError("Corrige la cantidad del producto antes de agregar más unidades.");
  if (current >= usableFor(productId) || current >= 1000000000) return salesError(`No hay más unidades disponibles de ${product.name}.`);
  if (entry) entry.quantity = String(current + 1);
  else salesCart.push({ productId, quantity: "1" });
  salesError("");
  renderSalesCart();
}

$("#sales-search").addEventListener("input", renderSalesSearch);
$("#sales-search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const query = $("#sales-search").value.trim().toLocaleLowerCase();
  if (!query) return salesError("Escribe el nombre o código del producto.");
  const matches = data.products.filter((product) => product.code.toLocaleLowerCase() === query);
  if (matches.length === 1) addToSale(matches[0].id);
  else renderSalesSearch();
});
$("#sales-search-results").addEventListener("click", (event) => {
  const button = event.target.closest(".sales-add");
  if (button) addToSale(button.dataset.id);
});
$("#sales-cart-items").addEventListener("input", (event) => {
  if (!event.target.classList.contains("sales-quantity")) return;
  const entry = salesCart.find((item) => item.productId === event.target.dataset.id);
  if (entry) {
    entry.quantity = event.target.value;
    updateSalesStepper(event.target.closest(".sales-cart-row"), entry);
  }
  salesError("");
  renderSaleTotals();
});
$("#sales-cart-items").addEventListener("click", (event) => {
  const step = event.target.closest(".sales-step");
  if (step) {
    const entry = salesCart.find((item) => item.productId === step.dataset.id);
    const product = data.products.find((item) => item.id === step.dataset.id);
    if (!entry || !product) return salesError("El producto ya no está disponible. Retíralo del carrito.");
    const quantity = Number(entry.quantity);
    const next = quantity + Number(step.dataset.step);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || next < 1 || (next > quantity && next > Math.min(usableFor(product.id), 1000000000))) return salesError("Revisa la cantidad y las existencias disponibles.");
    entry.quantity = String(next);
    const row = step.closest(".sales-cart-row");
    row.querySelector(".sales-quantity").value = entry.quantity;
    updateSalesStepper(row, entry);
    salesError("");
    renderSaleTotals();
    return;
  }
  const button = event.target.closest(".sales-remove");
  if (!button) return;
  salesCart = salesCart.filter((item) => item.productId !== button.dataset.id);
  salesError("");
  renderSalesCart();
});
$("#sales-costs").addEventListener("input", (event) => {
  if (event.target.classList.contains("sales-cost")) salesCosts.set(event.target.dataset.id, event.target.value);
});

$("#complete-sale").addEventListener("click", async () => {
  salesError("");
  if (!storageReady) return salesError("No se pueden registrar ventas: el inventario no se cargó correctamente.");
  const plan = salePlan();
  if (plan.error) return salesError(plan.error);
  const payment = $("#sales-payment").value;
  if (!["Efectivo", "QR"].includes(payment)) return salesError("Selecciona el método de pago.");
  for (const allocation of plan.allocations) {
    const lot = data.lots.find((item) => item.id === allocation.lotId);
    if (lot.cost === null) {
      const value = salesCosts.get(lot.id);
      const input = document.querySelector(`.sales-cost[data-id="${CSS.escape(lot.id)}"]`);
      if (!input || value === undefined || value.trim() === "" || !validMoney(Number(value)) || !input.validity.valid) {
        renderSaleTotals();
        return salesError(`Indica un costo válido para el lote ${batchLabel(lot.batch)}.`);
      }
    }
  }
  const next = structuredClone(data);
  const date = new Date().toISOString();
  const sale = { id: id(), date, payment, pharmacyName: identity.pharmacyName || "Mi farmacia", ownerName: identity.ownerName, items: plan.items };
  for (const allocation of plan.allocations) {
    const lot = next.lots.find((item) => item.id === allocation.lotId);
    if (lot.cost === null) lot.cost = Number(salesCosts.get(lot.id));
    lot.quantity -= allocation.quantity;
    next.movements.push({ id: id(), lotId: lot.id, reason: "Venta", quantity: allocation.quantity, note: "", date, unitPrice: allocation.unitPrice, unitCost: lot.cost, saleId: sale.id });
  }
  next.sales.push(sale);
  if (await save(next)) {
    salesCart = [];
    salesCosts.clear();
    $("#sales-payment").value = "";
    $("#sales-search").value = "";
    renderSales();
    showReceipt(sale.id);
    notify("Venta registrada correctamente.");
  }
});

function showReceipt(saleId) {
  const sale = (data.sales || []).find((item) => item.id === saleId);
  if (!sale) return salesError("No se encontró el comprobante.");
  currentReceiptId = saleId;
  $("#receipt-error").hidden = true;
  $("#receipt-error").textContent = "";
  $("#receipt-details").innerHTML = `<div class="receipt-brand"><strong>${escapeHtml(sale.pharmacyName)}</strong>${sale.ownerName ? `<small>Responsable: ${escapeHtml(sale.ownerName)}</small>` : ""}</div><div class="receipt-meta"><span>Fecha: ${escapeHtml(new Date(sale.date).toLocaleString("es"))}</span><span>Pago: ${escapeHtml(sale.payment)}</span><span>Referencia: ${escapeHtml(sale.id)}</span></div><div class="receipt-items">${sale.items.map((item) => `<div class="receipt-row"><div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.code)} · ${number(item.quantity)} × ${formatMoney(cents(item.unitPrice))}</small></div><strong>${formatMoney(cents(item.unitPrice) * BigInt(item.quantity))}</strong></div>`).join("")}</div><div class="sales-total"><span>Total a pagar</span><strong>${formatMoney(saleTotal(sale.items))}</strong></div>`;
  $("#receipt-dialog").showModal();
}

$("#sales-history-list").addEventListener("click", (event) => {
  const button = event.target.closest(".view-receipt");
  if (button) showReceipt(button.dataset.id);
});
$("#receipt-pdf").addEventListener("click", () => {
  const sale = (data.sales || []).find((item) => item.id === currentReceiptId);
  try {
    if (!sale) throw new Error("No se encontró el comprobante.");
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("No se encontró la biblioteca de PDF. Verifica la carpeta vendor.");
    const pdf = new window.jspdf.jsPDF();
    if (typeof pdf.autoTable !== "function") throw new Error("No se encontró el componente de tablas PDF. Verifica la carpeta vendor.");
    const accent = accessibleColor(themeColor);
    const rgb = [1, 3, 5].map((index) => parseInt(accent.slice(index, index + 2), 16));
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(16);
    const nameLines = pdf.splitTextToSize(sale.pharmacyName, 180);
    pdf.text(nameLines, 14, 16);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    let headerY = 16 + (nameLines.length - 1) * 7 + 10;
    if (sale.ownerName) {
      const ownerLines = pdf.splitTextToSize(`Responsable: ${sale.ownerName}`, 180);
      pdf.text(ownerLines, 14, headerY);
      headerY += ownerLines.length * 5 + 2;
    }
    pdf.text("COMPROBANTE INTERNO · NO ES FACTURA FISCAL", 14, headerY);
    pdf.text(`Fecha: ${new Date(sale.date).toLocaleString("es")}`, 14, headerY + 7);
    pdf.text(`Pago: ${sale.payment}`, 14, headerY + 13);
    pdf.text(`Referencia: ${sale.id}`, 14, headerY + 19);
    pdf.autoTable({
      startY: headerY + 25,
      head: [["Producto", "Código", "Cantidad", "Precio", "Subtotal"]],
      body: sale.items.map((item) => [item.name, item.code, number(item.quantity), formatMoney(cents(item.unitPrice)), formatMoney(cents(item.unitPrice) * BigInt(item.quantity))]),
      styles: { font: "helvetica", fontSize: 9, overflow: "linebreak" },
      headStyles: { fillColor: rgb }
    });
    let y = pdf.lastAutoTable.finalY + 12;
    if (y > pdf.internal.pageSize.getHeight() - 15) { pdf.addPage(); y = 20; }
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text(`Total a pagar: ${formatMoney(saleTotal(sale.items))}`, 196, y, { align: "right" });
    pdf.save(`comprobante-${sale.id}.pdf`);
    $("#receipt-error").hidden = true;
  } catch (error) {
    $("#receipt-error").textContent = `No se pudo generar el comprobante: ${error.message}`;
    $("#receipt-error").hidden = false;
  }
});

function download(filename, contents, type) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const reportHeaders = ["Código", "Producto", "Categoría", "Lote", "Proveedor", "Ingreso", "Vencimiento", "Existencia", "Stock mínimo", "Costo unitario", "Precio unitario"];

function inventoryReport() {
  const rows = [];
  for (const product of data.products) {
    const lots = data.lots.filter((lot) => lot.productId === product.id);
    for (const lot of lots.length ? lots : [null]) rows.push([product.code, product.name, product.category, lot ? lot.batch : "", lot ? lot.supplier : "", lot ? lot.received : "", lot ? lot.expiry : (product.expiry || ""), lot ? lot.quantity : 0, MINIMUM_STOCK, lot && lot.cost !== null ? lot.cost : "", product.price]);
  }
  return rows;
}

$("#export-excel").addEventListener("click", async () => {
  if (!storageReady) return notify("No se puede exportar: los datos no se cargaron correctamente.", true);
  try {
    if (!window.ExcelJS) throw new Error("No se encontró la biblioteca de Excel. Verifica la carpeta vendor.");
    const workbook = new ExcelJS.Workbook();
    const accent = accessibleColor(themeColor).slice(1).toUpperCase();
    workbook.creator = "Farma Sistem";
    workbook.created = new Date();
    const sheet = workbook.addWorksheet("Inventario", { views: [{ state: "frozen", ySplit: 5 }] });
    sheet.columns = [18, 30, 20, 18, 22, 16, 16, 14, 15, 17, 17].map((width) => ({ width }));
    sheet.mergeCells("A1:K1");
    sheet.getCell("A1").value = `${identity.pharmacyName || "Mi farmacia"}  |  INVENTARIO`;
    sheet.getCell("A1").font = { name: "Arial", size: 18, bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${accent}` } };
    sheet.getCell("A1").alignment = { vertical: "middle", indent: 1 };
    sheet.getRow(1).height = 34;
    sheet.mergeCells("A2:K2");
    sheet.getCell("A2").value = `Reporte completo · ${formatDate(today())} · ${number(data.products.length)} productos · ${number(data.lots.reduce((sum, lot) => sum + lot.quantity, 0))} unidades en inventario`;
    sheet.getCell("A2").font = { name: "Arial", size: 10, color: { argb: "FF567365" } };
    sheet.getRow(2).height = 23;
    if (identity.ownerName) {
      sheet.mergeCells("A3:K3");
      sheet.getCell("A3").value = `Responsable: ${identity.ownerName}`;
      sheet.getCell("A3").font = { name: "Arial", size: 10, color: { argb: "FF567365" } };
    }
    sheet.getRow(5).values = reportHeaders;
    sheet.getRow(5).height = 27;
    sheet.getRow(5).eachCell((cell) => {
      cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${accent}` } };
      cell.alignment = { vertical: "middle", wrapText: true };
    });
    inventoryReport().forEach((values, index) => {
      const row = sheet.addRow(values);
      const lineCount = Math.max(...values.map((value, column) => Math.ceil(String(value).length / Math.max(1, sheet.getColumn(column + 1).width - 3))));
      row.height = Math.max(21, lineCount * 15);
      row.eachCell({ includeEmpty: true }, (cell, column) => {
        cell.font = { name: "Arial", size: 10, color: { argb: "FF314B3D" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 ? "FFF1F8F3" : "FFFFFFFF" } };
        cell.alignment = { vertical: "middle", wrapText: true };
        if (column === 10 || column === 11) cell.numFmt = "#,##0.00";
      });
    });
    sheet.autoFilter = { from: "A5", to: "K5" };
    const buffer = await workbook.xlsx.writeBuffer();
    download(`farma-sistem-inventario-${today()}.xlsx`, buffer, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    notify("Excel generado correctamente.");
  } catch (error) {
    notify(`No se pudo generar el Excel: ${error.message}`, true);
  }
});

$("#export-pdf").addEventListener("click", () => {
  if (!storageReady) return notify("No se puede exportar: los datos no se cargaron correctamente.", true);
  try {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("No se encontró la biblioteca de PDF. Verifica la carpeta vendor.");
    const pdf = new window.jspdf.jsPDF({ orientation: "landscape", format: "a3" });
    if (typeof pdf.autoTable !== "function") throw new Error("No se encontró el componente de tablas PDF. Verifica la carpeta vendor.");
    const width = pdf.internal.pageSize.getWidth();
    const accent = accessibleColor(themeColor);
    const accentRgb = [1, 3, 5].map((index) => parseInt(accent.slice(index, index + 2), 16));
    const rows = inventoryReport();
    pdf.autoTable({
      startY: 41,
      margin: { top: 41, right: 12, bottom: 17, left: 12 },
      head: [reportHeaders],
      body: rows.length ? rows : [["No hay productos registrados.", "", "", "", "", "", "", "", "", "", ""]],
      theme: "striped",
      styles: { font: "helvetica", fontSize: 8, cellPadding: 3, textColor: [49, 75, 61], overflow: "linebreak" },
      headStyles: { fillColor: accentRgb, textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [241, 248, 243] },
      didDrawPage: () => {
        pdf.setFillColor(...accentRgb);
        pdf.rect(0, 0, width, 25, "F");
        pdf.setTextColor(255, 255, 255);
        pdf.setFont("helvetica", "bold");
        const pharmacyName = identity.pharmacyName || "Mi farmacia";
        let titleSize = 18;
        pdf.setFontSize(titleSize);
        while (titleSize > 8 && pdf.getTextWidth(pharmacyName) > width / 2 - 25) {
          titleSize--;
          pdf.setFontSize(titleSize);
        }
        pdf.text(pharmacyName, 12, 12);
        if (identity.ownerName) {
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(9);
          pdf.text(`Responsable: ${identity.ownerName}`, width - 12, 13, { align: "right", maxWidth: width / 2 - 20 });
          pdf.setFont("helvetica", "bold");
        }
        pdf.setFontSize(10);
        pdf.text("REPORTE DE INVENTARIO", 12, 19);
        pdf.setTextColor(86, 115, 101);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9);
        pdf.text(`Reporte completo  |  ${formatDate(today())}  |  ${number(data.products.length)} productos  |  ${number(data.lots.reduce((sum, lot) => sum + lot.quantity, 0))} unidades en inventario`, 12, 33);
        pdf.text(`Página ${pdf.internal.getNumberOfPages()}`, width - 12, pdf.internal.pageSize.getHeight() - 8, { align: "right" });
      }
    });
    pdf.save(`farma-sistem-inventario-${today()}.pdf`);
    notify("PDF generado correctamente.");
  } catch (error) {
    notify(`No se pudo generar el PDF: ${error.message}`, true);
  }
});

$("#search").addEventListener("input", render);
$("#status-filter").addEventListener("change", render);
const mobileMoreButton = $("#mobile-more-button");
const mobileMoreMenu = $("#mobile-more-menu");
function closeMobileMore(restoreFocus = false) {
  const wasOpen = mobileMoreMenu.classList.contains("is-open");
  mobileMoreMenu.classList.remove("is-open");
  mobileMoreButton.setAttribute("aria-expanded", "false");
  if (wasOpen && restoreFocus) mobileMoreButton.focus();
}
mobileMoreButton.addEventListener("click", () => {
  const open = !mobileMoreMenu.classList.contains("is-open");
  mobileMoreMenu.classList.toggle("is-open", open);
  mobileMoreButton.setAttribute("aria-expanded", String(open));
  if (open) mobileMoreMenu.querySelector("button").focus();
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".navigation")) closeMobileMore();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && mobileMoreMenu.classList.contains("is-open")) {
    closeMobileMore(true);
    event.preventDefault();
  }
});
document.querySelectorAll(".module-link").forEach((button) => button.addEventListener("click", () => {
  closeMobileMore(mobileMoreMenu.contains(button));
  const module = button.dataset.module;
  if (module === currentModule) return;
  showModule(module);
  window.scrollTo(0, 0);
}));
function refreshDay() {
  $("#today-label").textContent = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
  render();
}

function showAccessError(selector, message) {
  const element = $(selector);
  element.textContent = message;
  element.hidden = !message;
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  showAccessError("#login-error", "");
  button.disabled = true;
  try {
    const users = await databaseRpc("ingresar_prototipo", { p_codigo: form.elements.codigo.value.trim(), p_clave: form.elements.clave.value });
    form.elements.clave.value = "";
    if (!Array.isArray(users) || users.length !== 1) throw new Error("Código o contraseña incorrectos, o cuenta desactivada.");
    const user = users[0];
    if (user.rol === "cliente" && user.farmacia_id) {
      await load(user.farmacia_id);
      currentUser = user;
      salesCart = [];
      salesCosts.clear();
      salesRenderValue = undefined;
      showModule("resumen");
      render();
      $("#login-screen").hidden = true;
      $("#pharmacy-app").hidden = false;
    } else if (user.rol === "admin") throw new Error("Ingresa desde la página de administración.");
    else throw new Error("La cuenta no tiene una farmacia válida.");
  } catch (error) {
    storageReady = false;
    currentUser = null;
    showAccessError("#login-error", `No se pudo ingresar: ${error.message}`);
  } finally {
    form.elements.clave.value = "";
    button.disabled = false;
  }
});

function logout() {
  if (saving) return notify("Espera a que termine el guardado.", true);
  document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  currentUser = null;
  storageReady = false;
  storedValue = null;
  data = emptyData();
  salesCart = [];
  salesCosts.clear();
  $("#pharmacy-app").hidden = true;
  $("#login-screen").hidden = false;
  $("#login-form").reset();
  showAccessError("#login-error", "");
  window.scrollTo(0, 0);
}
$("#customer-logout").addEventListener("click", logout);
refreshDay();
setInterval(refreshDay, 60000);
