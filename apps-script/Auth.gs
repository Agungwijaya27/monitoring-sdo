/**
 * Login akun dan peran untuk backend dashboard.
 *
 * Cara kerja:
 *  - Akun disimpan di Script Properties (bukan di sheet), jadi tidak terlihat oleh pengguna spreadsheet.
 *    Kata sandi TIDAK disimpan; yang disimpan hanya hash berulang (HMAC-SHA256, 2000 putaran) dengan salt acak per akun.
 *  - Masuk (login) menghasilkan token acak yang disimpan di CacheService (berlaku 6 jam, diperpanjang saat dipakai).
 *    Yang disimpan di cache hanya hash token, bukan token itu sendiri.
 *  - Setiap permintaan (termasuk membaca data) wajib membawa token dan lolos pengecekan peran.
 *  - 5 kali salah kata sandi mengunci akun itu selama 15 menit. Pesan galat selalu sama, baik email salah maupun
 *    kata sandi salah, dan hash selalu dihitung supaya waktu respons tidak membocorkan email yang terdaftar.
 *  - Ganti kata sandi, reset, nonaktifkan, atau ubah peran membuat semua sesi lama akun itu tidak berlaku (versi sesi).
 *
 * Peran:
 *   viewer = hanya melihat | editor = melihat dan mengubah/menambah project | admin = semua, termasuk hapus dan kelola akun
 *
 * Akun pertama: jalankan fungsi buatAdminPertama() SEKALI dari editor Apps Script (lihat PANDUAN-PASANG.md).
 * Lupa kata sandi admin: jalankan resetKataSandiPemilik() dari editor Apps Script.
 *
 * Catatan keamanan: hash berulang bukan sekuat bcrypt/Argon2 (tidak tersedia di Apps Script). Untuk keamanan lebih tinggi,
 * login ini dapat diganti login Google tanpa mengubah sistem peran di bawah.
 */

var AUTH = {
  SESSION_TTL_SEC: 6 * 60 * 60,   // batas maksimum CacheService
  MAX_FAILED: 5,
  LOCK_SEC: 15 * 60,
  HASH_ITER: 2000,
  MIN_PASSWORD: 10
};

var ROLES = ["viewer", "editor", "admin"];

// aksi -> peran yang boleh. login bersifat publik dan ditangani terpisah.
var ROLE_PERMISSIONS = {
  me: ["viewer", "editor", "admin"],
  logout: ["viewer", "editor", "admin"],
  ganti_password: ["viewer", "editor", "admin"],
  list: ["viewer", "editor", "admin"],
  team_data: ["viewer", "editor", "admin"],
  board: ["viewer", "editor", "admin"],
  task_upsert: ["editor", "admin"],
  task_delete: ["editor", "admin"],   // editor hanya boleh menghapus kartu buatannya sendiri (dicek di handler)
  upsert: ["editor", "admin"],
  "delete": ["admin"],
  users_list: ["admin"],
  users_create: ["admin"],
  users_update: ["admin"],
  users_reset: ["admin"]
};

// ---------------------------------------------------------------- utilitas

function authError_(code, message) {
  var e = new Error(message);
  e.code = code;
  return e;
}

function normEmail_(e) { return String(e == null ? "" : e).trim().toLowerCase(); }
function isEmail_(e) { return e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }

function toHex_(bytes) {
  var s = "";
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    s += (b < 16 ? "0" : "") + b.toString(16);
  }
  return s;
}

function sha256Hex_(text) {
  return toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8));
}

