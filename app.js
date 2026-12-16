/* global Core, XLSX, Html5Qrcode, qrcode */
"use strict";

const STORE_KEY = "stokopname.items.v1";
const EXPORT_KEY = "stokopname.lastExport";
const PAGE = 80;

const $ = (sel) => document.querySelector(sel);
const el = {
  list: $("#list"), empty: $("#empty"), more: $("#btn-more"), count: $("#result-count"),
  q: $("#q"), lokasi: $("#f-lokasi"), kategori: $("#f-kategori"), status: $("#f-status"), audit: $("#f-audit"),
  filters: $("#filters"), filterToggle: $("#btn-filter-toggle"), filterCount: $("#filter-count"),
  saveState: $("#save-state"),
  dlgItem: $("#dlg-item"), form: $("#item-form"),
  dlgData: $("#dlg-data"), dlgImport: $("#dlg-import"), dlgScan: $("#dlg-scan"), dlgConfirm: $("#dlg-confirm"), dlgPrint: $("#dlg-print"),
  toast: $("#toast"), toastText: $("#toast-text"), toastAction: $("#toast-action"),
};

let items = [];
let shown = PAGE;
let editingId = null;
let pendingImport = null;

// ---------- Storage ----------

function index(item) {
  Object.defineProperty(item, "_cari", { value: Core.teksCari(item), enumerable: false, writable: true });
  return item;
}

function load() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
  } catch (err) {
    toast("Data tersimpan rusak dan tidak bisa dibaca. Daftar awal dimuat ulang; import file Excel terakhir Anda untuk memulihkan.");
    console.error("Gagal membaca data tersimpan", err);
  }
  items = (Array.isArray(saved) ? saved : self.SEED_ITEMS.map((i) => ({ ...i }))).map(index);
  if (!Array.isArray(saved)) save();
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(items));
    renderSaveState();
    return true;
  } catch (err) {
    console.error("Gagal menyimpan", err);
    toast("Gagal menyimpan: memori browser penuh. Export ke Excel sekarang supaya data tidak hilang.");
    return false;
  }
}

function lastExport() { return localStorage.getItem(EXPORT_KEY); }

function renderSaveState() {
  const last = lastExport();
  const audited = items.some((i) => i.stokAudit !== null);
  el.saveState.classList.toggle("warn", !last && audited);
  el.saveState.textContent = last
    ? `Tersimpan di perangkat ini · export terakhir ${formatWaktu(last)}`
    : audited ? "Tersimpan di perangkat ini · belum pernah di-export" : "Tersimpan di perangkat ini";
}

function formatWaktu(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) + " " +
    d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function update(id, changes) {
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return null;
  items[i] = index({ ...items[i], ...changes, diubah: new Date().toISOString() });
  save();
  return items[i];
}

// ---------- Filters & list ----------

function currentFilter() {
  return { q: el.q.value, lokasi: el.lokasi.value, kategori: el.kategori.value, status: el.status.value, audit: el.audit.value };
}

function fillSelect(select, values, keep) {
  const current = keep ? select.value : "";
  const first = select.options[0];
  select.replaceChildren(first, ...values.map((v) => new Option(v, v)));
  if (values.includes(current)) select.value = current;
}

function refreshOptions() {
  const lokasi = [...new Set([...Core.LOKASI, ...items.map((i) => i.lokasi)])];
  const kategori = [...new Set(items.map((i) => i.kategori))].sort((a, b) => a.localeCompare(b, "id"));
  fillSelect(el.lokasi, lokasi, true);
  fillSelect(el.kategori, kategori, true);
  fillSelect(el.status, Core.STATUS_BARANG, true);
  $("#dl-lokasi").replaceChildren(...lokasi.map((v) => new Option(v)));
  $("#dl-kategori").replaceChildren(...kategori.map((v) => new Option(v)));
}

function filtered() { return Core.filterBarang(items, currentFilter()); }

function render() {
  const f = currentFilter();
  const list = filtered();
  const active = ["lokasi", "kategori", "status", "audit"].filter((k) => f[k]).length;
  el.filterCount.hidden = !active;
  el.filterCount.textContent = active;

  el.list.replaceChildren(...list.slice(0, shown).map(rowEl));
  const anyFilter = active || f.q.trim();
  el.count.textContent = anyFilter ? `${list.length} dari ${items.length} barang` : `${items.length} barang`;
  el.empty.hidden = list.length > 0;
  if (!list.length) renderEmpty(f);
  const rest = list.length - shown;
  el.more.hidden = rest <= 0;
  el.more.textContent = `Tampilkan ${Math.min(rest, PAGE)} lagi (${rest} tersisa)`;
  renderSummary();
}

function renderEmpty(f) {
  const p = document.createElement("p");
  if (!items.length) {
    p.textContent = "Belum ada barang. Tambah barang baru atau import dari Excel.";
    el.empty.replaceChildren(p);
    return;
  }
  p.textContent = f.q.trim()
    ? `Tidak ada barang yang cocok dengan "${f.q.trim()}".`
    : "Tidak ada barang yang cocok dengan filter ini.";
  const reset = button("Hapus pencarian & filter", "btn btn-ghost", resetFilters);
  const add = button("Tambah sebagai barang baru", "btn btn-accent", () => openItem(null, { nama: f.q.trim().toUpperCase() }));
  el.empty.replaceChildren(p, reset, document.createTextNode(" "), ...(f.q.trim() ? [add] : []));
}

