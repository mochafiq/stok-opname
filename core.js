// Pure logic shared by the browser app and the Node tests: no DOM, no storage.
(function (root, factory) {
  const core = factory();
  if (typeof module === "object" && module.exports) module.exports = core;
  else root.Core = core;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const LOKASI = ["Lemari Kaca", "Lemari Besi", "Rak 1", "Rak 2", "Rak 3", "Rak 4"];
  const LOKASI_PREFIX = {
    "Lemari Kaca": "LK", "Lemari Besi": "LB",
    "Rak 1": "R1", "Rak 2": "R2", "Rak 3": "R3", "Rak 4": "R4",
  };
  const STATUS_BARANG = ["Baru", "Bekas", "Rusak", "Tidak Aktif"];

  // Order matters: the first matching rule wins ("MOTOR FAN" before "FAN"-like words).
  const KATEGORI_RULES = [
    ["Evaporator", /\bEVAP/],
    ["Kondensor", /\b(KONDENSOR|CONDENSOR)\b/],
    ["Kompresor", /\b(KOMP?R?ESS?OR|COMP?R?ESS?OR|KOMPESSOR|COMRESSOR)\b/],
    ["Magnetic Clutch (MGC)", /\bMGC\b/],
    ["Selang", /\b(SELANG|KARET SELANG)\b/],
    ["Filter & Dryer", /\b(FILTER|DRYER|DRIER)\b/],
    ["Expansi & Klep", /\b(EXPANSI|KLEP)\b/],
    ["Motor Blower & Fan", /\b(BLOWER|MOTOR FAN|DINAMO|EXTRAFAN)\b/],
    ["Motor Servo", /\b(SERVO|BLEND ACTUATOR)\b/],
    ["Kelistrikan", /\b(RELAY|THERMISTOR|TERMISTOR|THERMOSTAT|RESISTOR|FUSE|SKRING|KABEL|SWITCH|LPS|AMPLI)\b/],
    ["Oli, Freon & Cairan", /\b(OLI|FREON|PAG|CLEANER|COOLANT|FLUID|FLUSH|SPRAY|CAIRAN|FOGGING|FOAMING|DISINFEKTAN|CONDITIONER|STP|ANTI RAT|PENERATING|OBAT)\b/],
    ["Seal & Fitting", /\b(SEAL|ORING|PITING|MANGKOK|NEPEL|JOIN|TUTUP|PENTIL|BEARING|SAMBUNGAN)\b/],
    ["Alat & Mesin", /\b(MESIN|IMPACK|IMPACT|MANIFOLD|TOOL|TOOLBOX|KUNCI|CAMERA|CEK|SEMPROTAN|GUN|COUPLER|KOPLER|BORESCOPE|METERAN|ADAPTOR|TRAKEL|GENERATOR|INDESCOPY|SCREN)\b/],
  ];

  function kategoriDari(nama) {
    const upper = String(nama || "").toUpperCase();
    for (const [kategori, pattern] of KATEGORI_RULES) if (pattern.test(upper)) return kategori;
    return "Lainnya";
  }

  function statusDari(nama) {
    const upper = String(nama || "").toUpperCase();
    if (/\bBEKAS\b/.test(upper)) return "Bekas";
    if (/\(RUSAK\)|\bBAUT RUSAK\b/.test(upper)) return "Rusak";
    return "Baru";
  }

  function newId() {
    return "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // ---------- Numbers, dates ----------

  // Accepts 450000, "450000", "Rp 450.000", "450.000,50", "1,250" (Excel-ish). Empty -> null.
  function parseAngka(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    let s = String(value).trim().replace(/^rp\.?\s*/i, "").replace(/\s/g, "");
    if (s === "" || s === "-") return null;
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^-?\d+,\d+$/.test(s)) s = s.replace(",", ".");
    else if (/^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function pad2(n) { return String(n).padStart(2, "0"); }

  // Returns "YYYY-MM-DD", "" for empty, or null when the value cannot be read as a date.
  function parseTanggal(value) {
    if (value === null || value === undefined || value === "") return "";
    if (value instanceof Date && !isNaN(value)) {
      return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
    }
    if (typeof value === "number") {
      // Excel serial date (days since 1899-12-30).
      const d = new Date(Math.round((value - 25569) * 86400000));
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    }
    const s = String(value).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return validTanggal(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    if (m) {
      const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      return validTanggal(year, +m[2], +m[1]);
    }
    return null;
  }

  function validTanggal(y, mo, d) {
    const date = new Date(Date.UTC(y, mo - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
    return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  function formatRupiah(n) {
    if (n === null || n === undefined || n === "" || isNaN(n)) return "-";
    const sign = n < 0 ? "-" : "";
    return sign + "Rp " + Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  // ---------- Audit ----------

  function selisih(item) {
    if (item.stokAudit === null || item.stokAudit === undefined || item.stokAudit === "") return null;
    return Number(item.stokAudit) - Number(item.stokSistem || 0);
  }

  function statusAudit(item) {
    const s = selisih(item);
    if (s === null) return "belum";
    return s === 0 ? "cocok" : "selisih";
  }

  // Valued at purchase price when known, otherwise at selling price.
  function hargaPokok(item) {
    return item.hargaBeli > 0 ? item.hargaBeli : (item.hargaJual || 0);
  }

  function nilaiSelisih(item) {
    const s = selisih(item);
    return s === null ? null : s * hargaPokok(item);
  }

  function ringkasan(items) {
    const r = { total: items.length, diaudit: 0, cocok: 0, selisih: 0, perluDicek: 0, nilaiSelisih: 0, nilaiStok: 0 };
    for (const item of items) {
      const st = statusAudit(item);
      if (st !== "belum") r.diaudit++;
      if (st === "cocok") r.cocok++;
      if (st === "selisih") { r.selisih++; r.nilaiSelisih += nilaiSelisih(item); }
      if (item.perluDicek) r.perluDicek++;
      r.nilaiStok += (item.stokSistem || 0) * hargaPokok(item);
    }
    return r;
  }

  // ---------- Scan opname session ----------
  // A session counts one location (or all) by scanning labels. Each scan adds to the item's
  // stokAudit and is logged with the previous value, so the last scan can be undone exactly.

  function sesiBaru(opsi, waktu) {
    const o = opsi || {};
    return { id: newId(), lokasi: o.lokasi || "", buta: !!o.buta, mulai: waktu || new Date().toISOString(), log: [] };
  }

  function dalamSesi(sesi, item) {
    return !sesi.lokasi || item.lokasi === sesi.lokasi;
  }

  // Returns { entry, stokAudit } for a scan of `kode`; `item` is null for an unknown code.
  function catatScan(sesi, item, kode, qty, waktu) {
    const n = Math.max(1, Math.round(Number(qty) || 1));
    const prev = item ? (item.stokAudit ?? null) : null;
    const entry = { kode: String(kode), itemId: item ? item.id : null, qty: n, prev, waktu: waktu || new Date().toISOString() };
    sesi.log.push(entry);
    return { entry, stokAudit: item ? (prev ?? 0) + n : null };
  }

  // Changes the quantity of the last scan (a box of 24 scanned once). Returns the new stokAudit.
  function ubahJumlahTerakhir(sesi, qty) {
    const last = sesi.log[sesi.log.length - 1];
    if (!last) return null;
    last.qty = Math.max(1, Math.round(Number(qty) || 1));
    return last.itemId ? (last.prev ?? 0) + last.qty : null;
  }

  // Removes the last scan. Returns { itemId, stokAudit } to restore, or null.
  function batalkanScan(sesi) {
    const last = sesi.log.pop();
    if (!last) return null;
    return { itemId: last.itemId, stokAudit: last.prev, kode: last.kode };
  }

  function ringkasanSesi(items, sesi) {
    const r = { jumlahScan: 0, dihitung: 0, cocok: [], kurang: [], lebih: [], tidakDitemukan: [], salahLokasi: [], tidakDikenal: [],
      nilaiKurang: 0, nilaiLebih: 0, cakupan: 0 };
    const discan = new Set();
    const asing = new Map();
    for (const e of sesi.log) {
      r.jumlahScan += e.qty;
      if (e.itemId) discan.add(e.itemId);
      else asing.set(e.kode, (asing.get(e.kode) || 0) + e.qty);
    }
    r.tidakDikenal = [...asing].map(([kode, qty]) => ({ kode, qty }));
    for (const item of items) {
      const masuk = dalamSesi(sesi, item);
      if (!masuk) {
        if (discan.has(item.id)) r.salahLokasi.push(item);
        continue;
      }
      r.cakupan++;
      const s = selisih(item);
      if (s === null) {
        if ((item.stokSistem || 0) > 0) { r.tidakDitemukan.push(item); r.nilaiKurang += (item.stokSistem || 0) * hargaPokok(item); }
        continue;
      }
      r.dihitung++;
      if (s === 0) r.cocok.push(item);
      else if (s < 0) { r.kurang.push(item); r.nilaiKurang += -s * hargaPokok(item); }
      else { r.lebih.push(item); r.nilaiLebih += s * hargaPokok(item); }
    }
    const bySelisih = (a, b) => (selisih(a) ?? -a.stokSistem) - (selisih(b) ?? -b.stokSistem);
    r.kurang.sort(bySelisih);
    r.lebih.sort((a, b) => -bySelisih(a, b));
    return r;
  }

  // ---------- Search ----------

  function normalisasi(s) {
    return String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9./,+-]+/g, " ").trim();
  }

  function teksCari(item) {
    return normalisasi([item.nama, item.kode, item.barcode, item.kategori, item.lokasi, item.status, item.catatan].join(" "));
  }

  // Every word of the query must appear somewhere in the item ("evap innova" finds "EVAPORATOR INNOVA ...").
  function cocokKataKunci(item, query) {
    const words = normalisasi(query).split(" ").filter(Boolean);
    if (!words.length) return true;
    const hay = item._cari || teksCari(item);
    return words.every((w) => hay.includes(w));
  }

  function filterBarang(items, f) {
    f = f || {};
    return items.filter((item) =>
      (!f.lokasi || item.lokasi === f.lokasi) &&
      (!f.kategori || item.kategori === f.kategori) &&
      (!f.status || item.status === f.status) &&
      (!f.audit || (f.audit === "cek" ? item.perluDicek : statusAudit(item) === f.audit)) &&
      cocokKataKunci(item, f.q)
    );
  }

  function cariKode(items, code) {
    const c = String(code || "").trim().toLowerCase();
    if (!c) return null;
    return items.find((i) => String(i.kode).toLowerCase() === c || (i.barcode && String(i.barcode).toLowerCase() === c)) || null;
  }

  // ---------- Codes ----------

  function prefixLokasi(lokasi) {
    if (LOKASI_PREFIX[lokasi]) return LOKASI_PREFIX[lokasi];
    const letters = String(lokasi || "BRG").toUpperCase().replace(/[^A-Z0-9]/g, "");
    return (letters.slice(0, 3) || "BRG");
  }

  function nomorBerikut(prefix, items) {
    const re = new RegExp("^" + prefix + "-(\\d+)$", "i");
    let max = 0;
    for (const i of items) {
      const m = String(i.kode || "").match(re);
      if (m) max = Math.max(max, +m[1]);
    }
    return `${prefix}-${String(max + 1).padStart(3, "0")}`;
  }

  // Location codes (LK-001, R1-010) are only used for the bundled seed list, so its codes
  // stay identical to the labels already printed from it.
  function kodeLokasi(lokasi, items) {
    return nomorBerikut(prefixLokasi(lokasi), items);
  }

  const KATEGORI_KODE = {
    "Evaporator": "EVP", "Kondensor": "KDS", "Kompresor": "KMP", "Magnetic Clutch (MGC)": "MGC",
    "Selang": "SLG", "Filter & Dryer": "FLT", "Expansi & Klep": "EXP", "Motor Blower & Fan": "BLW",
    "Motor Servo": "SRV", "Kelistrikan": "LST", "Oli, Freon & Cairan": "OLI", "Seal & Fitting": "SEL",
    "Alat & Mesin": "ALT", "Lainnya": "LNS",
  };
  function prefixKategori(kategori) {
    if (KATEGORI_KODE[kategori]) return KATEGORI_KODE[kategori];
    const letters = String(kategori || "").toUpperCase().replace(/[^A-Z]/g, "");
    return letters.slice(0, 3) || "LNS";
  }

  // Words that describe the part or its condition, not what it fits; the middle part of a code
  // comes from the first word that is left (usually the car or the brand).
  const KATA_UMUM = new Set(("AC MOBIL MOTOR UNIT ASSY SET PCS BH BUAH ALL NEW OLD LAMA BARU BEKAS RUSAK ORI ORIGINAL " +
    "GENUINE PARTS PART KW TIPE TYPE MODEL DAN UNTUK BUAT DENGAN TANPA NO DUS BOX KABIN DOUBLE SINGLE DEPAN BELAKANG " +
    "KIRI KANAN BESAR KECIL PANJANG PENDEK MANUAL DIGITAL UNIVERSAL STANDAR STANDARD FAN HEAD PANEL PRESURE PRESSURE " +
    "LITER ML KG PK INCH ONLY ASLI KOMPLIT LENGKAP TEBAL TIPIS ABU HITAM PUTIH MERAH BIRU WRENCH").split(" "));
  function singkatanNama(nama) {
    for (const kata of String(nama || "").toUpperCase().split(/[^A-Z0-9]+/)) {
      if (kata.length < 3 || !/[A-Z]/.test(kata) || /^\d/.test(kata) || KATA_UMUM.has(kata)) continue;
      if (KATEGORI_RULES.some(([, pattern]) => pattern.test(kata))) continue;
      return kata.slice(0, 3);
    }
    return "UMM";
  }

  // New items: category + 3 letters from the name + running number, e.g. EVP-INN-001.
  function kodeBaru(fields, items) {
    const f = fields || {};
    const kategori = f.kategori || kategoriDari(f.nama);
    return nomorBerikut(`${prefixKategori(kategori)}-${singkatanNama(f.nama)}`, items || []);
  }

  // ---------- Item shape ----------

  function barangBaru(fields, items) {
    const nama = String(fields.nama || "").trim();
    const lokasi = String(fields.lokasi || LOKASI[0]).trim();
    return {
      id: newId(),
      kode: fields.kode ? String(fields.kode).trim() : kodeBaru(fields, items || []),
      barcode: fields.barcode ? String(fields.barcode).trim() : "",
      nama,
      kategori: fields.kategori || kategoriDari(nama),
      lokasi,
      tanggalMasuk: fields.tanggalMasuk || "",
      status: fields.status || statusDari(nama),
      hargaBeli: numOrZero(fields.hargaBeli),
      hargaJual: numOrZero(fields.hargaJual),
      stokSistem: numOrZero(fields.stokSistem),
      stokAudit: fields.stokAudit === undefined || fields.stokAudit === "" ? null : fields.stokAudit,
      catatan: fields.catatan || "",
      perluDicek: !!fields.perluDicek,
      diubah: fields.diubah || new Date().toISOString(),
    };
  }

  function numOrZero(v) { return typeof v === "number" && Number.isFinite(v) ? v : 0; }

  // Field-level validation used by both the edit form and the Excel import.
  function validasi(fields) {
    const errors = {};
    if (!String(fields.nama || "").trim()) errors.nama = "Nama barang wajib diisi.";
    if (!String(fields.lokasi || "").trim()) errors.lokasi = "Lokasi wajib diisi.";
    for (const [key, label] of [["hargaBeli", "Harga beli"], ["hargaJual", "Harga jual"], ["stokSistem", "Sisa stok"], ["stokAudit", "Stok audit"]]) {
      const v = fields[key];
      if (v === null || v === undefined || v === "") continue;
      if (typeof v !== "number" || isNaN(v)) errors[key] = `${label} harus berupa angka.`;
      else if (v < 0) errors[key] = `${label} tidak boleh negatif.`;
    }
    if (fields.tanggalMasuk === null) errors.tanggalMasuk = "Tanggal tidak terbaca. Pakai format 31/12/2026.";
    if (fields.status && !STATUS_BARANG.includes(fields.status)) {
      errors.status = `Status harus salah satu dari: ${STATUS_BARANG.join(", ")}.`;
    }
    return errors;
  }

  // ---------- Seed ----------

  function parseSeed(text) {
    const items = [];
    let lokasi = null;
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("@")) { lokasi = line.slice(1).trim(); continue; }
      if (!lokasi) throw new Error(`Baris sebelum lokasi pertama: ${line}`);
      const [nama, harga, stok, catatan, flag] = line.split("|").map((s) => (s === undefined ? "" : s.trim()));
      const hargaJual = harga ? parseAngka(harga) : 0;
      const stokSistem = stok ? parseAngka(stok) : 0;
      if (isNaN(hargaJual) || isNaN(stokSistem)) throw new Error(`Angka tidak terbaca: ${line}`);
      items.push(barangBaru({
        nama, lokasi, hargaJual, stokSistem, kode: kodeLokasi(lokasi, items),
        catatan: catatan || "",
        perluDicek: flag === "!",
        diubah: "2026-12-15T00:00:00.000Z",
      }, items));
    }
    return items;
  }

  // ---------- Excel rows ----------

  const KOLOM = [
    ["kode", "Kode"],
    ["barcode", "Barcode"],
    ["nama", "Nama Barang"],
    ["kategori", "Kategori"],
    ["lokasi", "Lokasi"],
    ["tanggalMasuk", "Tanggal Masuk"],
    ["status", "Status Barang"],
    ["hargaBeli", "Harga Beli"],
    ["hargaJual", "Harga Jual"],
    ["stokSistem", "Sisa Stok"],
    ["stokAudit", "Stok Audit"],
    ["selisih", "Selisih"],
    ["nilaiSelisih", "Nilai Selisih"],
    ["catatan", "Catatan"],
    ["perluDicek", "Perlu Dicek"],
    ["diubah", "Terakhir Diubah"],
  ];
  const KOLOM_HITUNG = new Set(["selisih", "nilaiSelisih", "diubah"]);

  // Header aliases so older sheets (like the printed "Harga Satuan" / "Sisa Stok" layout) import too.
  const ALIAS = {
    "kode": "kode", "kode barang": "kode", "sku": "kode",
    "barcode": "barcode", "qr": "barcode",
    "nama": "nama", "nama barang": "nama", "nama-nama item barang": "nama", "item": "nama",
    "kategori": "kategori",
    "lokasi": "lokasi", "rak": "lokasi",
    "tanggal masuk": "tanggalMasuk", "tgl masuk": "tanggalMasuk", "tanggal barang masuk": "tanggalMasuk",
    "status": "status", "status barang": "status",
    "harga beli": "hargaBeli",
    "harga jual": "hargaJual", "harga satuan": "hargaJual", "harga": "hargaJual",
    "sisa stok": "stokSistem", "stok": "stokSistem", "stok sistem": "stokSistem",
    "stok audit": "stokAudit", "stok fisik": "stokAudit",
    "catatan": "catatan", "keterangan": "catatan",
    "perlu dicek": "perluDicek",
  };

  function keBaris(item) {
    const row = {};
    for (const [key, header] of KOLOM) {
      if (key === "selisih") row[header] = selisih(item) ?? "";
      else if (key === "nilaiSelisih") row[header] = nilaiSelisih(item) ?? "";
      else if (key === "perluDicek") row[header] = item.perluDicek ? "Ya" : "";
      else if (key === "stokAudit") row[header] = item.stokAudit ?? "";
      else row[header] = item[key] ?? "";
    }
    return row;
  }

  function headerKey(header) {
    return ALIAS[String(header).trim().toLowerCase().replace(/\s+/g, " ")] || null;
  }

  function teks(v) { return v === null || v === undefined ? "" : String(v).trim(); }

  // Sheets often have a title above the header ("LEMARI KACA OKTOBER"). Find the first row
  // that names the item column, and turn the rows below it into objects keyed by header.
  // Returns null when no header is found.
  function barisDariTabel(aoa) {
    const limit = Math.min(aoa.length, 15);
    for (let r = 0; r < limit; r++) {
      const header = (aoa[r] || []).map(teks);
      if (!header.some((h) => headerKey(h) === "nama")) continue;
      const rows = [];
      for (let i = r + 1; i < aoa.length; i++) {
        const row = {};
        header.forEach((h, c) => { if (h) row[h] = aoa[i][c] === undefined ? "" : aoa[i][c]; });
        rows.push(row);
      }
      return { barisHeader: r + 1, rows };
    }
    return null;
  }

  // Turns spreadsheet rows (objects keyed by header) into a reviewable import plan.
  // Nothing is changed here; terapkanImpor() applies the plan.
  function rencanaImpor(rows, items, barisHeader) {
    const headerRow = barisHeader || 1;
    const plan = { baru: [], ubah: [], sama: 0, error: [] };
    const byKode = new Map(items.map((i) => [String(i.kode).toLowerCase(), i]));
    const byBarcode = new Map(items.filter((i) => i.barcode).map((i) => [String(i.barcode).toLowerCase(), i]));
    const pending = [...items];

    rows.forEach((row, index) => {
      const nomorBaris = headerRow + 1 + index;
      const f = {};
      const present = new Set();
      for (const [header, value] of Object.entries(row)) {
        const key = headerKey(header);
        if (!key || KOLOM_HITUNG.has(key)) continue;
        present.add(key);
        f[key] = value;
      }
      if (Object.values(f).every((v) => teks(v) === "")) return; // blank row

      const fields = {};
      if (present.has("kode")) fields.kode = teks(f.kode);
      if (present.has("barcode")) fields.barcode = teks(f.barcode);
      if (present.has("nama")) fields.nama = teks(f.nama);
      if (present.has("kategori")) fields.kategori = teks(f.kategori);
      if (present.has("lokasi")) fields.lokasi = teks(f.lokasi);
      if (present.has("tanggalMasuk")) fields.tanggalMasuk = parseTanggal(f.tanggalMasuk);
      if (present.has("status")) fields.status = cocokStatus(teks(f.status));
      for (const key of ["hargaBeli", "hargaJual", "stokSistem", "stokAudit"]) {
        if (present.has(key)) fields[key] = parseAngka(f[key]);
      }
      if (present.has("catatan")) fields.catatan = teks(f.catatan);
      if (present.has("perluDicek")) fields.perluDicek = /^(ya|y|yes|true|1|x)$/i.test(teks(f.perluDicek));

      const existing = (fields.kode && byKode.get(fields.kode.toLowerCase())) ||
        (fields.barcode && byBarcode.get(fields.barcode.toLowerCase())) || null;

      const merged = existing ? { ...existing, ...dropUndefined(fields) } : fields;
      if (merged.status === "") merged.status = existing ? existing.status : undefined;
      if (merged.kategori === "") merged.kategori = kategoriDari(merged.nama);
      const errors = validasi(merged);
      if (Object.keys(errors).length) {
        plan.error.push({ baris: nomorBaris, nama: merged.nama || fields.kode || "", pesan: Object.values(errors).join(" ") });
        return;
      }
      for (const key of ["hargaBeli", "hargaJual", "stokSistem"]) if (merged[key] === null) merged[key] = 0;

      if (existing) {
        const changed = KOLOM.some(([key]) => !KOLOM_HITUNG.has(key) && !sama(existing[key], merged[key]));
        if (changed) plan.ubah.push({ id: existing.id, sebelum: existing, sesudah: merged });
        else plan.sama++;
      } else {
        const item = barangBaru(merged, pending);
        pending.push(item);
        byKode.set(item.kode.toLowerCase(), item);
        if (item.barcode) byBarcode.set(item.barcode.toLowerCase(), item);
        plan.baru.push(item);
      }
    });
    return plan;
  }

  function cocokStatus(s) {
    if (!s) return "";
    const hit = STATUS_BARANG.find((x) => x.toLowerCase() === s.toLowerCase());
    return hit || s;
  }

  function dropUndefined(o) {
    const out = {};
    for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
    return out;
  }

  function sama(a, b) {
    const ea = a === null || a === undefined ? "" : a;
    const eb = b === null || b === undefined ? "" : b;
    return String(ea) === String(eb);
  }

  function terapkanImpor(items, plan, now) {
    const stamp = now || new Date().toISOString();
    const updates = new Map(plan.ubah.map((u) => [u.id, u.sesudah]));
    const out = items.map((i) => {
      const next = updates.get(i.id);
      return next ? { ...i, ...next, id: i.id, diubah: stamp } : i;
    });
    return out.concat(plan.baru.map((i) => ({ ...i, diubah: stamp })));
  }

  // ---------- Thermal label (TSPL, 203 dpi = 8 dots/mm) ----------
  // Commands for one 80 x 40 mm label: code, name (wrapped), location.
  function tsplAman(s) {
    return String(s || "").normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/"/g, "'").replace(/\s+/g, " ").trim();
  }

  function bungkus(text, maxChars, maxLines) {
    const words = tsplAman(text).split(" ").filter(Boolean);
    const lines = [];
    let cur = "";
    for (let w of words) {
      while (w.length > maxChars) { // a single very long word
        if (cur) { lines.push(cur); cur = ""; }
        lines.push(w.slice(0, maxChars));
        w = w.slice(maxChars);
      }
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= maxChars) cur += " " + w;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) {
      lines.length = maxLines;
      const last = lines[maxLines - 1];
      lines[maxLines - 1] = (last.length >= maxChars ? last.slice(0, maxChars - 2) : last) + "..";
    }
    return lines;
  }

  // Two paper types (o.kertas):
  //  "label"   - separate 80 x 50 mm labels with a gap between them (default). Gap mode:
  //              the printer finds the gap itself and every print starts on a new label.
  //  "stiker2" - one 80 x 100 mm sticker holds two 80 x 50 mm labels. Continuous mode
  //              (GAP 0): each label feeds half a sticker; the bottom half also feeds past
  //              the gap, so the next label starts at the top of the next sticker.
  function tsplPanjang(bagian, gap) {
    return bagian === "bawah" ? 50 + gap : 50;
  }

  function tsplKepala(o) {
    const stiker2 = o.kertas === "stiker2";
    return [
      `SIZE 80 mm,${stiker2 ? tsplPanjang(o.bagian, o.gap) : 50} mm`,
      stiker2 ? "GAP 0 mm,0 mm" : `GAP ${o.gap} mm,0 mm`,
      `DIRECTION ${o.putar ? 0 : 1}`,
      "REFERENCE 0,0",
      "CLS",
    ];
  }

  // Built-in TSPL fonts are fixed width. Some Xprinter firmware prints no glyph for "-",
  // so hyphens are drawn as short bars at the place the character would be.
  const FONT = { "1": [8, 12], "2": [12, 20], "3": [16, 24], "4": [24, 32] };
  function tsplTeks(x, y, font, mul, text) {
    const [w, h] = FONT[font];
    const cw = w * mul, ch = h * mul;
    const out = [`TEXT ${x},${y},"${font}",0,${mul},${mul},"${text.replace(/-/g, " ")}"`];
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== "-") continue;
      out.push(`BAR ${x + i * cw + Math.round(cw * 0.2)},${y + Math.round(ch * 0.45)},${Math.round(cw * 0.6)},${Math.max(3, Math.round(ch * 0.09))}`);
    }
    return out;
  }

  // Layout of the 640 x 400-dot (80 x 50 mm) label.
  //   left column (x 24-432): code, location, Code 128 barcode of the code
  //   right (x 448-616, y 16-184): a 21 mm square kept empty for a QR code later
  //   full width below a line: the name, ending at NAMA_BAWAH. The ~7 mm left free at the
  //   bottom absorbs printers that start a few millimetres below the top edge of the label.
  const KIRI = 24, KIRI_LEBAR = 408;
  const QR_RUANG = { x: 448, y: 16, size: 168 };
  const BARCODE_Y = 120, BARCODE_TINGGI = 60, GARIS_Y = 190;
  const NAMA_ATAS = 202, NAMA_BAWAH = 344;
  // Use the largest font in which the whole name fits; only the smallest font may cut it.
  const NAMA_FONT = [
    { font: "3", chars: 37, lines: 4, step: 30 },
    { font: "2", chars: 49, lines: 6, step: 24 },
    { font: "1", chars: 74, lines: 9, step: 16 },
  ];
  function tsplNama(nama) {
    for (const f of NAMA_FONT) {
      const all = bungkus(nama, f.chars, 999);
      if (all.length <= f.lines) return { ...f, lines: all };
    }
    const f = NAMA_FONT[NAMA_FONT.length - 1];
    return { ...f, lines: bungkus(nama, f.chars, f.lines) };
  }

  // Largest font for the code that still fits the left column (height at most 64 dots).
  const KODE_FONT = [["4", 2], ["3", 2], ["4", 1], ["3", 1]];
  function tsplKodeFont(kode) {
    for (const [font, mul] of KODE_FONT) if (kode.length * FONT[font][0] * mul <= KIRI_LEBAR) return [font, mul];
    return ["3", 1];
  }

  // Code 128 is 11 modules per symbol plus start, check and a 13-module stop.
  function code128Lebar(text) { return 11 * String(text).length + 35; }

  function tsplLabel(item, opsi) {
    const o = { kertas: "label", bagian: "atas", gap: 2, putar: false, ...opsi };
    const out = tsplKepala(o);
    const kode = tsplAman(item.kode);
    const [kf, km] = tsplKodeFont(kode);
    out.push(...tsplTeks(KIRI, 16, kf, km, kode));
    out.push(...tsplTeks(KIRI, 88, "3", 1, bungkus("Lokasi: " + (item.lokasi || "-"), KIRI_LEBAR / 16, 1)[0]));
    if (kode) {
      const narrow = code128Lebar(kode) * 2 <= KIRI_LEBAR ? 2 : 1;
      out.push(`BARCODE ${KIRI},${BARCODE_Y},"128",${BARCODE_TINGGI},0,0,${narrow},${narrow},"${kode}"`);
    }
    out.push(`BAR ${KIRI},${GARIS_Y},${80 * 8 - 2 * KIRI},3`);
    const n = tsplNama(item.nama);
    n.lines.forEach((line, i) => out.push(...tsplTeks(KIRI, NAMA_ATAS + i * n.step, n.font, 1, line)));
    out.push("PRINT 1,1", "");
    return out.join("\r\n");
  }

  // Code 128 (set B) as bar/space widths in modules, for the on-screen and browser-print label.
  const C128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 " +
    "122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 " +
    "212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 " +
    "113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 " +
    "431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 " +
    "241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 " +
    "131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112").split(" ");
  function code128(text) {
    const data = [...String(text)].map((c) => c.charCodeAt(0) - 32);
    if (data.some((v) => v < 0 || v > 94)) throw new Error("Code 128 B: karakter tidak didukung");
    const vals = [104, ...data];
    const check = vals.reduce((sum, v, i) => sum + v * (i || 1), 0) % 103;
    return [...vals, check, 106].map((v) => C128[v]).join("").split("").map(Number);
  }
  function code128Svg(text, tinggi) {
    const widths = code128(text);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = 0, rects = "";
    widths.forEach((w, i) => { if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="${tinggi}"/>`; x += w; });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${tinggi}" preserveAspectRatio="none" shape-rendering="crispEdges">${rects}</svg>`;
  }

  // Feeds the empty bottom half, so the next label starts on a fresh sticker.
  function tsplLewati(opsi) {
    const o = { gap: 2, putar: false, ...opsi, kertas: "stiker2", bagian: "bawah" };
    return tsplKepala(o).concat("PRINT 1,1", "").join("\r\n");
  }

  return {
    LOKASI, STATUS_BARANG, KOLOM,
    kategoriDari, statusDari, parseAngka, parseTanggal, formatRupiah,
    selisih, statusAudit, nilaiSelisih, hargaPokok, ringkasan,
    normalisasi, teksCari, cocokKataKunci, filterBarang, cariKode,
    sesiBaru, dalamSesi, catatScan, ubahJumlahTerakhir, batalkanScan, ringkasanSesi,
    kodeBaru, kodeLokasi, singkatanNama, barangBaru, validasi, parseSeed,
    keBaris, barisDariTabel, rencanaImpor, terapkanImpor,
    tsplLabel, tsplLewati, tsplNama, bungkus, NAMA_BAWAH, QR_RUANG, code128, code128Svg, code128Lebar,
  };
});