function hashPassword_(password, salt) {
  var h = toHex_(Utilities.computeHmacSha256Signature(password, salt));
  for (var i = 1; i < AUTH.HASH_ITER; i++) {
    h = toHex_(Utilities.computeHmacSha256Signature(h + password, salt));
  }
  return h;
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function randomHex_(nBytes) {
  var s = "";
  while (s.length < nBytes * 2) s += Utilities.getUuid().replace(/-/g, "");
  return s.slice(0, nBytes * 2);
}

function randomPassword_() {
  var alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  var hex = randomHex_(16), out = "";
  for (var i = 0; i < 12; i++) out += alphabet.charAt(parseInt(hex.substr(i * 2, 2), 16) % alphabet.length);
  return out;
}

function nowIso_() { return new Date().toISOString(); }

function checkPasswordPolicy_(password, email) {
  var p = String(password == null ? "" : password);
  if (p.length < AUTH.MIN_PASSWORD) throw authError_("invalid", "Kata sandi minimal " + AUTH.MIN_PASSWORD + " karakter.");
  if (p.length > 200) throw authError_("invalid", "Kata sandi terlalu panjang.");
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) throw authError_("invalid", "Kata sandi harus memuat huruf dan angka.");
  if (email && p.toLowerCase().indexOf(email.split("@")[0]) >= 0 && email.split("@")[0].length >= 3) {
    throw authError_("invalid", "Kata sandi tidak boleh memuat nama email Anda.");
  }
}

// ---------------------------------------------------------------- penyimpanan akun (Script Properties)

function userKey_(email) { return "u:" + normEmail_(email); }

function getUser_(email) {
  var raw = PropertiesService.getScriptProperties().getProperty(userKey_(email));
  return raw ? JSON.parse(raw) : null;
}

function saveUser_(u) {
  PropertiesService.getScriptProperties().setProperty(userKey_(u.email), JSON.stringify(u));
}

function allUsers_() {
  var props = PropertiesService.getScriptProperties().getProperties(), out = [];
  Object.keys(props).forEach(function (k) {
    if (k.indexOf("u:") === 0) out.push(JSON.parse(props[k]));
  });
  return out;
}

function publicUser_(u) { return { email: u.email, nama: u.nama, role: u.role }; }

function fullUser_(u) {
  return { email: u.email, nama: u.nama, role: u.role, aktif: !!u.aktif, mustChange: !!u.mustChange, dibuat: u.dibuat || "", loginTerakhir: u.loginTerakhir || "" };
}

function activeAdminCount_() {
  return allUsers_().filter(function (u) { return u.aktif && u.role === "admin"; }).length;
}

/** opts (khusus internal/uji): { password, mustChange }. Tanpa opts: kata sandi sementara acak dan wajib diganti. */
function createUser_(email, nama, role, opts) {
  email = normEmail_(email);
  if (!isEmail_(email)) throw authError_("invalid", "Format email tidak valid.");
  if (ROLES.indexOf(role) < 0) throw authError_("invalid", "Peran harus salah satu dari: " + ROLES.join(", ") + ".");
  nama = String(nama == null ? "" : nama).trim().slice(0, 80) || email.split("@")[0];
  if (getUser_(email)) throw authError_("invalid", "Email itu sudah terdaftar.");
  opts = opts || {};
  var temp = opts.password || randomPassword_();
  var salt = randomHex_(16);
  var u = {
    email: email, nama: nama, role: role, aktif: true, salt: salt, hash: hashPassword_(temp, salt),
    mustChange: opts.mustChange === undefined ? true : !!opts.mustChange, sv: 1, dibuat: nowIso_(), loginTerakhir: ""
  };
  saveUser_(u);
  return { user: u, tempPassword: temp };
}

// ---------------------------------------------------------------- sesi dan pembatasan percobaan

function cache_() { return CacheService.getScriptCache(); }
function sessionKey_(token) { return "s:" + sha256Hex_(token); }
function failKey_(email) { return "f:" + sha256Hex_(email); }

function newSession_(user) {
  var token = randomHex_(32);
  cache_().put(sessionKey_(token), JSON.stringify({ e: user.email, sv: user.sv }), AUTH.SESSION_TTL_SEC);
  return token;
}

function isLocked_(email) { return (parseInt(cache_().get(failKey_(email)), 10) || 0) >= AUTH.MAX_FAILED; }
function registerFail_(email) {
  var n = (parseInt(cache_().get(failKey_(email)), 10) || 0) + 1;
  cache_().put(failKey_(email), String(n), AUTH.LOCK_SEC);
}
function clearFails_(email) { cache_().remove(failKey_(email)); }