function renderSummary() {
  const r = Core.ringkasan(items);
  const pct = r.total ? Math.round((r.diaudit / r.total) * 100) : 0;
  $("#sum-progress").textContent = `${r.diaudit} dari ${r.total} sudah dihitung`;
  $("#sum-percent").textContent = `${pct}%`;
  $("#sum-bar").style.width = pct + "%";
  $(".progress").setAttribute("aria-valuenow", pct);
  $("#sum-cocok").textContent = r.cocok;
  $("#sum-selisih").textContent = r.selisih;
  const nilai = $("#sum-nilai");
  nilai.textContent = Core.formatRupiah(r.nilaiSelisih);
  nilai.className = r.nilaiSelisih < 0 ? "neg" : r.nilaiSelisih > 0 ? "pos" : "";
  $("#sum-cek").textContent = r.perluDicek;
}

function rowEl(item) {
  const li = document.createElement("li");
  li.className = "row is-" + Core.statusAudit(item);
  li.dataset.id = item.id;

  const main = document.createElement("button");
  main.type = "button";
  main.className = "row-main";
  main.dataset.act = "edit";
  const name = document.createElement("div");
  name.className = "row-name";
  name.textContent = item.nama;
  const meta = document.createElement("div");
  meta.className = "row-meta";
  meta.append(span(item.kode), span(item.lokasi), span(item.kategori));
  if (item.status !== "Baru") meta.append(span(item.status, item.status === "Rusak" ? "badge badge-danger" : "badge badge-muted"));
  if (item.perluDicek) meta.append(span("Perlu dicek", "badge badge-warn"));
  main.append(name, meta);

  const figures = document.createElement("div");
  figures.className = "row-figures";
  figures.append(
    figure("row-price", "Harga jual", item.hargaJual ? Core.formatRupiah(item.hargaJual) : "-"),
    figure("row-sys", "Sisa stok", String(item.stokSistem)),
  );

  const stepper = document.createElement("div");
  stepper.className = "stepper";
  const minus = iconButton("i-minus", `Kurangi stok audit ${item.nama}`, "minus");
  const plus = iconButton("i-plus", `Tambah stok audit ${item.nama}`, "plus");
  const input = document.createElement("input");
  input.inputMode = "numeric";
  input.autocomplete = "off";
  input.placeholder = "-";
  input.value = item.stokAudit ?? "";
  input.dataset.act = "audit";
  input.setAttribute("aria-label", `Stok audit ${item.nama}`);
  const same = button("Sama", "same", null);
  same.dataset.act = "same";
  same.title = "Isi stok audit sama dengan sisa stok";
  same.setAttribute("aria-label", `Stok audit ${item.nama} sama dengan sisa stok`);
  stepper.append(minus, input, plus, same);

  const s = Core.selisih(item);
  const diff = figure("row-diff " + (s === null ? "none" : s < 0 ? "neg" : s > 0 ? "pos" : "zero"), "Selisih",
    s === null ? "belum" : s > 0 ? "+" + s : String(s));

  const bottom = document.createElement("div");
  bottom.className = "row-bottom";
  const print = iconButton("i-print", `Cetak label ${item.nama}`, "print");
  print.className = "row-print";
  print.title = "Cetak label barang ini";
  bottom.append(stepper, diff);
  li.append(main, figures, print, bottom);
  return li;
}

function span(text, cls) {
  const s = document.createElement("span");
  s.textContent = text;
  if (cls) s.className = cls;
  return s;
}

function figure(cls, label, value) {
  const d = document.createElement("div");
  d.className = cls;
  d.append(span(label, "lbl"), document.createTextNode(value));
  return d;
}

function button(text, cls, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.textContent = text;
  if (onClick) b.addEventListener("click", onClick);
  return b;
}

function iconButton(icon, label, act) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.act = act;
  b.setAttribute("aria-label", label);
  b.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#${icon}"/></svg>`;
  return b;
}

function replaceRow(item) {
  const old = el.list.querySelector(`[data-id="${item.id}"]`);
  if (old) old.replaceWith(rowEl(item));
  renderSummary();
}

function setAudit(id, value) {
  const item = update(id, { stokAudit: value });
  if (item) replaceRow(item);
  return item;
}

el.list.addEventListener("click", (e) => {
  const target = e.target.closest("[data-act]");
  if (!target) return;
  const id = target.closest(".row").dataset.id;
  const item = items.find((i) => i.id === id);
  if (!item) return;
  const act = target.dataset.act;
  if (act === "edit") openItem(item);
  if (act === "plus") setAudit(id, (item.stokAudit ?? 0) + 1);
  if (act === "minus") setAudit(id, Math.max(0, (item.stokAudit ?? 1) - 1));
  if (act === "same") setAudit(id, item.stokSistem);
  if (act === "print") openPrint(item);
  if (act !== "edit") el.list.querySelector(`[data-id="${id}"] [data-act="${act}"]`)?.focus();
});

el.list.addEventListener("change", (e) => {
  if (e.target.dataset.act !== "audit") return;
  const id = e.target.closest(".row").dataset.id;
  const raw = e.target.value.trim();
  const n = raw === "" ? null : Core.parseAngka(raw);
  if (n !== null && (isNaN(n) || n < 0)) {
    toast("Stok audit harus angka 0 atau lebih.");
    e.target.value = items.find((i) => i.id === id)?.stokAudit ?? "";
    return;
  }
  setAudit(id, n);
});

el.list.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset.act === "audit") e.target.blur();
});

let searchTimer;
el.q.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { shown = PAGE; render(); }, 120);
});
for (const s of [el.lokasi, el.kategori, el.status, el.audit]) s.addEventListener("change", () => { shown = PAGE; render(); });
el.more.addEventListener("click", () => { shown += PAGE; render(); });
el.filterToggle.addEventListener("click", () => {
  const open = el.filters.classList.toggle("open");
  el.filterToggle.setAttribute("aria-expanded", open);
});
$("#btn-reset-filter").addEventListener("click", resetFilters);

function resetFilters() {
  el.q.value = "";
  for (const s of [el.lokasi, el.kategori, el.status, el.audit]) s.value = "";
  shown = PAGE;
  render();
}

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !e.target.closest("input, textarea, select") && !document.querySelector("dialog[open]")) {
    e.preventDefault();
    el.q.focus();
  }
});

