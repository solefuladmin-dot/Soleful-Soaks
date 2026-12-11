/**
 * GOOGLE APPS SCRIPT BACKEND API - SOLEFUL SOAKS! SHOES CARE (SECURED)
 * Fitur keamanan:
 * 1. Pemisahan endpoint publik (readPublic, trackOrder) dan endpoint admin (readAll, tulis/hapus).
 * 2. Autentikasi token sesi di server (CacheService, masa berlaku 6 jam).
 * 3. Password di-hash menggunakan SHA-256 + salt acak (tanpa menyimpan plainPassword).
 *    Akun lama dengan plainPassword otomatis dimigrasi ke hash saat login pertama kali.
 */

var SESSION_TTL_SECONDS = 21600; // 6 jam
var TRACK_MAX_FAILURES = 25;
var TRACK_WINDOW_SECONDS = 900; // 15 menit
var ALLOWED_DELETE_TABLES = {
  orders: true,
  services: true,
  announcements: true,
  customers: true,
  staff: true,
  fragrances: true,
  products: true,
};

function doGet(e) {
  return handleRequest(e);
}

function doPost(e) {
  return handleRequest(e);
}

function handleRequest(e) {
  var lock = LockService.getScriptLock();
  lock.tryLock(10000);

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = (e && e.parameter && e.parameter.action) || 'readPublic';
    var payload = {};

    if (e && e.postData && e.postData.contents) {
      try {
        payload = JSON.parse(e.postData.contents);
        if (payload.action) action = payload.action;
      } catch (err) {}
    }

    var token = (payload && payload.token) || (e && e.parameter && e.parameter.token) || '';

    // =========================================================================
    // A. ENDPOINT PUBLIK (TANPA LOGIN)
    // =========================================================================

    // 1. Data publik website (hanya katalog, pengumuman aktif, pewangi, produk, settings)
    //    TIDAK PERNAH mengirim orders, customers, atau staff ke publik.
    if (action === 'readPublic') {
      var allAnnouncements = getSheetData(ss, 'announcements');
      var nowMs = new Date().getTime();
      var publicAnnouncements = allAnnouncements.filter(function(a) {
        if (a.status && a.status !== 'published') return false;
        var pubMs = a.publishAt ? new Date(a.publishAt).getTime() : 0;
        var expMs = a.expiresAt ? new Date(a.expiresAt).getTime() : 0;
        if (pubMs && !isNaN(pubMs) && pubMs > nowMs) return false;
        if (expMs && !isNaN(expMs) && expMs < nowMs) return false;
        return true;
      });
      var staffRows = getSheetData(ss, 'staff');
      return jsonResponse({
        ok: true,
        data: {
          services: getSheetData(ss, 'services'),
          announcements: publicAnnouncements,
          settings: getSettingsData(ss),
          fragrances: getSheetData(ss, 'fragrances'),
          products: getSheetData(ss, 'products'),
          hasStaff: staffRows.length > 0,
        },
      });
    }

    // 2. Pelacakan 1 pesanan publik (hanya data aman untuk pelanggan + rate limit)
    if (action === 'trackOrder') {
      var rawCode = (payload && payload.code) || (e && e.parameter && e.parameter.code) || '';
      var phoneSuffix = (payload && payload.phoneSuffix) || (e && e.parameter && e.parameter.phoneSuffix) || '';
      return jsonResponse(handleTrackOrder(ss, rawCode, phoneSuffix));
    }

    // 3. Login pegawai / admin -> menghasilkan token sesi server
    if (action === 'login') {
      return jsonResponse(handleLogin(ss, payload.email, payload.password));
    }

    // 4. Logout -> menghapus token sesi di server
    if (action === 'logout') {
      if (token) {
        CacheService.getScriptCache().remove('sess:' + token);
      }
      return jsonResponse({ ok: true });
    }

    // 5. Inisialisasi admin pertama (hanya diizinkan jika sheet staff masih kosong)
    if (action === 'setupFirstAdmin') {
      return jsonResponse(handleSetupFirstAdmin(ss, payload));
    }

    // =========================================================================
    // B. ENDPOINT ADMIN / PEGAWAI (WAJIB TOKEN SESI VALID)
    // =========================================================================
    var sessionUser = requireAuth(token);
    if (!sessionUser) {
      return jsonResponse({
        ok: false,
        error: 'UNAUTHORIZED',
        message: 'Sesi tidak valid atau telah berakhir. Silakan login ulang.',
      });
    }

    // 6. Setup header tabel
    if (action === 'init') {
      initHeaders(ss);
      return jsonResponse({ ok: true, message: 'Header tabel berhasil diinisialisasi!' });
    }

    // 7. Ambil semua data dashboard (staff selalu disanitasi tanpa password/hash)
    // Secara default mengembalikan semua pesanan aktif + riwayat 90 hari terakhir agar tetap ringan
    if (action === 'readAll') {
      var staffSanitized = getSheetData(ss, 'staff').map(sanitizeStaff);
      var includeAllOrders = payload && (payload.includeAllOrders === true || payload.includeAllOrders === 'true');
      var allOrders = getSheetData(ss, 'orders');
      var ordersResult = allOrders;
      var hasArchivedOrders = false;

      if (!includeAllOrders && allOrders.length > 0) {
        var cutoffMs = new Date().getTime() - 90 * 24 * 60 * 60 * 1000;
        ordersResult = [];
        for (var oi = 0; oi < allOrders.length; oi++) {
          var row = allOrders[oi];
          var rawObj = row._rawJson && typeof row._rawJson === 'object' ? row._rawJson : null;
          var st = String((rawObj && rawObj.status) || row['Status Pengerjaan'] || row.status || '').toLowerCase();
          if (st !== 'diambil') {
            ordersResult.push(row);
            continue;
          }
          var tsStr =
            (rawObj && (rawObj.pickedUpAt || rawObj.updatedAt || rawObj.createdAt || rawObj.receivedAt)) ||
            row.updatedAt ||
            row.createdAt ||
            '';
          var tsMs = tsStr ? Date.parse(tsStr) : NaN;
          if (isNaN(tsMs) || tsMs >= cutoffMs) {
            ordersResult.push(row);
          } else {
            hasArchivedOrders = true;
          }
        }
      }

      var data = {
        orders: ordersResult,
        hasArchivedOrders: hasArchivedOrders,
        totalOrdersCount: allOrders.length,
        services: getSheetData(ss, 'services'),
        staff: staffSanitized,
        announcements: getSheetData(ss, 'announcements'),
        settings: getSettingsData(ss),
        customers: getSheetData(ss, 'customers'),
        fragrances: getSheetData(ss, 'fragrances'),
        products: getSheetData(ss, 'products'),
        hasStaff: staffSanitized.length > 0,
      };
      return jsonResponse({ ok: true, data: data });
    }

    // 8. Simpan / update pesanan
    if (action === 'saveOrder') {
      var order = payload.order;
      upsertRow(ss, 'orders', 'code', order.code, order);
      return jsonResponse({ ok: true, message: 'Pesanan berhasil disimpan' });
    }

    // 9. Update status pesanan
    if (action === 'updateOrderStatus') {
      updateSingleField(ss, 'orders', 'code', payload.code, 'status', payload.status);
      return jsonResponse({ ok: true, message: 'Status berhasil diperbarui' });
    }

    // 10. Simpan layanan
    if (action === 'saveService') {
      upsertRow(ss, 'services', 'id', payload.service.id, payload.service);
      return jsonResponse({ ok: true, message: 'Layanan berhasil disimpan' });
    }

    // 11. Simpan pengumuman
    if (action === 'saveAnnouncement') {
      upsertRow(ss, 'announcements', 'id', payload.announcement.id, payload.announcement);
      return jsonResponse({ ok: true, message: 'Pengumuman berhasil disimpan' });
    }

    // 12. Simpan / update pelanggan
    if (action === 'saveCustomer') {
      upsertRow(ss, 'customers', 'id', payload.customer.id, payload.customer);
      return jsonResponse({ ok: true, message: 'Pelanggan berhasil disimpan' });
    }

    // 13. Hapus data (terbatas hanya pada tabel yang diizinkan)
    if (action === 'delete') {
      if (!ALLOWED_DELETE_TABLES[payload.table]) {
        return jsonResponse({ ok: false, message: 'Tabel tidak diizinkan untuk dihapus.' });
      }
      deleteRow(ss, payload.table, payload.keyField, payload.keyValue);
      return jsonResponse({ ok: true, message: 'Data berhasil dihapus' });
    }

    // 14. Simpan pengaturan toko
    if (action === 'saveSettings') {
      saveSettingsData(ss, payload.settings);
      return jsonResponse({ ok: true, message: 'Pengaturan berhasil disimpan' });
    }

    // 15. Ubah password pegawai (simpan hash + salt, hapus plainPassword)
    if (action === 'changeStaffPassword') {
      var staffForPwd = getSheetData(ss, 'staff');
      var targetForPwd = null;
      for (var pIdx = 0; pIdx < staffForPwd.length; pIdx++) {
        if (staffForPwd[pIdx].id == payload.id) {
          targetForPwd = staffForPwd[pIdx];
          break;
        }
      }
      if (sessionUser.role !== 'admin' && targetForPwd && targetForPwd.role === 'admin') {
        return jsonResponse({ ok: false, message: 'Staff tidak memiliki izin untuk mengubah kata sandi akun Admin.' });
      }
      var newPw = String(payload.newPassword || '');
      if (newPw.length < 8) {
        return jsonResponse({ ok: false, message: 'Kata sandi minimal 8 karakter.' });
      }
      var newSalt = generateSalt();
      var newHash = hashPasswordServer(newPw, newSalt);
      updateSingleField(ss, 'staff', 'id', payload.id, 'passwordSalt', newSalt);
      updateSingleField(ss, 'staff', 'id', payload.id, 'passwordHash', newHash);
      updateSingleField(ss, 'staff', 'id', payload.id, 'plainPassword', '');
      return jsonResponse({ ok: true, message: 'Password pegawai berhasil diperbarui' });
    }

    // 16. Tambah / update pegawai (hash password di server, jangan simpan plainPassword)
    if (action === 'saveStaff') {
      var stInput = payload.staff || {};
      var existingRows = getSheetData(ss, 'staff');
      var existingStaffRow = null;
      for (var eIdx = 0; eIdx < existingRows.length; eIdx++) {
        if (existingRows[eIdx].id == stInput.id) {
          existingStaffRow = existingRows[eIdx];
          break;
        }
      }
      if (!existingStaffRow && sessionUser.role !== 'admin') {
        return jsonResponse({ ok: false, message: 'Hanya Administrator yang dapat menambah akun pegawai baru.' });
      }
      var requestedRole = stInput.role === 'admin' ? 'admin' : 'staff';
      if (sessionUser.role !== 'admin' && ((existingStaffRow && existingStaffRow.role === 'admin') || requestedRole === 'admin')) {
        return jsonResponse({ ok: false, message: 'Staff tidak memiliki izin untuk mengubah atau menonaktifkan akun Admin.' });
      }

      var staffToSave = {
        id: stInput.id,
        email: String(stInput.email || '').trim().toLowerCase(),
        name: String(stInput.name || '').trim(),
        role: requestedRole,
        active: stInput.active !== false && stInput.active !== 'false',
        createdAt: stInput.createdAt || new Date().toISOString(),
        plainPassword: '',
      };

      var rawPw = stInput.password ? String(stInput.password) : '';
      if (rawPw) {
        if (rawPw.length < 8) {
          return jsonResponse({ ok: false, message: 'Kata sandi minimal 8 karakter.' });
        }
        var salt = generateSalt();
        staffToSave.passwordSalt = salt;
        staffToSave.passwordHash = hashPasswordServer(rawPw, salt);
      } else if (existingStaffRow) {
        // Pertahankan hash lama saat update profil/status
        staffToSave.passwordSalt = existingStaffRow.passwordSalt || '';
        staffToSave.passwordHash = existingStaffRow.passwordHash || '';
      }

      upsertRow(ss, 'staff', 'id', staffToSave.id, staffToSave);
      return jsonResponse({ ok: true, message: 'Pegawai berhasil disimpan', staff: sanitizeStaff(staffToSave) });
    }

    // 17. Simpan parfum
    if (action === 'saveFragrance') {
      upsertRow(ss, 'fragrances', 'id', payload.fragrance.id, payload.fragrance);
      return jsonResponse({ ok: true, message: 'Parfum berhasil disimpan' });
    }

    // 18. Simpan produk add-on
    if (action === 'saveProduct') {
      upsertRow(ss, 'products', 'id', payload.product.id, payload.product);
      return jsonResponse({ ok: true, message: 'Produk berhasil disimpan' });
    }

    return jsonResponse({ ok: false, message: 'Aksi tidak dikenal: ' + action });
  } catch (error) {
    return jsonResponse({ ok: false, error: error.toString() });
  } finally {
    lock.releaseLock();
  }
}

