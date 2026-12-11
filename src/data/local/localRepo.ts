// Demo-mode repository: all data stays in this browser.
// SECURITY NOTE: authorization checks here only emulate the production rules
// (Supabase RLS). Anyone with access to the browser can read localStorage.
// Do NOT use local mode with real customer data in production.
import type {
  Announcement,
  AuditLevel,
  AuditLog,
  Customer,
  EstimateHistoryEntry,
  Fragrance,
  ID,
  Order,
  OrderStatus,
  Product,
  PublicOrderView,
  Role,
  Service,
  Settings,
  StaffUser,
  StatusHistoryEntry,
} from '../types';
import { ORDER_STATUSES } from '../types';
import type {
  OrderInput,
  PaymentInput,
  Repo,
  SaveInput,
  TrackResult,
} from '../repo';
import { SEED_SERVICES, defaultSettings } from '../seed';
import type { BlobStore, KV } from './storage';
import { generateCode, normalizeCode } from '../../lib/code';
import { computeTotal } from '../../lib/pricing';
import { maskName, normalizePhone } from '../../lib/format';

interface Credential {
  userId: ID;
  salt: string;
  hash: string;
}
interface Session {
  userId: ID;
  expiresAt: string;
}

const SESSION_HOURS = 12;
const TRACK_WINDOW_MS = 15 * 60_000;
const TRACK_MAX_FAILURES = 10;

const uid = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch {}
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
};

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

function fallbackHash(str: string): string {
  let h1 = 0xdeadbeef ^ 0;
  let h2 = 0x41c6ceed ^ 0;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
}

async function hashPassword(password: string, saltHex: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.importKey === 'function') {
    try {
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
      const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
      // 10,000 iterations is plenty for local mock and runs instantaneously on mobile devices
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 10_000 }, key, 256);
      return toHex(bits);
    } catch {
      // Fallback if subtle crypto throws in restricted environment
    }
  }
  return fallbackHash(password + ':' + saltHex);
}

function randomSalt(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    try {
      const a = new Uint8Array(16);
      crypto.getRandomValues(a);
      return toHex(a.buffer);
    } catch {}
  }
  let s = '';
  for (let i = 0; i < 32; i++) {
    s += Math.floor(Math.random() * 16).toString(16);
  }
  return s;
}

function req(v: string | undefined | null, msg: string): string {
  const s = (v ?? '').trim();
  if (!s) throw new Error(msg);
  return s;
}

function validatePassword(pw: string) {
  if (!pw || pw.length < 8) throw new Error('Kata sandi minimal 8 karakter.');
}

function validEmail(e: string): string {
  const s = e.trim().toLowerCase();
  if (!s || /\s/.test(s) || s.length < 3) {
    throw new Error('Username / email login minimal 3 karakter dan tanpa spasi.');
  }
  return s;
}

export class LocalRepo implements Repo {
  readonly mode = 'local' as const;

  constructor(
    private kv: KV,
    blobs: BlobStore,
    private clock: () => Date = () => new Date(),
  ) {
    void blobs;
    this.ensureSeed();
    this.ensureOfficialFragrancesAndProducts();
  }

  // ------------------------------------------------------------------ helpers
  private now() {
    return this.clock().toISOString();
  }
  private list<T>(key: string): T[] {
    return this.kv.get<T[]>(key) ?? [];
  }
  private save<T>(key: string, rows: T[]) {
    this.kv.set(key, rows);
  }
  private ensureSeed() {
    // Migration: Update daily capacity to 8.5 if still on legacy initial default 20
    if (!this.kv.get('capacity_migrated_v4')) {
      const s = this.kv.get<Settings>('settings');
      if (s && (s.dailyCapacity === 20 || !s.dailyCapacity)) {
        this.kv.set('settings', { ...s, dailyCapacity: 8.5 });
      }
      this.kv.set('capacity_migrated_v4', true);
    }

    if (!this.kv.get('seeded_v4')) {
      const legacyOrders = this.list<Order>('orders');
      if (legacyOrders.length > 0) {
        const cleanedOrders = legacyOrders.filter(
          (o) => !['7K3QX9MPRA', '5MDPE73KZ6'].includes(o.code),
        );
        if (cleanedOrders.length !== legacyOrders.length) {
          this.save('orders', cleanedOrders);
        }
      }
      const legacyCustomers = this.list<Customer>('customers');
      if (legacyCustomers.length > 0) {
        const cleanedCustomers = legacyCustomers.filter(
          (c) => !(c.name === 'Budi Santoso' && c.phone === '6281234567890'),
        );
        if (cleanedCustomers.length !== legacyCustomers.length) {
          this.save('customers', cleanedCustomers);
        }
      }
      this.kv.set('seeded_v4', true);
    }

    if (this.kv.get('seeded_v3')) return;
    const now = this.now();
    this.kv.set('settings', {
      ...defaultSettings(now),
      address: 'Jl. Mampang Prapatan XV No.32',
      whatsappNumber: '081292928699',
      instagramUrl: 'https://www.instagram.com/soleful.soaks?obrf=MXRsZWc0OTFwanB1bA==',
      publicHoursText: 'Senin - Sabtu: 09.00 - 18.00 WIB (Hari Libur Nasional Tutup)',
    });
    this.save<Service>(
      'services',
      SEED_SERVICES.map((s, i) => ({ ...s, active: s.active ?? true, id: `svc-seed-${i + 1}`, sortOrder: i, createdAt: now, updatedAt: now })),
    );
    this.save('products', [
      { id: 'prod-seed-1', name: 'Tali Sepatu Pipih 120cm (Hitam/Putih)', price: 15000, description: 'Bahan katun premium', active: true, createdAt: now, updatedAt: now },
    ]);
    this.save('fragrances', []);

    this.save('customers', []);
    this.save('orders', []);
    this.save('statusHistory', []);
    this.save('estimateHistory', []);
    this.save('announcements', []);
    this.save('audit', []);
    this.save('staff', []);
    this.save('credentials', []);
    this.kv.set('seeded', true);
    this.kv.set('seeded_v3', true);
    this.kv.set('seeded_v4', true);

    // Sync official 5 fragrances: Orchid Breeze, Vanilla Latte, Green Apple, Mandarin Orange, Coffee
    this.ensureOfficialFragrancesAndProducts();
  }