// ---------- Item form ----------

const F = (name) => el.form.elements[name];
F("status").replaceChildren(...Core.STATUS_BARANG.map((s) => new Option(s, s)));

function openItem(item, prefill) {
  editingId = item ? item.id : null;
  const data = item || { lokasi: el.lokasi.value || Core.LOKASI[0], status: "Baru", ...prefill };
  $("#item-title").textContent = item ? "Edit barang" : "Barang baru";
  for (const name of ["nama", "kode", "barcode", "lokasi", "kategori", "tanggalMasuk", "catatan"]) F(name).value = data[name] ?? "";
  F("status").value = data.status || "Baru";
  for (const name of ["hargaBeli", "hargaJual", "stokSistem", "stokAudit"]) {
    const v = data[name];
    F(name).value = v === null || v === undefined || (v === 0 && name !== "stokAudit" && !item) ? "" : v;
  }
  F("perluDicek").checked = !!data.perluDicek;
  $("#btn-delete").hidden = !item;
  $("#btn-label-one").hidden = !item;
  $("#item-meta").textContent = item ? `Terakhir diubah ${formatWaktu(item.diubah)}` : "Bila kode dikosongkan, kode dibuat dari kategori dan nama barang.";
  clearErrors();
  previewKode();
  el.dlgItem.showModal();
  if (!item) F("nama").focus();
}

function clearErrors() {
  for (const e of el.form.querySelectorAll("[data-err]")) e.textContent = "";
  for (const i of el.form.querySelectorAll("[aria-invalid]")) i.removeAttribute("aria-invalid");
}

function readForm() {
  const num = (name) => {
    const raw = F(name).value.trim();
    return raw === "" ? null : Core.parseAngka(raw);
  };
  return {
    nama: F("nama").value.trim(),
    kode: F("kode").value.trim(),
    barcode: F("barcode").value.trim(),
    lokasi: F("lokasi").value.trim(),
    kategori: F("kategori").value.trim(),
    tanggalMasuk: F("tanggalMasuk").value,
    status: F("status").value,
    hargaBeli: num("hargaBeli"),
    hargaJual: num("hargaJual"),
    stokSistem: num("stokSistem"),
    stokAudit: num("stokAudit"),
    catatan: F("catatan").value.trim(),
    perluDicek: F("perluDicek").checked,
  };
}

el.form.addEventListener("submit", (e) => {
  e.preventDefault();
  clearErrors();
  const fields = readForm();
  const errors = Core.validasi(fields);
  const others = items.filter((i) => i.id !== editingId);
  if (fields.kode && others.some((i) => i.kode.toLowerCase() === fields.kode.toLowerCase())) {
    errors.kode = "Kode ini sudah dipakai barang lain.";
  }
  if (Object.keys(errors).length) {
    for (const [name, msg] of Object.entries(errors)) {
      const slot = el.form.querySelector(`[data-err="${name}"]`);
      if (slot) slot.textContent = msg;
      F(name)?.setAttribute("aria-invalid", "true");
    }
    el.form.querySelector("[aria-invalid]")?.focus();
    return;
  }
  for (const k of ["hargaBeli", "hargaJual", "stokSistem"]) if (fields[k] === null) fields[k] = 0;
  if (!fields.kategori) fields.kategori = Core.kategoriDari(fields.nama);
  const dup = fields.barcode && others.find((i) => i.barcode && i.barcode.toLowerCase() === fields.barcode.toLowerCase());

  let saved;
  if (editingId) {
    if (!fields.kode) fields.kode = Core.kodeBaru(fields, items);
    saved = update(editingId, fields);
    replaceRow(saved);
  } else {
    saved = index(Core.barangBaru({ ...fields, kode: fields.kode || undefined }, items));
    items.unshift(saved);
    save();
    render();
  }
  refreshOptions();
  el.dlgItem.close();
  toast(dup ? `Tersimpan. Barcode yang sama juga dipakai ${dup.nama}.` : `${saved.nama} tersimpan.`);
});

$("#btn-delete").addEventListener("click", async () => {
  const item = items.find((i) => i.id === editingId);
  if (!item) return;
  if (!(await confirmBox("Hapus barang?", `${item.nama} (${item.kode}) akan dihapus dari daftar.`, "Hapus"))) return;
  const at = items.indexOf(item);
  items.splice(at, 1);
  save();
  el.dlgItem.close();
  render();
  toast(`${item.nama} dihapus.`, "Batalkan", () => {
    items.splice(at, 0, item);
    save();
    render();
  });
});

// Show the code a new item would get while its name and category are typed.
function previewKode() {
  const kode = F("kode");
  if (!kode) return;
  const others = items.filter((i) => i.id !== editingId);
  const nama = F("nama").value.trim();
  kode.placeholder = nama ? `Otomatis: ${Core.kodeBaru({ nama, kategori: F("kategori").value.trim() }, others)}` : "Otomatis bila kosong";
}
el.form.addEventListener("input", (e) => { if (e.target.name === "nama" || e.target.name === "kategori") previewKode(); });

$("#btn-label-one").addEventListener("click", () => {
  const item = items.find((i) => i.id === editingId);
  if (item) openPrint(item);
});

// ---------- Print one item: 1 label or many copies ----------