// -----------------------------------------------------------------------------
// AUTH & CRYPTO HELPERS
// -----------------------------------------------------------------------------

function generateSalt() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 24);
}

function hashPasswordServer(password, salt) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt) + ':' + String(password),
    Utilities.Charset.UTF_8
  );
  return digest
    .map(function(b) {
      var v = b < 0 ? b + 256 : b;
      return ('0' + v.toString(16)).slice(-2);
    })
    .join('');
}

function sanitizeStaff(st) {
  return {
    id: String(st.id || ''),
    email: String(st.email || '').trim().toLowerCase(),
    name: String(st.name || ''),
    role: st.role === 'admin' ? 'admin' : 'staff',
    active: st.active !== false && st.active !== 'false',
    createdAt: String(st.createdAt || ''),
  };
}

function createSession(staffRow) {
  var safeUser = sanitizeStaff(staffRow);
  var rawToken = Utilities.getUuid() + ':' + new Date().getTime() + ':' + Math.random();
  var token = hashPasswordServer(rawToken, generateSalt());
  var expiresAt = new Date(new Date().getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  CacheService.getScriptCache().put('sess:' + token, JSON.stringify(safeUser), SESSION_TTL_SECONDS);
  return { token: token, expiresAt: expiresAt, user: safeUser };
}

function requireAuth(token) {
  if (!token) return null;
  var cached = CacheService.getScriptCache().get('sess:' + String(token).trim());
  if (!cached) return null;
  try {
    return JSON.parse(cached);
  } catch (e) {
    return null;
  }
}

function handleLogin(ss, email, password) {
  var e = String(email || '').trim().toLowerCase();
  var pw = String(password || '');
  if (!e || !pw) {
    return { ok: false, message: 'Email dan kata sandi wajib diisi.' };
  }

  var staffRows = getSheetData(ss, 'staff');
  var user = null;
  for (var i = 0; i < staffRows.length; i++) {
    if (String(staffRows[i].email || '').trim().toLowerCase() === e) {
      user = staffRows[i];
      break;
    }
  }

  if (!user) {
    return { ok: false, message: 'Email atau kata sandi salah.' };
  }
  if (user.active === false || user.active === 'false') {
    return { ok: false, message: 'Akun dinonaktifkan. Hubungi admin.' };
  }

  var hasHash = Boolean(user.passwordHash && user.passwordSalt);
  var verified = false;

  if (hasHash) {
    verified = hashPasswordServer(pw, user.passwordSalt) === String(user.passwordHash);
  } else if (user.plainPassword) {
    // Auto-migrasi akun lama yang masih memakai plainPassword
    verified = String(user.plainPassword) === pw;
    if (verified) {
      var salt = generateSalt();
      var hash = hashPasswordServer(pw, salt);
      updateSingleField(ss, 'staff', 'id', user.id, 'passwordSalt', salt);
      updateSingleField(ss, 'staff', 'id', user.id, 'passwordHash', hash);
      updateSingleField(ss, 'staff', 'id', user.id, 'plainPassword', '');
    }
  }

  if (!verified) {
    return { ok: false, message: 'Email atau kata sandi salah.' };
  }

  var sess = createSession(user);
  return { ok: true, token: sess.token, expiresAt: sess.expiresAt, user: sess.user };
}

function handleSetupFirstAdmin(ss, payload) {
  var staffRows = getSheetData(ss, 'staff');
  if (staffRows.length > 0) {
    return { ok: false, message: 'Akun admin pertama sudah dibuat.' };
  }
  var email = String((payload && payload.email) || '').trim().toLowerCase();
  var name = String((payload && payload.name) || '').trim();
  var password = String((payload && payload.password) || '');
  if (!name) return { ok: false, message: 'Nama wajib diisi.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: 'Format email tidak valid.' };
  if (password.length < 8) return { ok: false, message: 'Kata sandi minimal 8 karakter.' };

  var salt = generateSalt();
  var userRow = {
    id: Utilities.getUuid(),
    email: email,
    name: name,
    role: 'admin',
    active: true,
    passwordSalt: salt,
    passwordHash: hashPasswordServer(password, salt),
    plainPassword: '',
    createdAt: new Date().toISOString(),
  };

  upsertRow(ss, 'staff', 'id', userRow.id, userRow);
  var sess = createSession(userRow);
  return { ok: true, token: sess.token, expiresAt: sess.expiresAt, user: sess.user };
}

// -----------------------------------------------------------------------------
// PUBLIC TRACKING HELPER (RATE LIMITED & FIELD SANITIZED)
// -----------------------------------------------------------------------------

function normalizeTrackCodeServer(raw) {
  var s = String(raw || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (s.indexOf('TRX') === 0 && s.length > 10) s = s.slice(3);
  if (s.length === 12 && (s.indexOf('KC') === 0 || s.indexOf('SS') === 0)) {
    s = s.slice(2);
  }
  return s;
}

function maskNameServer(name) {
  var parts = String(name || 'Pelanggan').trim().split(/\s+/);
  return parts
    .map(function(p) {
      if (p.length <= 2) return p[0] + '*';
      return p.slice(0, 2) + Array(Math.max(2, p.length - 1)).join('*');
    })
    .join(' ');
}

function handleTrackOrder(ss, rawCode, phoneSuffix) {
  var cache = CacheService.getScriptCache();
  var failCount = Number(cache.get('track_fail_v1') || '0');
  if (failCount >= TRACK_MAX_FAILURES) {
    return {
      ok: false,
      error: 'rate_limited',
      message: 'Terlalu banyak percobaan kode pesanan. Silakan coba lagi beberapa menit lagi.',
    };
  }

  var code = normalizeTrackCodeServer(rawCode);
  if (!code || code.length !== 10) {
    cache.put('track_fail_v1', String(failCount + 1), TRACK_WINDOW_SECONDS);
    return {
      ok: false,
      error: 'not_found',
      message: 'Kode pesanan tidak ditemukan. Periksa kembali kode pada nota Anda.',
    };
  }

  var orders = getSheetData(ss, 'orders');
  var matched = null;
  for (var i = 0; i < orders.length; i++) {
    var row = orders[i];
    var raw = row._rawJson && typeof row._rawJson === 'object' ? row._rawJson : row;
    var rowCode = normalizeTrackCodeServer(raw.code || row['No Resi'] || '');
    if (rowCode === code) {
      matched = raw;
      break;
    }
  }

  if (!matched) {
    cache.put('track_fail_v1', String(failCount + 1), TRACK_WINDOW_SECONDS);
    return {
      ok: false,
      error: 'not_found',
      message: 'Kode pesanan tidak ditemukan. Periksa kembali kode pada nota Anda.',
    };
  }

  var settings = getSettingsData(ss);
  if (settings && (settings.trackingRequirePhoneSuffix === true || settings.trackingRequirePhoneSuffix === 'true')) {
    var cleanPhone = String(matched.customerPhone || '').replace(/\D/g, '');
    var cleanSuffix = String(phoneSuffix || '').replace(/\D/g, '');
    if (cleanSuffix.length !== 4 || cleanPhone.slice(-4) !== cleanSuffix) {
      return {
        ok: false,
        error: 'phone_mismatch',
        message: 'Masukkan 4 digit terakhir nomor WhatsApp yang terdaftar pada pesanan.',
      };
    }
  }

  var items = Array.isArray(matched.items)
    ? matched.items.map(function(it) {
        return {
          id: it.id,
          itemType: it.itemType || '',
          brand: it.brand || '',
          model: it.model || '',
          color: it.color || '',
          conditionNotes: it.conditionNotes || '',
          services: Array.isArray(it.services)
            ? it.services.map(function(s) {
                return { name: s.name, category: s.category, price: Number(s.price) || 0 };
              })
            : [],
        };
      })
    : undefined;

  var services = Array.isArray(matched.services)
    ? matched.services.map(function(s) {
        return { name: s.name, category: s.category, price: Number(s.price) || 0 };
      })
    : [];

  var products = Array.isArray(matched.products)
    ? matched.products.map(function(p) {
        return { name: p.name, qty: Number(p.qty) || 1, subtotal: Number(p.subtotal) || 0 };
      })
    : [];

  var status = matched.status || 'menunggu';
  var receivedAt = matched.receivedAt || matched.createdAt || new Date().toISOString();
  var timeline = [
    { status: 'menunggu', at: receivedAt, note: 'Pesanan diterima di outlet' },
  ];
  if (status !== 'menunggu') {
    timeline.push({
      status: status,
      at: matched.updatedAt || matched.completedAt || receivedAt,
      note: 'Pembaruan status pengerjaan',
    });
  }

  var publicOrder = {
    code: code,
    customerDisplayName: maskNameServer(matched.customerName),
    items: items,
    itemType: matched.itemType || 'Cucian',
    brand: matched.brand || '-',
    model: matched.model || '-',
    color: matched.color || '',
    services: services,
    products: products,
    fragranceName: matched.fragranceName || '',
    receivedAt: receivedAt,
    estimatedEarliestAt: matched.estimatedEarliestAt || null,
    estimatedAt: matched.estimatedAt || null,
    completedAt: matched.completedAt || null,
    pickedUpAt: matched.pickedUpAt || null,
    status: status,
    total: Number(matched.total) || 0,
    paymentStatus: matched.payment && matched.payment.status === 'lunas' ? 'lunas' : 'belum_lunas',
    timeline: timeline,
  };

  return { ok: true, order: publicOrder };
}

// -----------------------------------------------------------------------------
// SPREADSHEET HELPERS
// -----------------------------------------------------------------------------

function initHeaders(ss) {
  var tables = ['orders', 'services', 'staff', 'announcements', 'customers', 'fragrances', 'products'];
  for (var i = 0; i < tables.length; i++) {
    if (!ss.getSheetByName(tables[i])) {
      ss.insertSheet(tables[i]);
    }
  }
  if (!ss.getSheetByName('settings')) {
    ss.insertSheet('settings');
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSheetData(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];

  var headers = values[0];
  var result = [];

  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var item = {};
    for (var j = 0; j < headers.length; j++) {
      var key = headers[j];
      var val = row[j];
      if (typeof val === 'string' && (val.startsWith('{') || val.startsWith('['))) {
        try { val = JSON.parse(val); } catch (e) {}
      }
      item[key] = val;
    }
    result.push(item);
  }
  return result;
}

function upsertRow(ss, sheetName, keyCol, keyVal, dataObj) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) sheet = ss.insertSheet(sheetName);

  var values = sheet.getDataRange().getValues();
  var headers = values.length > 0 ? values[0] : [];

  if (headers.length === 0) {
    headers = Object.keys(dataObj);
    sheet.appendRow(headers);
    values = [headers];
  }

  for (var k in dataObj) {
    if (headers.indexOf(k) === -1) {
      headers.push(k);
      sheet.getRange(1, headers.length).setValue(k);
    }
  }

  var keyIdx = headers.indexOf(keyCol);
  var foundRow = -1;

  for (var i = 1; i < values.length; i++) {
    if (values[i][keyIdx] == keyVal) {
      foundRow = i + 1;
      break;
    }
  }

  var newRowData = headers.map(function(h) {
    var val = dataObj[h];
    if (typeof val === 'object' && val !== null) {
      return JSON.stringify(val);
    }
    return val !== undefined ? val : '';
  });

  if (foundRow > 0) {
    sheet.getRange(foundRow, 1, 1, headers.length).setValues([newRowData]);
  } else {
    sheet.appendRow(newRowData);
  }
}

function updateSingleField(ss, sheetName, keyCol, keyVal, targetCol, newVal) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return;
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) return;

  var headers = values[0];
  var keyIdx = headers.indexOf(keyCol);
  var targetIdx = headers.indexOf(targetCol);

  if (keyIdx === -1) return;
  if (targetIdx === -1) {
    headers.push(targetCol);
    sheet.getRange(1, headers.length).setValue(targetCol);
    targetIdx = headers.length - 1;
  }

  for (var i = 1; i < values.length; i++) {
    if (values[i][keyIdx] == keyVal) {
      sheet.getRange(i + 1, targetIdx + 1).setValue(newVal);
      break;
    }
  }
}