// ---------------------------------------------------------------- login dan pengecekan sesi

function login_(body) {
  var email = normEmail_(body.email);
  var password = String(body.password == null ? "" : body.password);
  var generic = "Email atau kata sandi salah.";
  if (!isEmail_(email) || !password || password.length > 200) throw authError_("auth", generic);
  if (isLocked_(email)) throw authError_("locked", "Terlalu banyak percobaan gagal. Coba lagi dalam 15 menit atau minta admin mereset kata sandi.");
  var user = getUser_(email);
  var hash = hashPassword_(password, user ? user.salt : "0000000000000000"); // selalu dihitung
  if (!(user && user.aktif && safeEqual_(hash, user.hash))) {
    registerFail_(email);
    throw authError_("auth", generic);
  }
  clearFails_(email);
  user.loginTerakhir = nowIso_();
  saveUser_(user);
  return {
    status: "ok", version: API_VERSION, token: newSession_(user), user: publicUser_(user),
    mustChange: !!user.mustChange, expiresInSec: AUTH.SESSION_TTL_SEC
  };
}

/** Memeriksa token dan peran. Mengembalikan { token, user }. Melempar galat berkode: auth | mustchange | forbidden | invalid. */
function requireSession_(token, action) {
  var allowed = ROLE_PERMISSIONS[action];
  if (!allowed) throw authError_("invalid", "Aksi tidak dikenal.");
  var t = String(token == null ? "" : token);
  if (t.length < 32 || t.length > 200) throw authError_("auth", "Sesi tidak valid. Silakan masuk lagi.");
  var key = sessionKey_(t), raw = cache_().get(key);
  if (!raw) throw authError_("auth", "Sesi berakhir. Silakan masuk lagi.");
  var s = JSON.parse(raw), user = getUser_(s.e);
  if (!user || !user.aktif || user.sv !== s.sv) {
    cache_().remove(key);
    throw authError_("auth", "Sesi tidak berlaku lagi. Silakan masuk lagi.");
  }
  if (user.mustChange && action !== "ganti_password" && action !== "logout" && action !== "me") {
    throw authError_("mustchange", "Anda wajib mengganti kata sandi sebelum melanjutkan.");
  }
  if (allowed.indexOf(user.role) < 0) throw authError_("forbidden", "Peran Anda (" + user.role + ") tidak boleh melakukan aksi ini.");
  cache_().put(key, raw, AUTH.SESSION_TTL_SEC); // perpanjang selama dipakai
  return { token: t, user: user };
}

// ---------------------------------------------------------------- aksi akun

function actionMe_(sess) {
  return { status: "ok", version: API_VERSION, user: publicUser_(sess.user), mustChange: !!sess.user.mustChange };
}

function actionLogout_(sess) {
  cache_().remove(sessionKey_(sess.token));
  return { status: "ok", version: API_VERSION };
}

function actionChangePassword_(body, sess) {
  var user = sess.user;
  var current = String(body.current == null ? "" : body.current);
  if (!safeEqual_(hashPassword_(current, user.salt), user.hash)) throw authError_("invalid", "Kata sandi saat ini salah.");
  checkPasswordPolicy_(body.next, user.email);
  if (String(body.next) === current) throw authError_("invalid", "Kata sandi baru harus berbeda dari yang lama.");
  user.salt = randomHex_(16);
  user.hash = hashPassword_(String(body.next), user.salt);
  user.mustChange = false;
  user.sv = (user.sv || 1) + 1; // semua sesi lama tidak berlaku
  saveUser_(user);
  cache_().remove(sessionKey_(sess.token));
  return { status: "ok", version: API_VERSION, token: newSession_(user), user: publicUser_(user), mustChange: false };
}

function actionUsersList_() {
  var list = allUsers_().map(fullUser_).sort(function (a, b) { return a.email < b.email ? -1 : 1; });
  return { status: "ok", version: API_VERSION, users: list };
}