let printing = null;
const QTY_MAX = 500;
function printQty() {
  const n = Math.round(Number($("#print-qty").value));
  return Number.isFinite(n) ? Math.min(QTY_MAX, Math.max(1, n)) : 1;
}
function setPrintQty(n) {
  $("#print-qty").value = Math.min(QTY_MAX, Math.max(1, n));
  $("#btn-print-many").textContent = `Cetak ${printQty()} label`;
}
function openPrint(item) {
  printing = item;
  $("#print-item").textContent = `${item.kode} - ${item.nama}`;
  setPrintQty(Number(printPrefs().jumlah) || 10);
  el.dlgPrint.showModal();
}
async function printCopies(n) {
  const item = printing;
  if (!item) return;
  el.dlgPrint.close();
  await printThermal(Array.from({ length: n }, () => item));
}
$("#btn-print-one").addEventListener("click", () => printCopies(1));
$("#btn-print-many").addEventListener("click", () => {
  const n = printQty();
  savePrintPrefs({ jumlah: n });
  printCopies(n);
});
$("#print-minus").addEventListener("click", () => setPrintQty(printQty() - 1));
$("#print-plus").addEventListener("click", () => setPrintQty(printQty() + 1));
$("#print-qty").addEventListener("input", () => { $("#btn-print-many").textContent = `Cetak ${printQty()} label`; });
$("#print-qty").addEventListener("change", () => setPrintQty(printQty()));
$("#print-presets").addEventListener("click", (e) => {
  const b = e.target.closest("[data-qty]");
  if (b) setPrintQty(Number(b.dataset.qty));
});

$("#btn-scan-field").addEventListener("click", () => openScanner("field"));
$("#btn-add").addEventListener("click", () => openItem(null));
$("#btn-add-top").addEventListener("click", () => openItem(null));

for (const d of document.querySelectorAll("dialog")) {
  d.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) d.close();
    else if (e.target === d) d.close(); // backdrop click
  });
}

// ---------- Confirm & toast ----------

function confirmBox(title, text, okLabel) {
  $("#confirm-title").textContent = title;
  $("#confirm-text").textContent = text;
  const ok = $("#btn-confirm-ok");
  ok.textContent = okLabel || "Ya";
  el.dlgConfirm.showModal();
  return new Promise((resolve) => {
    const done = (value) => { ok.removeEventListener("click", onOk); el.dlgConfirm.removeEventListener("close", onClose); resolve(value); };
    const onOk = () => { done(true); el.dlgConfirm.close(); };
    const onClose = () => done(false);
    ok.addEventListener("click", onOk);
    el.dlgConfirm.addEventListener("close", onClose);
  });
}

let toastTimer;
function toast(text, actionLabel, action) {
  clearTimeout(toastTimer);
  el.toastText.textContent = text;
  el.toastAction.hidden = !actionLabel;
  el.toastAction.textContent = actionLabel || "";
  el.toastAction.onclick = action ? () => { action(); el.toast.hidden = true; } : null;
  el.toast.hidden = false;
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, actionLabel ? 7000 : 3500);
}

// ---------- Excel ----------

function tanggalFile() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function sheetBarang(list) {
  const headers = Core.KOLOM.map(([, h]) => h);
  const ws = XLSX.utils.json_to_sheet(list.map(Core.keBaris), { header: headers });
  ws["!cols"] = headers.map((h) => ({ wch: h === "Nama Barang" ? 44 : h === "Catatan" ? 36 : Math.max(10, h.length + 2) }));
  ws["!autofilter"] = { ref: ws["!ref"] };
  return ws;
}

function sheetRingkasan(list) {
  const rows = [...new Set(list.map((i) => i.lokasi))].map((lokasi) => {
    const r = Core.ringkasan(list.filter((i) => i.lokasi === lokasi));
    return { "Lokasi": lokasi, "Jumlah Barang": r.total, "Sudah Dihitung": r.diaudit, "Cocok": r.cocok, "Selisih": r.selisih, "Nilai Selisih": r.nilaiSelisih, "Perlu Dicek": r.perluDicek };
  });
  const t = Core.ringkasan(list);
  rows.push({ "Lokasi": "TOTAL", "Jumlah Barang": t.total, "Sudah Dihitung": t.diaudit, "Cocok": t.cocok, "Selisih": t.selisih, "Nilai Selisih": t.nilaiSelisih, "Perlu Dicek": t.perluDicek });
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [{ wch: 16 }, { wch: 14 }, { wch: 15 }, { wch: 8 }, { wch: 8 }, { wch: 14 }, { wch: 12 }];
  return ws;
}

function exportExcel(list, name, withSummary) {
  if (!list.length) { toast("Tidak ada barang untuk di-export."); return; }
  try {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheetBarang(list), "Barang");
    if (withSummary) XLSX.utils.book_append_sheet(wb, sheetRingkasan(list), "Ringkasan");
    XLSX.writeFile(wb, `stok-opname-${name}-${tanggalFile()}.xlsx`, { compression: true });
    localStorage.setItem(EXPORT_KEY, new Date().toISOString());
    renderSaveState();
    renderDataDialog();
    toast(`${list.length} barang di-export ke Excel.`);
  } catch (err) {
    console.error("Export gagal", err);
    toast("Export gagal dibuat. Coba lagi; bila tetap gagal, coba dari browser lain.");
  }
}

function renderDataDialog() {
  const sel = items.filter((i) => Core.statusAudit(i) === "selisih").length;
  const f = filtered().length;
  $("#exp-all-n").textContent = `${items.length} barang`;
  $("#exp-filter-n").textContent = `${f} barang`;
  $("#exp-selisih-n").textContent = `${sel} barang`;
  $("#lbl-filter-n").textContent = `${f} label`;
  $("#lbl-thermal-n").textContent = `${f} label`;
  renderPrintSettings();
  const size = new Blob([localStorage.getItem(STORE_KEY) || ""]).size;
  const last = lastExport();
  $("#storage-info").textContent =
    `${items.length} barang tersimpan di browser perangkat ini (${Math.ceil(size / 1024)} KB). ` +
    (last ? `Export terakhir: ${formatWaktu(last)}. ` : "Belum pernah di-export. ") +
    "Data tidak otomatis pindah ke perangkat lain: export di sini lalu import di perangkat lain. Menghapus data browser juga menghapus data ini, jadi export secara rutin.";
}