function deleteRow(ss, sheetName, keyCol, keyVal) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return;
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) return;

  var headers = values[0];
  var keyIdx = headers.indexOf(keyCol);
  if (keyIdx === -1) return;

  for (var i = 1; i < values.length; i++) {
    if (values[i][keyIdx] == keyVal) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
}

function getSettingsData(ss) {
  var sheet = ss.getSheetByName('settings');
  if (!sheet) return {};
  var values = sheet.getDataRange().getValues();
  var settings = {};
  for (var i = 0; i < values.length; i++) {
    if (values[i][0]) {
      var val = values[i][1];
      if (typeof val === 'string' && (val.startsWith('{') || val.startsWith('['))) {
        try { val = JSON.parse(val); } catch (e) {}
      }
      settings[values[i][0]] = val;
    }
  }
  return settings;
}

function saveSettingsData(ss, settingsObj) {
  var sheet = ss.getSheetByName('settings');
  if (!sheet) sheet = ss.insertSheet('settings');
  sheet.clear();
  var rows = [];
  for (var k in settingsObj) {
    var v = settingsObj[k];
    if (typeof v === 'object' && v !== null) v = JSON.stringify(v);
    rows.push([k, v]);
  }
  if (rows.length > 0) {
    var range = sheet.getRange(1, 1, rows.length, 2);
    range.setNumberFormat('@');
    range.setValues(rows);
  }
}