function actionUsersCreate_(body) {
  var r = createUser_(body.email, body.nama, body.role);
  return { status: "ok", version: API_VERSION, user: fullUser_(r.user), tempPassword: r.tempPassword };
}

function actionUsersUpdate_(body, sess) {
  var u = getUser_(body.email);
  if (!u) throw authError_("invalid", "Akun tidak ditemukan.");
  var self = u.email === sess.user.email;
  var revoke = false;
  if (body.nama !== undefined) u.nama = String(body.nama).trim().slice(0, 80) || u.nama;
  if (body.role !== undefined && body.role !== u.role) {
    if (ROLES.indexOf(body.role) < 0) throw authError_("invalid", "Peran tidak valid.");
    if (self) throw authError_("invalid", "Anda tidak bisa mengubah peran akun Anda sendiri. Minta admin lain.");
    u.role = body.role; revoke = true;
  }
  if (body.aktif !== undefined && !!body.aktif !== !!u.aktif) {
    if (self) throw authError_("invalid", "Anda tidak bisa menonaktifkan akun Anda sendiri. Minta admin lain.");
    u.aktif = !!body.aktif; revoke = true;
  }
  if (revoke) u.sv = (u.sv || 1) + 1;
  saveUser_(u);
  if (activeAdminCount_() < 1) {
    // pengaman terakhir: tidak boleh ada keadaan tanpa admin aktif
    u.role = "admin"; u.aktif = true; saveUser_(u);
    throw authError_("invalid", "Harus ada minimal satu admin aktif.");
  }
  return { status: "ok", version: API_VERSION, user: fullUser_(u) };
}

function actionUsersReset_(body) {
  var u = getUser_(body.email);
  if (!u) throw authError_("invalid", "Akun tidak ditemukan.");
  var temp = randomPassword_();
  u.salt = randomHex_(16);
  u.hash = hashPassword_(temp, u.salt);
  u.mustChange = true;
  u.sv = (u.sv || 1) + 1;
  saveUser_(u);
  clearFails_(u.email);
  return { status: "ok", version: API_VERSION, user: fullUser_(u), tempPassword: temp };
}

// ---------------------------------------------------------------- dijalankan manual dari editor Apps Script

/**
 * Membuat admin pertama dari akun Google pemilik skrip. Jalankan SEKALI: pilih fungsi ini di editor -> Run.
 * Kata sandi sementara muncul di "Execution log" (hanya terlihat oleh yang membuka editor) dan wajib diganti saat masuk.
 */
function buatAdminPertama() {
  var email = normEmail_(Session.getEffectiveUser().getEmail());
  if (allUsers_().length) {
    var msg = "Sudah ada akun. Fungsi ini hanya untuk akun pertama. Lupa kata sandi? Jalankan resetKataSandiPemilik().";
    Logger.log(msg);
    return msg;
  }
  var r = createUser_(email, email.split("@")[0], "admin");
  var out = "Admin pertama dibuat.\nEmail: " + email + "\nKata sandi sementara: " + r.tempPassword + "\n(wajib diganti saat masuk pertama kali)";
  Logger.log(out);
  return out;
}

/** Mereset kata sandi akun pemilik skrip (jalan keluar bila semua admin lupa kata sandi). */
function resetKataSandiPemilik() {
  var email = normEmail_(Session.getEffectiveUser().getEmail());
  var u = getUser_(email);
  if (!u) { Logger.log("Akun " + email + " belum ada. Jalankan buatAdminPertama()."); return; }
  var temp = randomPassword_();
  u.salt = randomHex_(16); u.hash = hashPassword_(temp, u.salt);
  u.mustChange = true; u.aktif = true; u.role = "admin"; u.sv = (u.sv || 1) + 1;
  saveUser_(u);
  clearFails_(email);
  var out = "Kata sandi direset.\nEmail: " + email + "\nKata sandi sementara: " + temp;
  Logger.log(out);
  return out;
}