$("#btn-data").addEventListener("click", () => { renderDataDialog(); el.dlgData.showModal(); });
$("#btn-export-all").addEventListener("click", () => exportExcel(items, "semua", true));
$("#btn-export-filter").addEventListener("click", () => exportExcel(filtered(), "filter", true));
$("#btn-export-selisih").addEventListener("click", () =>
  exportExcel(items.filter((i) => Core.statusAudit(i) === "selisih"), "selisih", true));

$("#btn-template").addEventListener("click", () => {
  const headers = Core.KOLOM.filter(([k]) => !["selisih", "nilaiSelisih", "diubah"].includes(k)).map(([, h]) => h);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers]);
  ws["!cols"] = headers.map((h) => ({ wch: h === "Nama Barang" ? 44 : Math.max(12, h.length + 2) }));
  XLSX.utils.book_append_sheet(wb, ws, "Barang");
  const help = XLSX.utils.aoa_to_sheet([
    ["Petunjuk import"],
    ["Wajib diisi: Nama Barang dan Lokasi. Kolom lain boleh kosong."],
    ["Kode kosong: kode dibuat otomatis dari kategori dan nama barang (contoh EVP-INN-001)."],
    ["Kode atau Barcode yang sudah ada: barang itu diperbarui dengan isi baris ini."],
    ["Stok Audit kosong berarti belum dihitung."],
    ["Status Barang: " + Core.STATUS_BARANG.join(", ")],
    ["Tanggal Masuk: format 31/12/2026 atau 2026-12-31."],
    ["Harga boleh ditulis 450000 atau Rp 450.000."],
  ]);
  help["!cols"] = [{ wch: 80 }];
  XLSX.utils.book_append_sheet(wb, help, "Petunjuk");
  XLSX.writeFile(wb, "template-import-stok-opname.xlsx");
});

$("#file-import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    const names = [...wb.SheetNames].sort((a, b) => (b.toLowerCase() === "barang") - (a.toLowerCase() === "barang"));
    let table = null;
    for (const name of names) {
      table = Core.barisDariTabel(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: true }));
      if (table) break;
    }
    if (!table) {
      toast("Kolom \"Nama Barang\" tidak ditemukan di file ini. Pakai template dari tombol Download template.");
      return;
    }
    pendingImport = Core.rencanaImpor(table.rows, items, table.barisHeader);
    showImportPreview(file.name);
  } catch (err) {
    console.error("Import gagal dibaca", err);
    toast("File tidak bisa dibaca sebagai Excel. Pastikan formatnya .xlsx, .xls atau .csv.");
  }
});

const LABEL = Object.fromEntries(Core.KOLOM);

function showImportPreview(fileName) {
  const plan = pendingImport;
  const body = $("#import-body");
  body.replaceChildren();
  const intro = document.createElement("p");
  intro.className = "hint";
  intro.textContent = `File: ${fileName}`;
  const stats = document.createElement("div");
  stats.className = "import-stats";
  for (const [n, label] of [[plan.baru.length, "barang baru"], [plan.ubah.length, "barang diperbarui"], [plan.sama, "tidak berubah"]]) {
    const d = document.createElement("div");
    const s = document.createElement("strong");
    s.textContent = n;
    d.append(s, label);
    stats.append(d);
  }
  body.append(intro, stats);

  if (plan.error.length) {
    body.append(heading(`${plan.error.length} baris dilewati karena ada masalah`));
    body.append(listOf(plan.error.slice(0, 50).map((e) => `Baris ${e.baris}${e.nama ? ` (${e.nama})` : ""}: ${e.pesan}`), "import-err"));
  }
  if (plan.ubah.length) {
    body.append(heading("Diperbarui"));
    body.append(listOf(plan.ubah.slice(0, 50).map((u) => {
      const changes = Core.KOLOM
        .filter(([k]) => !["selisih", "nilaiSelisih", "diubah"].includes(k))
        .filter(([k]) => String(u.sebelum[k] ?? "") !== String(u.sesudah[k] ?? ""))
        .map(([k]) => `${LABEL[k]}: ${tampil(u.sebelum[k])} → ${tampil(u.sesudah[k])}`);
      return [`${u.sesudah.nama} (${u.sebelum.kode})`, changes.join(" · ")];
    })));
  }
  if (plan.baru.length) {
    body.append(heading("Barang baru"));
    body.append(listOf(plan.baru.slice(0, 50).map((i) => [`${i.nama}`, `${i.kode} · ${i.lokasi} · stok ${i.stokSistem}`])));
  }
  if (plan.ubah.length > 50 || plan.baru.length > 50) {
    const more = document.createElement("p");
    more.className = "hint";
    more.textContent = "Hanya 50 baris pertama per bagian yang ditampilkan.";
    body.append(more);
  }
  const apply = $("#btn-import-apply");
  apply.disabled = !plan.baru.length && !plan.ubah.length;
  apply.textContent = apply.disabled ? "Tidak ada perubahan" : `Simpan ${plan.baru.length + plan.ubah.length} perubahan`;
  el.dlgData.close();
  el.dlgImport.showModal();
}

function tampil(v) {
  if (v === null || v === undefined || v === "") return "kosong";
  if (v === true) return "Ya";
  if (v === false) return "Tidak";
  return String(v);
}

function heading(text) {
  const h = document.createElement("h3");
  h.textContent = text;
  return h;
}

function listOf(entries, cls) {
  const ul = document.createElement("ul");
  ul.className = "import-list" + (cls ? " " + cls : "");
  for (const entry of entries) {
    const li = document.createElement("li");
    if (Array.isArray(entry)) {
      li.append(entry[0]);
      if (entry[1]) li.append(document.createElement("br"), span(entry[1], "chg"));
    } else li.textContent = entry;
    ul.append(li);
  }
  return ul;
}