  private ensureOfficialFragrancesAndProducts() {
    const now = this.now();
    const currentFragrances = this.list<Fragrance>('fragrances');
    const hasOfficial = currentFragrances.some((f) => f.name === 'Orchid Breeze');
    if (!hasOfficial) {
      const officialFragrances = [
        { id: 'frag-seed-1', name: 'Orchid Breeze', desc: 'Aroma bunga anggrek segar & mewah' },
        { id: 'frag-seed-2', name: 'Vanilla Latte', desc: 'Aroma manis lembut kopi susu vanilla' },
        { id: 'frag-seed-3', name: 'Green Apple', desc: 'Aroma apel hijau segar & renyah' },
        { id: 'frag-seed-4', name: 'Mandarin Orange', desc: 'Aroma jeruk mandarin segar & ceria' },
        { id: 'frag-seed-5', name: 'Coffee', desc: 'Aroma kopi hangat penetral bau membandel' },
      ];
      const updatedFragrances: Fragrance[] = officialFragrances.map((f) => ({
        id: f.id,
        name: f.name,
        description: f.desc,
        active: true,
        createdAt: now,
        updatedAt: now,
      }));
      this.save('fragrances', updatedFragrances);
    } else {
      let fragChanged = false;
      const fixedFragrances = currentFragrances.map((f) => {
        if (f.name === 'Vanila Latte') {
          fragChanged = true;
          return { ...f, name: 'Vanilla Latte' };
        }
        if (f.name === 'Coffe') {
          fragChanged = true;
          return { ...f, name: 'Coffee' };
        }
        return f;
      });
      if (fragChanged) {
        this.save('fragrances', fixedFragrances);
      }
    }

    // Ensure retail perfume bottles are available in products catalog
    const currentProducts = this.list<Product>('products');
    const hasPerfumeProduct = currentProducts.some((p) => p.name.includes('Orchid Breeze'));
    if (!hasPerfumeProduct) {
      const baseProducts = currentProducts.filter((p) => !p.name.includes('Parfum Sepatu Anti-Bacterial 60ml'));
      const perfumeProducts: Product[] = [
        { id: 'prod-seed-2', name: 'Parfum Sepatu 60ml - Orchid Breeze', price: 35000, description: 'Wangi anggrek segar mewah tahan lama', active: true, createdAt: now, updatedAt: now },
        { id: 'prod-seed-3', name: 'Parfum Sepatu 60ml - Vanilla Latte', price: 35000, description: 'Wangi lembut manis vanilla coffee', active: true, createdAt: now, updatedAt: now },
        { id: 'prod-seed-4', name: 'Parfum Sepatu 60ml - Green Apple', price: 35000, description: 'Wangi segar apel hijau renyah', active: true, createdAt: now, updatedAt: now },
        { id: 'prod-seed-5', name: 'Parfum Sepatu 60ml - Mandarin Orange', price: 35000, description: 'Wangi ceria segar buah jeruk mandarin', active: true, createdAt: now, updatedAt: now },
        { id: 'prod-seed-6', name: 'Parfum Sepatu 60ml - Coffee', price: 35000, description: 'Wangi biji kopi hangat penetral bau', active: true, createdAt: now, updatedAt: now },
      ];
      this.save('products', [...baseProducts, ...perfumeProducts]);
    } else {
      let prodChanged = false;
      const fixedProducts = currentProducts.map((p) => {
        if (p.name.includes('Vanila Latte')) {
          prodChanged = true;
          return { ...p, name: p.name.replace('Vanila Latte', 'Vanilla Latte') };
        }
        if (p.name.endsWith(' - Coffe')) {
          prodChanged = true;
          return { ...p, name: p.name.replace(/ - Coffe$/, ' - Coffee') };
        }
        return p;
      });
      if (prodChanged) {
        this.save('products', fixedProducts);
      }
    }
  }

  private async requireStaff(): Promise<StaffUser> {
    const u = await this.currentUser();
    if (!u) throw new Error('Akses ditolak. Silakan login sebagai pegawai.');
    return u;
  }

  private audit(actor: StaffUser | null, action: string, entity: string, entityId: string | null, detail: string, level: AuditLevel = 'info') {
    const rows = this.list<AuditLog>('audit');
    rows.unshift({ id: uid(), at: this.now(), actorId: actor?.id ?? null, actorName: actor?.name ?? 'Sistem', action, entity, entityId, detail, level });
    this.save('audit', rows.slice(0, 2000));
  }