$("#btn-import-apply").addEventListener("click", () => {
  if (!pendingImport) return;
  const before = items;
  const n = pendingImport.baru.length + pendingImport.ubah.length;
  items = Core.terapkanImpor(items, pendingImport).map(index);
  pendingImport = null;
  if (!save()) { items = before; return; }
  refreshOptions();
  render();
  el.dlgImport.close();
  toast(`${n} perubahan dari Excel disimpan.`, "Batalkan", () => { items = before; save(); refreshOptions(); render(); });
});

$("#btn-apply-audit").addEventListener("click", async () => {
  const counted = items.filter((i) => i.stokAudit !== null);
  if (!counted.length) { toast("Belum ada barang yang dihitung."); return; }
  const ok = await confirmBox("Jadikan stok audit sebagai sisa stok?",
    `Sisa stok ${counted.length} barang akan diganti dengan hasil hitung fisik, lalu kolom stok audit dikosongkan untuk periode berikutnya. Sebaiknya export laporan dulu.`, "Terapkan");
  if (!ok) return;
  const before = items;
  const stamp = new Date().toISOString();
  items = items.map((i) => i.stokAudit === null ? i : index({ ...i, stokSistem: i.stokAudit, stokAudit: null, diubah: stamp }));
  save();
  render();
  el.dlgData.close();
  toast(`Sisa stok ${counted.length} barang diperbarui.`, "Batalkan", () => { items = before; save(); render(); });
});

$("#btn-clear-audit").addEventListener("click", async () => {
  const counted = items.filter((i) => i.stokAudit !== null);
  if (!counted.length) { toast("Stok audit sudah kosong semua."); return; }
  const ok = await confirmBox("Kosongkan semua stok audit?", `Hasil hitung ${counted.length} barang akan dihapus. Sisa stok tidak berubah.`, "Kosongkan");
  if (!ok) return;
  const before = items;
  items = items.map((i) => i.stokAudit === null ? i : index({ ...i, stokAudit: null }));
  save();
  render();
  el.dlgData.close();
  toast("Stok audit dikosongkan.", "Batalkan", () => { items = before; save(); render(); });
});

// ---------- QR labels ----------

function printLabels(list) {
  if (!list.length) { toast("Tidak ada barang untuk dibuatkan label."); return; }
  const area = $("#print-area");
  area.replaceChildren(...list.map((item) => {
    const qr = qrcode(0, "M");
    qr.addData(item.kode);
    qr.make();
    const label = document.createElement("div");
    label.className = "label";
    label.innerHTML = qr.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
    const text = document.createElement("div");
    text.append(span(item.kode, "code"), document.createElement("br"));
    const name = document.createElement("strong");
    name.textContent = item.nama;
    text.append(name, document.createTextNode(item.lokasi));
    label.append(text);
    return label;
  }));
  startPrint("sheet");
}

// Thermal printer labels: one 80 x 50 mm label per page (Xprinter XP-420B).
async function printThermal(list) {
  if (!list.length) { toast("Tidak ada barang untuk dibuatkan label."); return; }
  const sama = list.every((i) => i === list[0]);
  if (list.length > 50 && !(await confirmBox(`Cetak ${list.length} label?`, sama
    ? `Label ${list[0].kode} akan dicetak ${list.length} kali.`
    : "Semua label ini akan dikirim ke printer. Persempit dulu dengan pencarian atau filter bila tidak semuanya perlu.", "Cetak"))) return;
  if (printMode() === "bt") { await printBluetooth(list); return; }
  const area = $("#print-area");
  area.replaceChildren(...list.map((item) => {
    const label = document.createElement("div");
    label.className = "tlabel";
    const name = document.createElement("div");
    const len = (item.nama || "").length;
    name.className = "t-nama" + (len > 160 ? " sangat-panjang" : len > 80 ? " panjang" : "");
    name.textContent = item.nama;
    const kiri = document.createElement("div");
    kiri.className = "t-kiri";
    kiri.append(span(item.kode, "t-kode" + ((item.kode || "").length > 8 ? " panjang" : "")), span(`Lokasi: ${item.lokasi || "-"}`, "t-lokasi"));
    const bars = barcodeImg(item.kode);
    if (bars) kiri.append(bars);
    const qr = document.createElement("div");
    qr.className = "t-qr"; // left empty: room for a QR code later
    const atas = document.createElement("div");
    atas.className = "t-atas";
    atas.append(kiri, qr);
    label.append(atas, name);
    return label;
  }));
  startPrint("thermal");
}

// Code 128 of the item code; 0.25 mm per module, like the Bluetooth print.
function barcodeImg(kode) {
  let svg;
  try { svg = kode ? Core.code128Svg(kode, 30) : ""; } catch { return null; }
  if (!svg) return null;
  const img = document.createElement("img");
  img.className = "t-barcode";
  img.alt = "";
  img.src = "data:image/svg+xml," + encodeURIComponent(svg);
  img.style.width = Math.min(51, Core.code128Lebar(kode) * 0.25) + "mm";
  return img;
}

function startPrint(mode) {
  $("#print-area").className = `print-area ${mode}`;
  $("#page-style").textContent = mode === "thermal"
    ? "@page { size: 80mm 50mm; margin: 0; }"
    : "@page { size: auto; margin: 8mm; }";
  for (const d of document.querySelectorAll("dialog[open]")) d.close();
  setTimeout(() => window.print(), 50);
}

$("#btn-label-filter").addEventListener("click", () => printLabels(filtered()));
$("#btn-thermal-filter").addEventListener("click", () => printThermal(filtered()));

// ---------- Bluetooth label printer (Web Bluetooth, Chrome on Android) ----------
// Sends TSPL commands straight to the printer, so no print dialog is shown.
// Common BLE "serial" services used by thermal printers; the first writable characteristic is used.
const BT_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
];
const PRINT_KEY = "stokopname.print";
const bt = { device: null, char: null, chunk: 100, busy: false };
const btSupported = () => !!(navigator.bluetooth && window.isSecureContext);