  private upsert<T extends { id: ID; createdAt: string; updatedAt: string }>(key: string, input: Partial<T> & { id?: ID }): T {
    const rows = this.list<T>(key);
    const now = this.now();
    if (input.id) {
      const i = rows.findIndex((r) => r.id === input.id);
      if (i < 0) throw new Error('Data tidak ditemukan.');
      rows[i] = { ...rows[i], ...input, id: rows[i].id, createdAt: rows[i].createdAt, updatedAt: now };
      this.save(key, rows);
      return rows[i];
    }
    const row = { ...(input as T), id: uid(), createdAt: now, updatedAt: now };
    rows.push(row);
    this.save(key, rows);
    return row;
  }

  private remove(key: string, id: ID) {
    const rows = this.list<{ id: ID }>(key);
    const next = rows.filter((r) => r.id !== id);
    if (next.length === rows.length) throw new Error('Data tidak ditemukan.');
    this.save(key, next);
  }

  // --------------------------------------------------------------------- auth
  async needsSetup() {
    return this.list<StaffUser>('staff').length === 0;
  }

  async setupFirstAdmin(input: { name: string; email: string; password: string }) {
    if (!(await this.needsSetup())) throw new Error('Akun admin pertama sudah dibuat.');
    const user = await this.insertStaff({ ...input, role: 'admin' });
    this.kv.set<Session>('session', { userId: user.id, expiresAt: new Date(this.clock().getTime() + SESSION_HOURS * 3600_000).toISOString() });
    this.audit(user, 'staff.setup', 'staff', user.id, 'Akun admin pertama dibuat');
    return user;
  }

  private async insertStaff(input: { name: string; email: string; password: string; role: Role }): Promise<StaffUser> {
    const email = validEmail(input.email);
    const name = req(input.name, 'Nama wajib diisi.');
    validatePassword(input.password);
    const staff = this.list<StaffUser>('staff');
    if (staff.some((s) => s.email === email)) throw new Error('Email sudah terdaftar.');
    const user: StaffUser = { id: uid(), email, name, role: input.role, active: true, plainPassword: input.password, createdAt: this.now() };
    const salt = randomSalt();
    const creds = this.list<Credential>('credentials');
    creds.push({ userId: user.id, salt, hash: await hashPassword(input.password, salt) });
    staff.push(user);
    this.save('staff', staff);
    this.save('credentials', creds);
    return user;
  }

  async ensureDefaultAdmin(): Promise<StaffUser> {
    const staff = this.list<StaffUser>('staff');
    const existing = staff.find((s) => s.email === 'admin@solefulsoaks.id');
    if (existing) {
      if (!existing.active || !existing.plainPassword) {
        existing.active = true;
        existing.plainPassword = 'admin12345';
        this.save('staff', staff);
      }
      return existing;
    }
    const user: StaffUser = {
      id: uid(),
      email: 'admin@solefulsoaks.id',
      name: 'Rafi (Admin Soleful Soaks!)',
      role: 'admin',
      active: true,
      plainPassword: 'admin12345',
      createdAt: this.now(),
    };
    const salt = randomSalt();
    const hash = await hashPassword('admin12345', salt);
    const creds = this.list<Credential>('credentials');
    creds.push({ userId: user.id, salt, hash });
    staff.push(user);
    this.save('staff', staff);
    this.save('credentials', creds);
    this.audit(user, 'staff.setup', 'staff', user.id, 'Akun default admin diinisialisasi');
    return user;
  }

  async quickDemoLogin(): Promise<StaffUser> {
    const admin = await this.ensureDefaultAdmin();
    const expiresAt = new Date(this.clock().getTime() + SESSION_HOURS * 3600_000).toISOString();
    this.kv.set<Session>('session', { userId: admin.id, expiresAt });
    this.audit(admin, 'auth.login', 'staff', admin.id, 'Login instan demo');
    return admin;
  }

  async signIn(email: string, password: string) {
    const e = email.trim().toLowerCase();
    let user = this.list<StaffUser>('staff').find((s) => s.email === e);

    // Auto-provision default admin if friend logs in on a new device with demo credentials
    if (!user && e === 'admin@solefulsoaks.id' && password === 'admin12345') {
      user = await this.ensureDefaultAdmin();
    }

    const cred = user && this.list<Credential>('credentials').find((c) => c.userId === user.id);
    const isPlainMatch = Boolean(user?.plainPassword && user.plainPassword !== '••••••' && user.plainPassword === password);
    const isDefaultAdminMatch = (e === 'admin@solefulsoaks.id' && password === 'admin12345' && (!user?.plainPassword || user.plainPassword === 'admin12345'));
    const ok = isDefaultAdminMatch || isPlainMatch || (!!cred && (await hashPassword(password, cred.salt)) === cred.hash);
    if (!user || !ok) {
      this.audit(null, 'auth.failed', 'staff', null, `Login gagal untuk ${e}`, 'warning');
      throw new Error('Email atau kata sandi salah.');
    }
    if (!user.active) throw new Error('Akun dinonaktifkan. Hubungi admin.');
    this.kv.set<Session>('session', { userId: user.id, expiresAt: new Date(this.clock().getTime() + SESSION_HOURS * 3600_000).toISOString() });
    this.audit(user, 'auth.login', 'staff', user.id, 'Login berhasil');
    return user;
  }

  async signOut() {
    this.kv.set('session', null);
  }

  async currentUser() {
    const s = this.kv.get<Session | null>('session');
    if (!s || s.expiresAt < this.now()) return null;
    const u = this.list<StaffUser>('staff').find((x) => x.id === s.userId);
    return u && u.active ? u : null;
  }