function printPrefs() {
  try { return JSON.parse(localStorage.getItem(PRINT_KEY)) || {}; } catch { return {}; }
}
function savePrintPrefs(p) { localStorage.setItem(PRINT_KEY, JSON.stringify({ ...printPrefs(), ...p })); }
function printMode() {
  const m = printPrefs().mode;
  if (!btSupported()) return "dialog";
  return m === "dialog" ? "dialog" : "bt";
}

function btStatusText() {
  if (!btSupported()) return "Browser ini tidak bisa mencetak lewat Bluetooth. Buka aplikasi ini di Chrome pada HP Android.";
  if (bt.char) return `Tersambung ke ${bt.device.name || "printer"}. Label langsung tercetak saat tombol cetak ditekan.`;
  if (bt.device) return `${bt.device.name || "Printer"} terputus. Akan disambungkan lagi saat mencetak.`;
  return "Belum tersambung. Nyalakan printer, lalu tekan Sambungkan dan pilih printer Xprinter di daftar.";
}

function renderPrintSettings() {
  const mode = printMode();
  $("#print-mode").value = mode;
  $("#print-mode").disabled = !btSupported();
  $("#bt-box").hidden = mode !== "bt";
  $("#dialog-hint").hidden = mode !== "dialog";
  $("#bt-status").textContent = btStatusText();
  $("#bt-rotate").checked = !!printPrefs().putar;
  $("#bt-gap").value = btGap();
  const stiker2 = btKertas() === "stiker2";
  $("#bt-paper").value = btKertas();
  const bawah = stiker2 && btBagian() === "bawah";
  $("#bt-slot").hidden = !stiker2;
  $("#bt-slot").textContent = bawah
    ? "Label berikutnya tercetak di bagian BAWAH stiker yang sedang berjalan."
    : "Label berikutnya tercetak di bagian ATAS stiker baru.";
  $("#btn-bt-skip").hidden = !bawah;
  $("#bt-gap-hint").textContent = stiker2
    ? "Naikkan sedikit bila lama-kelamaan label bergeser ke bawah, turunkan bila bergeser ke atas."
    : "Ukur celah kosong di antara dua label. Printer memakai celah ini untuk berhenti tepat di awal label berikutnya.";
}

async function btFindWritable(server) {
  for (const uuid of BT_SERVICES) {
    let service;
    try { service = await server.getPrimaryService(uuid); } catch { continue; }
    for (const c of await service.getCharacteristics()) {
      if (c.properties.write || c.properties.writeWithoutResponse) return c;
    }
  }
  return null;
}

async function btConnect(pick) {
  if (!bt.device || pick) {
    bt.device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
    bt.device.addEventListener("gattserverdisconnected", () => { bt.char = null; renderPrintSettings(); });
    savePrintPrefs({ nama: bt.device.name || "" });
  }
  if (!bt.char) {
    const server = await bt.device.gatt.connect();
    bt.char = await btFindWritable(server);
    if (!bt.char) {
      bt.device.gatt.disconnect();
      bt.device = null;
      throw new Error("NO_CHAR");
    }
  }
  renderPrintSettings();
}

async function btWrite(text) {
  const bytes = new TextEncoder().encode(text);
  const c = bt.char;
  for (let i = 0; i < bytes.length;) {
    const part = bytes.slice(i, i + bt.chunk);
    try {
      if (c.properties.write) await c.writeValueWithResponse(part);
      else { await c.writeValueWithoutResponse(part); await new Promise((r) => setTimeout(r, 20)); }
      i += part.length;
    } catch (err) {
      if (bt.chunk > 20) { bt.chunk = 20; continue; } // printer accepts only small packets
      throw err;
    }
  }
}

function btErrorText(err) {
  if (err && err.name === "NotFoundError") return "Tidak ada printer yang dipilih.";
  if (err && err.message === "NO_CHAR") return "Perangkat itu tidak bisa menerima perintah cetak. Pastikan yang dipilih adalah printer Xprinter.";
  return "Gagal mengirim ke printer. Pastikan printer menyala, Bluetooth HP aktif, dan jaraknya dekat, lalu coba lagi.";
}

// Where the next label lands on the 80 x 100 mm sticker: "atas" (top) or "bawah" (bottom).
function btBagian() { return printPrefs().bagian === "bawah" ? "bawah" : "atas"; }
function btGap() {
  const g = Number(printPrefs().gap);
  return Number.isFinite(g) && g >= 0 && g <= 10 ? g : 2;
}
// Paper type: "label" = separate 80 x 50 mm labels with a gap (default), "stiker2" = 80 x 100 mm sticker holding 2 labels.
function btKertas() { return printPrefs().kertas === "stiker2" ? "stiker2" : "label"; }
function btOpsi() { return { kertas: btKertas(), putar: !!printPrefs().putar, gap: btGap(), bagian: btBagian() }; }
function btMaju() { if (btKertas() === "stiker2") savePrintPrefs({ bagian: btBagian() === "atas" ? "bawah" : "atas" }); }

async function printBluetooth(list) {
  if (bt.busy) { toast("Masih mencetak. Tunggu sebentar."); return; }
  bt.busy = true;
  let done = 0;
  try {
    await btConnect(false);
    for (const item of list) {
      await btWrite(Core.tsplLabel(item, btOpsi()));
      btMaju();
      done++;
      if (list.length > 1) toast(`Mencetak ${done} dari ${list.length} label...`);
    }
    toast((list.length === 1 ? `Label ${list[0].kode} dikirim ke printer.` : `${done} label dikirim ke printer.`) +
      (btKertas() === "stiker2" && btBagian() === "bawah" ? " Label berikutnya di bagian bawah stiker ini." : ""));
  } catch (err) {
    console.error("Cetak Bluetooth gagal", err);
    bt.char = null;
    toast((done ? `${done} dari ${list.length} label tercetak. ` : "") + btErrorText(err));
  } finally {
    bt.busy = false;
    renderPrintSettings();
  }
}

$("#print-mode").addEventListener("change", (e) => { savePrintPrefs({ mode: e.target.value }); renderPrintSettings(); });
$("#bt-rotate").addEventListener("change", (e) => savePrintPrefs({ putar: e.target.checked }));
$("#bt-paper").addEventListener("change", (e) => { savePrintPrefs({ kertas: e.target.value, bagian: "atas" }); renderPrintSettings(); });
$("#bt-gap").addEventListener("change", (e) => {
  const g = Number(String(e.target.value).replace(",", "."));
  if (Number.isFinite(g) && g >= 0 && g <= 10) savePrintPrefs({ gap: g });
  renderPrintSettings();
});
$("#btn-bt-skip").addEventListener("click", async () => {
  if (bt.busy) return;
  bt.busy = true;
  try {
    await btConnect(false);
    await btWrite(Core.tsplLewati({ putar: !!printPrefs().putar, gap: btGap() }));
    savePrintPrefs({ bagian: "atas" });
    toast("Sisa stiker dilewati. Label berikutnya di stiker baru.");
  } catch (err) {
    console.error("Lewati stiker gagal", err);
    bt.char = null;
    toast(btErrorText(err));
  } finally {
    bt.busy = false;
    renderPrintSettings();
  }
});
$("#btn-bt-connect").addEventListener("click", async () => {
  try { bt.char = null; await btConnect(true); toast(`Tersambung ke ${bt.device.name || "printer"}.`); }
  catch (err) { console.error("Sambung printer gagal", err); toast(btErrorText(err)); renderPrintSettings(); }
});
$("#btn-bt-test").addEventListener("click", () => printBluetooth([{ kode: "TES-001", nama: "TES CETAK LABEL STOK OPNAME 80 X 50 MM", lokasi: "Rak 1" }]));

// ---------- Scanner ----------

let scanner = null;
let scanPurpose = "find";
let lastCode = "";
let lastCodeAt = 0;

function scanMsg(text, kind) {
  const m = $("#scan-msg");
  m.textContent = text;
  m.className = "scan-msg" + (kind ? " " + kind : "");
}

async function openScanner(purpose) {
  scanPurpose = purpose;
  $("#scan-count-wrap").hidden = purpose === "field";
  $("#scan-code").value = "";
  if (purpose !== "field") for (const d of document.querySelectorAll("dialog[open]")) d.close();
  el.dlgScan.showModal();
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    scanMsg("Kamera hanya bisa dipakai bila aplikasi dibuka lewat alamat https. Ketik kode di bawah.", "bad");
    return;
  }
  scanMsg("Menyalakan kamera…");
  try {
    scanner = new Html5Qrcode("scanner", { verbose: false, experimentalFeatures: { useBarCodeDetectorIfSupported: true } });
    await scanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: (w, h) => ({ width: Math.floor(Math.min(w, 420) * 0.85), height: Math.floor(Math.min(h, 300) * 0.6) }) },
      onScan,
      () => {},
    );
    scanMsg("Arahkan kamera ke barcode atau QR.");
  } catch (err) {
    console.error("Kamera gagal dinyalakan", err);
    scanner = null;
    scanMsg("Kamera tidak bisa dibuka. Izinkan akses kamera di browser, atau ketik kode di bawah.", "bad");
  }
}

async function stopScanner() {
  if (!scanner) return;
  const s = scanner;
  scanner = null;
  try {
    if (s.isScanning) await s.stop();
    s.clear();
  } catch (err) {
    console.error("Kamera gagal dimatikan", err);
  }
}

el.dlgScan.addEventListener("close", stopScanner);

function onScan(code) {
  const now = Date.now();
  if (code === lastCode && now - lastCodeAt < 1500) return;
  lastCode = code;
  lastCodeAt = now;
  if (navigator.vibrate) navigator.vibrate(60);
  handleCode(code.trim());
}

function handleCode(code) {
  if (!code) return;
  if (scanPurpose === "field") {
    F("barcode").value = code;
    el.dlgScan.close();
    toast(`Barcode ${code} dimasukkan.`);
    return;
  }
  const item = Core.cariKode(items, code);
  if (item && $("#scan-count").checked) {
    const next = setAudit(item.id, (item.stokAudit ?? 0) + 1);
    scanMsg(`+1 ${next.nama}: stok audit sekarang ${next.stokAudit} (sisa stok ${next.stokSistem})`, "ok");
    return;
  }
  if (item) {
    el.dlgScan.close();
    openItem(item);
    return;
  }
  const msg = $("#scan-msg");
  msg.className = "scan-msg bad";
  msg.textContent = `Kode ${code} belum terdaftar. `;
  msg.append(button("Tambah barang baru dengan kode ini", "btn btn-link", () => {
    el.dlgScan.close();
    openItem(null, { barcode: code });
  }));
}

$("#btn-scan").addEventListener("click", () => openScanner("find"));
$("#scan-manual").addEventListener("submit", (e) => {
  e.preventDefault();
  handleCode($("#scan-code").value.trim());
});

// ---------- Start ----------

load();
refreshOptions();
render();
renderSaveState();

if (navigator.storage?.persist) {
  navigator.storage.persist().catch((err) => console.error("Permintaan penyimpanan permanen gagal", err));
}
if ("serviceWorker" in navigator && window.isSecureContext) {
  // When a new version is installed, reload once so the phone shows it right away.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return;
    if (document.querySelector("dialog[open]")) { // don't lose a form that is being filled in
      toast("Versi baru aplikasi siap.", "Muat ulang", () => location.reload());
      return;
    }
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  }).catch((err) => console.error("Service worker gagal didaftarkan", err));
}