  async listStaff() {
    await this.requireStaff();
    const staff = this.list<StaffUser>('staff');
    let changed = false;
    for (const s of staff) {
      if (!s.plainPassword) {
        if (s.email === 'admin@solefulsoaks.id') s.plainPassword = 'admin12345';
        else s.plainPassword = '••••••';
        changed = true;
      }
    }
    if (changed) this.save('staff', staff);
    return staff;
  }

  async createStaff(input: { name: string; email: string; password: string; role: Role }) {
    const me = await this.requireStaff();
    if (me.role !== 'admin') {
      throw new Error('Hanya Administrator yang dapat menambah akun pegawai baru.');
    }
    const u = await this.insertStaff(input);
    this.audit(me, 'staff.create', 'staff', u.id, `Akun ${u.email} dibuat`);
    return u;
  }

  async updateStaff(id: ID, patch: Partial<Pick<StaffUser, 'name' | 'email' | 'role' | 'active'>>) {
    const me = await this.requireStaff();
    const rows = this.list<StaffUser>('staff');
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) throw new Error('Akun tidak ditemukan.');
    if (me.role !== 'admin' && rows[i].role === 'admin') {
      throw new Error('Staff tidak memiliki izin untuk mengubah atau menonaktifkan akun Admin.');
    }
    if (me.role !== 'admin' && patch.role === 'admin') {
      throw new Error('Staff tidak memiliki izin untuk memberikan role Admin.');
    }
    if (patch.active === false && id === me.id) throw new Error('Tidak dapat menonaktifkan akun sendiri.');

    const normalizedPatch: Partial<StaffUser> = { ...patch };
    if (patch.name !== undefined) {
      normalizedPatch.name = req(patch.name, 'Nama wajib diisi.');
    }
    if (patch.email !== undefined) {
      const cleanEmail = validEmail(patch.email);
      if (rows.some((r) => r.id !== id && r.email === cleanEmail)) {
        throw new Error('Username / email sudah digunakan akun lain.');
      }
      normalizedPatch.email = cleanEmail;
    }

    rows[i] = { ...rows[i], ...normalizedPatch };
    if (!rows.some((r) => r.active)) throw new Error('Minimal harus ada satu akun aktif.');
    this.save('staff', rows);
    this.audit(me, 'staff.update', 'staff', id, JSON.stringify(normalizedPatch));
    return rows[i];
  }

  async changePassword(id: ID, newPassword: string) {
    const me = await this.requireStaff();
    validatePassword(newPassword);
    const staff = this.list<StaffUser>('staff');
    const u = staff.find((x) => x.id === id);
    const creds = this.list<Credential>('credentials');
    const c = creds.find((x) => x.userId === id);
    if (!u && !c) throw new Error('Akun tidak ditemukan.');
    if (me.role !== 'admin' && u?.role === 'admin') {
      throw new Error('Staff tidak memiliki izin untuk mengubah kata sandi akun Admin.');
    }

    const salt = randomSalt();
    const hash = await hashPassword(newPassword, salt);
    if (c) {
      c.salt = salt;
      c.hash = hash;
    } else {
      creds.push({ userId: id, salt, hash });
    }
    this.save('credentials', creds);

    if (u) {
      u.plainPassword = newPassword;
      this.save('staff', staff);
    }

    this.audit(me, 'staff.password', 'staff', id, 'Kata sandi diubah');
  }

  // ----------------------------------------------------------------- settings
  async getSettings(): Promise<Settings> {
    const s = this.kv.get<Settings>('settings')!;
    return { ...defaultSettings(this.now()), ...s };
  }

  async updateSettings(patch: Partial<Settings>) {
    const me = await this.requireStaff();
    const cur = await this.getSettings();
    const next: Settings = { ...cur, ...patch, updatedAt: this.now() };
    if (!Number.isFinite(next.dailyCapacity) || next.dailyCapacity < 0) throw new Error('Kapasitas harian tidak valid.');
    if (next.closedWeekdays.length >= 7) throw new Error('Minimal harus ada satu hari operasional.');
    if (!/^\d{2}:\d{2}$/.test(next.openTime) || !/^\d{2}:\d{2}$/.test(next.closeTime) || next.openTime >= next.closeTime)
      throw new Error('Jam operasional tidak valid.');
    if (next.whatsappNumber) next.whatsappNumber = normalizePhone(next.whatsappNumber);
    this.kv.set('settings', next);
    const changed = Object.keys(patch).filter((k) => JSON.stringify((cur as never)[k]) !== JSON.stringify((patch as never)[k]));
    this.audit(me, 'settings.update', 'settings', null, `Diubah: ${changed.join(', ') || '-'}`);
    return next;
  }

  // ------------------------------------------------------------------ catalog
  async listServices(includeInactive = false) {
    if (includeInactive) await this.requireStaff();
    const rows = this.list<Service>('services').sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    return includeInactive ? rows : rows.filter((r) => r.active);
  }

  async saveService(s: SaveInput<Service>) {
    const me = await this.requireStaff();
    req(s.name, 'Nama layanan wajib diisi.');
    if (s.priceMin < 0 || (s.priceMax != null && s.priceMax < s.priceMin)) throw new Error('Rentang harga tidak valid.');
    if (s.durationMinDays < 0 || s.durationMaxDays < s.durationMinDays) throw new Error('Rentang durasi tidak valid.');
    if (s.workloadWeight < 0) throw new Error('Bobot beban kerja tidak valid.');
    if (s.category === 'express' && !s.expressHours) throw new Error('Layanan express wajib memiliki target jam.');
    const row = this.upsert<Service>('services', s);
    this.audit(me, s.id ? 'service.update' : 'service.create', 'service', row.id, row.name);
    return row;
  }

  async deleteService(id: ID) {
    const me = await this.requireStaff();
    this.remove('services', id);
    // Orders keep their own snapshot; nothing else to update.
    this.audit(me, 'service.delete', 'service', id, 'Layanan dihapus (transaksi lama tetap menyimpan snapshot)');
  }

  async listProducts(includeInactive = false) {
    if (includeInactive) await this.requireStaff();
    const rows = this.list<Product>('products').sort((a, b) => a.name.localeCompare(b.name));
    return includeInactive ? rows : rows.filter((r) => r.active);
  }
  async saveProduct(p: SaveInput<Product>) {
    const me = await this.requireStaff();
    req(p.name, 'Nama produk wajib diisi.');
    if (!(p.price >= 0)) throw new Error('Harga tidak valid.');
    const row = this.upsert<Product>('products', p);
    this.audit(me, p.id ? 'product.update' : 'product.create', 'product', row.id, row.name);
    return row;
  }
  async deleteProduct(id: ID) {
    const me = await this.requireStaff();
    this.remove('products', id);
    this.audit(me, 'product.delete', 'product', id, '');
  }

  async listFragrances(includeInactive = false) {
    if (includeInactive) await this.requireStaff();
    const rows = this.list<Fragrance>('fragrances').sort((a, b) => a.name.localeCompare(b.name));
    return includeInactive ? rows : rows.filter((r) => r.active);
  }
  async saveFragrance(f: SaveInput<Fragrance>) {
    const me = await this.requireStaff();
    req(f.name, 'Nama pewangi wajib diisi.');
    const row = this.upsert<Fragrance>('fragrances', f);
    this.audit(me, f.id ? 'fragrance.update' : 'fragrance.create', 'fragrance', row.id, row.name);
    return row;
  }
  async deleteFragrance(id: ID) {
    const me = await this.requireStaff();
    this.remove('fragrances', id);
    this.audit(me, 'fragrance.delete', 'fragrance', id, '');
  }

  // ---------------------------------------------------------------- customers
  async listCustomers() {
    await this.requireStaff();
    return this.list<Customer>('customers').sort((a, b) => a.name.localeCompare(b.name));
  }
  async saveCustomer(c: SaveInput<Customer>) {
    const me = await this.requireStaff();
    const name = req(c.name, 'Nama pelanggan wajib diisi.');
    const rawPhone = (c.phone ?? '').trim();
    const isNoPhone = rawPhone === '-' || rawPhone === '';
    const phone = isNoPhone ? '-' : normalizePhone(rawPhone);
    if (!isNoPhone && (phone.length < 10 || phone.length > 15)) throw new Error('Nomor WhatsApp tidak valid.');
    if (!isNoPhone) {
      const dup = this.list<Customer>('customers').find((x) => x.phone === phone && x.id !== c.id);
      if (dup) throw new Error(`Nomor sudah terdaftar atas nama ${dup.name}.`);
    }
    const row = this.upsert<Customer>('customers', { ...c, name, phone });
    this.audit(me, c.id ? 'customer.update' : 'customer.create', 'customer', row.id, row.name);
    return row;
  }
  async deleteCustomer(id: ID) {
    const me = await this.requireStaff();
    const cust = this.list<Customer>('customers').find((c) => c.id === id);
    if (
      this.list<Order>('orders').some(
        (o) => o.customerId === id || (cust && cust.phone !== '-' && o.customerPhone === cust.phone),
      )
    )
      throw new Error('Pelanggan memiliki riwayat pesanan sehingga tidak dapat dihapus.');
    this.remove('customers', id);
    this.audit(me, 'customer.delete', 'customer', id, '');
  }

  // ------------------------------------------------------------------- orders
  async listOrders() {
    await this.requireStaff();
    return this.list<Order>('orders').sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  }

  async getOrder(id: ID) {
    await this.requireStaff();
    return this.list<Order>('orders').find((o) => o.id === id) ?? null;
  }

  private resolveCustomer(input: OrderInput['customer']): Customer {
    const name = req(input.name, 'Nama pelanggan wajib diisi.');
    const rawPhone = (input.phone ?? '').trim();
    const isNoPhone = rawPhone === '-' || rawPhone === '';
    const phone = isNoPhone ? '-' : normalizePhone(rawPhone);
    if (!isNoPhone && (phone.length < 10 || phone.length > 15)) throw new Error('Nomor WhatsApp pelanggan tidak valid.');
    const rows = this.list<Customer>('customers');
    const now = this.now();
    let c = (input.id && rows.find((r) => r.id === input.id)) || (!isNoPhone ? rows.find((r) => r.phone === phone) : undefined);
    if (c) {
      if (c.name !== name || c.phone !== phone) {
        if (!isNoPhone) {
          const clash = rows.find((r) => r.phone === phone && r.id !== c!.id);
          if (clash) throw new Error(`Nomor sudah terdaftar atas nama ${clash.name}.`);
        }
        c = { ...c, name, phone, updatedAt: now };
        this.save('customers', rows.map((r) => (r.id === c!.id ? c! : r)));
      }
      return c;
    }
    const created: Customer = { id: uid(), name, phone, notes: '', createdAt: now, updatedAt: now };
    rows.push(created);
    this.save('customers', rows);
    return created;
  }

  private validateOrderInput(input: OrderInput) {
    req(input.itemType, 'Jenis barang wajib diisi.');
    if (!input.services.length) throw new Error('Pilih minimal satu layanan.');
    for (const l of input.services) if (!(l.price >= 0)) throw new Error(`Harga "${l.name}" tidak valid.`);
    for (const p of input.products) {
      if (!(p.qty >= 1) || !Number.isInteger(p.qty)) throw new Error(`Kuantitas "${p.name}" tidak valid.`);
      if (!(p.unitPrice >= 0)) throw new Error(`Harga "${p.name}" tidak valid.`);
    }
    if (input.payment.status === 'lunas' && !input.payment.confirmed)
      throw new Error('Konfirmasi bahwa pembayaran penuh sudah diterima sebelum menandai lunas.');
    if (!['tunai', 'qris'].includes(input.payment.method)) throw new Error('Metode pembayaran tidak valid.');
    if (input.estimate.source === 'manual' && !input.estimate.estimatedAt) throw new Error('Estimasi manual wajib diisi.');
  }

  private fragranceName(id: ID | null): string {
    if (!id) return '';
    return this.list<Fragrance>('fragrances').find((f) => f.id === id)?.name ?? '';
  }

  private addEstimateHistory(orderId: ID, previousAt: string | null, newAt: string | null, source: 'auto' | 'manual', reason: string, me: StaffUser) {
    const rows = this.list<EstimateHistoryEntry>('estimateHistory');
    rows.push({ id: uid(), orderId, previousAt, newAt, source, reason, at: this.now(), byId: me.id, byName: me.name });
    this.save('estimateHistory', rows);
  }

  private addStatusHistory(orderId: ID, from: OrderStatus | null, to: OrderStatus, note: string, me: StaffUser) {
    const rows = this.list<StatusHistoryEntry>('statusHistory');
    rows.push({ id: uid(), orderId, from, to, note, at: this.now(), byId: me.id, byName: me.name });
    this.save('statusHistory', rows);
  }

  async createOrder(input: OrderInput) {
    const me = await this.requireStaff();
    this.validateOrderInput(input);
    const customer = this.resolveCustomer(input.customer);
    const orders = this.list<Order>('orders');
    const codes = new Set(orders.map((o) => o.code));
    let code = generateCode();
    while (codes.has(code)) code = generateCode();
    const now = this.now();
    const products = input.products.map((p) => ({ ...p, subtotal: p.unitPrice * p.qty }));
    const items = input.items && input.items.length > 0
      ? input.items.map((it) => ({
          ...it,
          id: it.id || uid(),
          services: it.services.map((s) => ({ ...s })),
        }))
      : undefined;
    const order: Order = {
      id: uid(),
      code,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      items,
      itemType: input.itemType.trim(),
      brand: input.brand.trim(),
      model: input.model.trim(),
      color: input.color.trim(),
      conditionNotes: input.conditionNotes.trim(),
      services: input.services.map((s) => ({ ...s })),
      products,
      fragranceId: input.fragranceId,
      fragranceName: input.fragranceName?.trim() || this.fragranceName(input.fragranceId),
      receivedAt: input.receivedAt || now,
      estimatedEarliestAt: input.estimate.earliestAt,
      estimatedAt: input.estimate.estimatedAt,
      estimateSource: input.estimate.source,
      completedAt: null,
      pickedUpAt: null,
      status: 'menunggu',
      total: computeTotal(input.services, products),
      payment: {
        method: input.payment.method,
        status: input.payment.status,
        paidAt: input.payment.status === 'lunas' ? input.payment.paidAt || now : null,
        recordedById: me.id,
        recordedByName: me.name,
      },
      internalNotes: input.internalNotes.trim(),
      createdById: me.id,
      createdAt: now,
      updatedAt: now,
    };
    orders.push(order);
    this.save('orders', orders);
    this.addStatusHistory(order.id, null, 'menunggu', 'Pesanan diterima', me);
    if (input.estimate.source === 'manual') {
      this.addEstimateHistory(order.id, input.estimate.autoAt, order.estimatedAt, 'manual', input.estimate.reason || 'Penyesuaian manual saat input', me);
    } else {
      this.addEstimateHistory(order.id, null, order.estimatedAt, 'auto', 'Estimasi otomatis saat input', me);
    }
    this.audit(me, 'order.create', 'order', order.id, `Pesanan ${order.code} dibuat, total ${order.total}`);
    this.audit(me, 'payment.record', 'order', order.id, `${order.payment.status} via ${order.payment.method}, total ${order.total}`);
    return order;
  }

  async updateOrder(id: ID, input: OrderInput) {
    const me = await this.requireStaff();
    this.validateOrderInput(input);
    const orders = this.list<Order>('orders');
    const i = orders.findIndex((o) => o.id === id);
    if (i < 0) throw new Error('Pesanan tidak ditemukan.');
    const prev = orders[i];
    const customer = this.resolveCustomer(input.customer);
    const products = input.products.map((p) => ({ ...p, subtotal: p.unitPrice * p.qty }));
    const items = input.items && input.items.length > 0
      ? input.items.map((it) => ({
          ...it,
          id: it.id || uid(),
          services: it.services.map((s) => ({ ...s })),
        }))
      : undefined;
    const total = computeTotal(input.services, products);
    const paymentChanged =
      prev.payment.method !== input.payment.method || prev.payment.status !== input.payment.status || prev.total !== total;
    const next: Order = {
      ...prev,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      items,
      itemType: input.itemType.trim(),
      brand: input.brand.trim(),
      model: input.model.trim(),
      color: input.color.trim(),
      conditionNotes: input.conditionNotes.trim(),
      services: input.services.map((s) => ({ ...s })),
      products,
      fragranceId: input.fragranceId,
      fragranceName: input.fragranceName?.trim() || (input.fragranceId === prev.fragranceId ? prev.fragranceName : this.fragranceName(input.fragranceId)),
      receivedAt: input.receivedAt || prev.receivedAt,
      estimatedEarliestAt: input.estimate.earliestAt,
      estimatedAt: input.estimate.estimatedAt,
      estimateSource: input.estimate.source,
      total,
      payment: paymentChanged
        ? {
            method: input.payment.method,
            status: input.payment.status,
            paidAt: input.payment.status === 'lunas' ? input.payment.paidAt || prev.payment.paidAt || this.now() : null,
            recordedById: me.id,
            recordedByName: me.name,
          }
        : prev.payment,
      internalNotes: input.internalNotes.trim(),
      updatedAt: this.now(),
    };
    orders[i] = next;
    this.save('orders', orders);
    if (prev.estimatedAt !== next.estimatedAt) {
      this.addEstimateHistory(id, prev.estimatedAt, next.estimatedAt, input.estimate.source, input.estimate.reason || 'Diubah saat edit pesanan', me);
    }
    if (paymentChanged) this.audit(me, 'payment.update', 'order', id, `${next.payment.status} via ${next.payment.method}, total ${prev.total} -> ${total}`);
    this.audit(me, 'order.update', 'order', id, `Pesanan ${next.code} diperbarui`);
    return next;
  }

  async deleteOrder(id: ID) {
    const me = await this.requireStaff();
    const order = this.list<Order>('orders').find((o) => o.id === id);
    if (!order) throw new Error('Pesanan tidak ditemukan.');
    this.remove('orders', id);
    this.audit(me, 'order.delete', 'order', id, `Pesanan ${order.code} dihapus`, 'warning');
  }

  async updateStatus(id: ID, to: OrderStatus, note: string) {
    const me = await this.requireStaff();
    if (!ORDER_STATUSES.includes(to)) throw new Error('Status tidak valid.');
    const orders = this.list<Order>('orders');
    const i = orders.findIndex((o) => o.id === id);
    if (i < 0) throw new Error('Pesanan tidak ditemukan.');
    const prev = orders[i];
    if (prev.status === to) return prev;
    const now = this.now();
    const o = { ...prev, status: to, updatedAt: now };
    if (to === 'selesai') {
      o.completedAt = o.completedAt ?? now;
      o.pickedUpAt = null;
    } else if (to === 'diambil') {
      o.completedAt = o.completedAt ?? now;
      o.pickedUpAt = now;
    } else {
      o.completedAt = null;
      o.pickedUpAt = null;
    }
    orders[i] = o;
    this.save('orders', orders);
    this.addStatusHistory(id, prev.status, to, note.trim(), me);
    this.audit(me, 'order.status', 'order', id, `${prev.code}: ${prev.status} -> ${to}`);
    return o;
  }

  async adjustEstimate(id: ID, input: { estimatedAt: string; earliestAt?: string | null; reason: string }) {
    const me = await this.requireStaff();
    req(input.reason, 'Alasan perubahan estimasi wajib diisi.');
    if (!input.estimatedAt || Number.isNaN(Date.parse(input.estimatedAt))) throw new Error('Tanggal estimasi tidak valid.');
    const orders = this.list<Order>('orders');
    const i = orders.findIndex((o) => o.id === id);
    if (i < 0) throw new Error('Pesanan tidak ditemukan.');
    const prev = orders[i];
    orders[i] = {
      ...prev,
      estimatedAt: input.estimatedAt,
      estimatedEarliestAt: input.earliestAt === undefined ? null : input.earliestAt,
      estimateSource: 'manual',
      updatedAt: this.now(),
    };
    this.save('orders', orders);
    this.addEstimateHistory(id, prev.estimatedAt, input.estimatedAt, 'manual', input.reason.trim(), me);
    this.audit(me, 'order.estimate', 'order', id, `${prev.estimatedAt ?? '-'} -> ${input.estimatedAt}`);
    return orders[i];
  }

  async recordPayment(id: ID, input: PaymentInput & { total?: number }) {
    const me = await this.requireStaff();
    if (input.status === 'lunas' && !input.confirmed) throw new Error('Konfirmasi bahwa pembayaran penuh sudah diterima sebelum menandai lunas.');
    const orders = this.list<Order>('orders');
    const i = orders.findIndex((o) => o.id === id);
    if (i < 0) throw new Error('Pesanan tidak ditemukan.');
    const prev = orders[i];
    orders[i] = {
      ...prev,
      payment: {
        method: input.method,
        status: input.status,
        paidAt: input.status === 'lunas' ? input.paidAt || this.now() : null,
        recordedById: me.id,
        recordedByName: me.name,
      },
      updatedAt: this.now(),
    };
    this.save('orders', orders);
    this.audit(me, 'payment.update', 'order', id, `${prev.payment.status}/${prev.payment.method} -> ${input.status}/${input.method}`);
    return orders[i];
  }

  async statusHistory(orderId: ID) {
    await this.requireStaff();
    return this.list<StatusHistoryEntry>('statusHistory').filter((h) => h.orderId === orderId).sort((a, b) => a.at.localeCompare(b.at));
  }

  async estimateHistory(orderId: ID) {
    await this.requireStaff();
    return this.list<EstimateHistoryEntry>('estimateHistory').filter((h) => h.orderId === orderId).sort((a, b) => a.at.localeCompare(b.at));
  }

  // ------------------------------------------------------------ announcements
  async listAnnouncements() {
    await this.requireStaff();
    return this.list<Announcement>('announcements').sort((a, b) => b.publishAt.localeCompare(a.publishAt));
  }

  async listPublicAnnouncements() {
    const now = this.now();
    return this.list<Announcement>('announcements')
      .filter((a) => a.status === 'published' && a.publishAt <= now && (!a.expiresAt || a.expiresAt > now))
      .sort((a, b) => Number(b.important) - Number(a.important) || b.publishAt.localeCompare(a.publishAt));
  }

  async saveAnnouncement(a: SaveInput<Announcement>) {
    const me = await this.requireStaff();
    req(a.title, 'Judul wajib diisi.');
    req(a.body, 'Isi pengumuman wajib diisi.');
    if (a.expiresAt && a.expiresAt <= a.publishAt) throw new Error('Tanggal kedaluwarsa harus setelah tanggal publikasi.');
    const row = this.upsert<Announcement>('announcements', a);
    this.audit(me, a.id ? 'announcement.update' : 'announcement.create', 'announcement', row.id, `${row.title} (${row.status})`);
    return row;
  }

  async deleteAnnouncement(id: ID) {
    const me = await this.requireStaff();
    this.remove('announcements', id);
    this.audit(me, 'announcement.delete', 'announcement', id, '');
  }

  // ----------------------------------------------------------------- tracking
  private trackLimited(): boolean {
    const cutoff = this.clock().getTime() - TRACK_WINDOW_MS;
    const fails = (this.kv.get<number[]>('trackFailures') ?? []).filter((t) => t > cutoff);
    this.kv.set('trackFailures', fails);
    return fails.length >= TRACK_MAX_FAILURES;
  }
  private trackFail() {
    const fails = this.kv.get<number[]>('trackFailures') ?? [];
    fails.push(this.clock().getTime());
    this.kv.set('trackFailures', fails.slice(-50));
  }

  private findTrackable(code: string, phoneSuffix: string | undefined, settings: Settings): Order | null {
    const norm = normalizeCode(code);
    if (!norm) return null;
    const order = this.list<Order>('orders').find((o) => o.code === norm);
    if (!order) return null;
    if (settings.trackingRequirePhoneSuffix) {
      const suf = (phoneSuffix ?? '').replace(/\D/g, '');
      if (suf.length !== 4 || !String(order.customerPhone ?? '').endsWith(suf)) return null;
    }
    return order;
  }

  async trackOrder(code: string, phoneSuffix?: string): Promise<TrackResult> {
    if (this.trackLimited())
      return { ok: false, error: 'rate_limited', message: 'Terlalu banyak percobaan. Silakan coba lagi dalam 15 menit.' };
    if (!normalizeCode(code)) {
      this.trackFail();
      return { ok: false, error: 'invalid', message: 'Format kode pesanan tidak valid. Contoh: SS-7K3QX-9MPRA.' };
    }
    const settings = await this.getSettings();
    const order = this.findTrackable(code, phoneSuffix, settings);
    if (!order) {
      this.trackFail();
      return { ok: false, error: 'not_found', message: 'Pesanan tidak ditemukan. Periksa kembali kode pesanan Anda atau hubungi customer service.' };
    }
    return { ok: true, order: this.toPublic(order) };
  }

  private toPublic(o: Order): PublicOrderView {
    const timeline = this.list<StatusHistoryEntry>('statusHistory')
      .filter((h) => h.orderId === o.id)
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((h) => ({ status: h.to, at: h.at }));
    const deliveryMatch = o.internalNotes?.match(/Layanan:\s*([^|]+)/i)?.[1]?.trim();
    const deliveryInfo =
      deliveryMatch ||
      (o.internalNotes?.includes('Antar-Jemput') || o.internalNotes?.includes('Antar Jemput')
        ? 'Layanan Antar-Jemput'
        : 'Diantar Sendiri (Drop-off)');
    return {
      code: o.code,
      customerDisplayName: maskName(o.customerName),
      items: o.items?.map((it) => ({
        id: it.id,
        itemType: it.itemType,
        brand: it.brand,
        model: it.model,
        color: it.color,
        conditionNotes: it.conditionNotes,
        services: it.services.map((s) => ({ name: s.name, category: s.category, price: s.price })),
      })),
      itemType: o.itemType,
      brand: o.brand,
      model: o.model,
      color: o.color,
      services: o.services.map((s) => ({ name: s.name, category: s.category, price: s.price })),
      products: o.products.map((p) => ({ name: p.name, qty: p.qty, subtotal: p.subtotal })),
      fragranceName: o.fragranceName,
      deliveryInfo,
      receivedAt: o.receivedAt,
      estimatedEarliestAt: o.estimatedEarliestAt,
      estimatedAt: o.estimatedAt,
      completedAt: o.completedAt,
      pickedUpAt: o.pickedUpAt,
      status: o.status,
      timeline,
      total: o.total,
      paymentMethod: o.payment.method,
      paymentStatus: o.payment.status,
      paidAt: o.payment.paidAt,
    };
  }

  // -------------------------------------------------------------------- audit
  async listAudit(limit = 300) {
    await this.requireStaff();
    return this.list<AuditLog>('audit').slice(0, limit);
  }
}
