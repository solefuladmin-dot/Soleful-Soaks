// Repository implementation using Google Sheets via Google Apps Script Web App.
// Stores all business data (orders, services, staff, announcements, settings)
// in Google Spreadsheet, with local caching for instant UX and offline tolerance.

import type {
  Announcement,
  Customer,
  DeliveryOption,
  Fragrance,
  ID,
  Order,
  OrderItem,
  OrderProductLine,
  OrderServiceLine,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Product,
  Role,
  Service,
  ServiceCategory,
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
import { LocalRepo } from '../local/localRepo';
import type { BlobStore, KV } from '../local/storage';
import { normalizePhone } from '../../lib/format';

interface SheetPayload {
  action: string;
  token?: string;
  [key: string]: unknown;
}

interface AuthScriptResponse {
  ok: boolean;
  error?: string;
  message?: string;
  token?: string;
  expiresAt?: string;
  user?: StaffUser;
}

const VALID_CATEGORIES = new Set<string>(['main', 'express', 'additional', 'other']);
const TOKEN_KV_KEY = 'sheet_auth_token';
const HAS_STAFF_KV_KEY = 'sheet_has_staff';
const SYNC_INTERVAL_MS = 45_000;

export class SheetsRepo extends LocalRepo implements Repo {
  private sheetKv: KV;
  private scriptUrl: string;
  private syncPromise: Promise<void> | null = null;
  private lastSyncAt = 0;
  private fullHistoryLoaded = false;
  private archivedOrdersAvailable = false;

  constructor(kv: KV, blobs: BlobStore, scriptUrl: string) {
    super(kv, blobs);
    this.sheetKv = kv;
    this.scriptUrl = scriptUrl;
    // Initial sync in background (only pulls public data when logged out)
    void this.syncFromSheet();
  }

  private getAuthToken(): string {
    return this.sheetKv.get<string>(TOKEN_KV_KEY) || '';
  }

  private clearAuthSession() {
    this.sheetKv.set(TOKEN_KV_KEY, '');
    this.sheetKv.set('session', null);
  }

  private async callScript<T extends { ok?: boolean; error?: string } = { ok?: boolean; error?: string }>(
    payload: SheetPayload,
  ): Promise<T | null> {
    if (!this.scriptUrl) return null;
    try {
      const token = this.getAuthToken();
      const bodyPayload = token && !payload.token ? { ...payload, token } : payload;
      const res = await fetch(this.scriptUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify(bodyPayload),
      });
      const json = (await res.json()) as T;
      if (json && json.error === 'UNAUTHORIZED') {
        this.clearAuthSession();
      }
      return json;
    } catch (err) {
      console.warn('Sheets API request error:', err);
      return null;
    }
  }

  private normalizeOrderRow(o: Record<string, unknown>): Order | null {
    let raw: Record<string, unknown> = o;
    if (o._rawJson && typeof o._rawJson === 'object') {
      raw = o._rawJson as Record<string, unknown>;
    } else if (o._rawJson && typeof o._rawJson === 'string') {
      try {
        const parsed = JSON.parse(o._rawJson);
        if (parsed && typeof parsed === 'object') {
          raw = parsed as Record<string, unknown>;
        }
      } catch {}
    }

    const id = String(raw.id || o._id || '').trim();
    const code = String(raw.code || o['No Resi'] || '').trim();
    if (!id || !code) return null;

    const nowIso = new Date().toISOString();
    const rawPhone = raw.customerPhone ?? o['No WhatsApp'] ?? '-';
    const customerPhone = rawPhone === '' || rawPhone == null ? '-' : String(rawPhone);
    const customerName = String(raw.customerName ?? o['Nama Pelanggan'] ?? 'Pelanggan');
    const total = Number(raw.total ?? o['Total Biaya']) || 0;
    const rawStatus = String(raw.status || o['Status Pengerjaan'] || 'menunggu');
    const status: OrderStatus = ORDER_STATUSES.includes(rawStatus as OrderStatus)
      ? (rawStatus as OrderStatus)
      : 'menunggu';
    const createdAt = String(raw.createdAt || raw.receivedAt || nowIso);
    const receivedAt = String(raw.receivedAt || createdAt);
    const updatedAt = String(raw.updatedAt || createdAt);

    let payment: Order['payment'];
    if (raw.payment && typeof raw.payment === 'object') {
      const p = raw.payment as Record<string, unknown>;
      payment = {
        method: (p.method === 'qris' ? 'qris' : 'tunai') as PaymentMethod,
        status: (p.status === 'lunas' ? 'lunas' : 'belum_lunas') as PaymentStatus,
        paidAt: p.paidAt ? String(p.paidAt) : null,
        recordedById: p.recordedById ? String(p.recordedById) : null,
        recordedByName: String(p.recordedByName || 'Staff'),
      };
    } else {
      const payStr = String(o['Status Pembayaran'] || '').toLowerCase();
      payment = {
        method: (payStr.includes('qris') ? 'qris' : 'tunai') as PaymentMethod,
        status: (payStr.includes('lunas') && !payStr.includes('belum') ? 'lunas' : 'belum_lunas') as PaymentStatus,
        paidAt: null,
        recordedById: null,
        recordedByName: 'Staff',
      };
    }

    return {
      id,
      code,
      customerId: String(raw.customerId || `cust-${id}`),
      customerName,
      customerPhone,
      items: Array.isArray(raw.items) ? (raw.items as OrderItem[]) : undefined,
      itemType: String(raw.itemType || 'Sepatu'),
      brand: String(raw.brand ?? o['Merek Sepatu'] ?? '-'),
      model: String(raw.model ?? o['Model Sepatu'] ?? '-'),
      color: String(raw.color || ''),
      conditionNotes: String(raw.conditionNotes ?? o['Kondisi Sepatu'] ?? ''),
      services: Array.isArray(raw.services) ? (raw.services as OrderServiceLine[]) : [],
      products: Array.isArray(raw.products) ? (raw.products as OrderProductLine[]) : [],
      fragranceId: raw.fragranceId ? String(raw.fragranceId) : null,
      fragranceName: String(raw.fragranceName ?? o['Parfum'] ?? ''),
      receivedAt,
      estimatedEarliestAt: raw.estimatedEarliestAt ? String(raw.estimatedEarliestAt) : null,
      estimatedAt: raw.estimatedAt ? String(raw.estimatedAt) : null,
      estimateSource: raw.estimateSource === 'manual' ? 'manual' : 'auto',
      completedAt: raw.completedAt ? String(raw.completedAt) : null,
      pickedUpAt: raw.pickedUpAt ? String(raw.pickedUpAt) : null,
      status,
      total,
      payment,
      internalNotes: String(raw.internalNotes ?? o['Catatan Kasir'] ?? ''),
      createdById: raw.createdById ? String(raw.createdById) : null,
      createdAt,
      updatedAt,
    };
  }

  private reconstructOrderRelations(parsedOrders: Order[], sheetCustomers?: Customer[]) {
    const baseCustomers = sheetCustomers ?? [];
    const byId = new Map<string, Customer>();
    const byPhone = new Map<string, Customer>();

    for (const c of baseCustomers) {
      const normPhone = c.phone && c.phone !== '-' ? normalizePhone(c.phone) : '-';
      const normalized: Customer = { ...c, phone: normPhone || '-' };
      if (byId.has(normalized.id)) continue;
      if (normalized.phone !== '-' && byPhone.has(normalized.phone)) continue;
      byId.set(normalized.id, normalized);
      if (normalized.phone !== '-') {
        byPhone.set(normalized.phone, normalized);
      }
    }

    for (const ord of parsedOrders) {
      const normPhone = ord.customerPhone && ord.customerPhone !== '-' ? normalizePhone(ord.customerPhone) : '-';
      const hasById = Boolean(ord.customerId && byId.has(ord.customerId));
      const hasByPhone = Boolean(normPhone && normPhone !== '-' && byPhone.has(normPhone));
      if (!hasById && !hasByPhone) {
        const newCust: Customer = {
          id: ord.customerId || `cust-${ord.id}`,
          name: ord.customerName,
          phone: normPhone || '-',
          notes: '',
          createdAt: ord.createdAt,
          updatedAt: ord.updatedAt,
        };
        byId.set(newCust.id, newCust);
        if (newCust.phone !== '-') {
          byPhone.set(newCust.phone, newCust);
        }
        void this.callScript({ action: 'saveCustomer', customer: newCust });
      }
    }

    this.sheetKv.set('customers', Array.from(byId.values()));

    const existingHistory = this.sheetKv.get<StatusHistoryEntry[]>('statusHistory') ?? [];
    const histOrderIds = new Set(existingHistory.map((h) => h.orderId));
    let histChanged = false;
    for (const ord of parsedOrders) {
      if (!histOrderIds.has(ord.id)) {
        existingHistory.push({
          id: `hist-${ord.id}-init`,
          orderId: ord.id,
          from: null,
          to: 'menunggu',
          note: 'Pesanan diterima',
          at: ord.receivedAt || ord.createdAt,
          byId: ord.createdById ?? null,
          byName: ord.payment?.recordedByName || 'Staff',
        });
        if (ord.status !== 'menunggu') {
          existingHistory.push({
            id: `hist-${ord.id}-${ord.status}`,
            orderId: ord.id,
            from: 'menunggu',
            to: ord.status,
            note: 'Sinkronisasi status',
            at: ord.updatedAt || ord.completedAt || ord.receivedAt,
            byId: ord.createdById ?? null,
            byName: ord.payment?.recordedByName || 'Staff',
          });
        }
        histChanged = true;
      }
    }
    if (histChanged) {
      this.sheetKv.set('statusHistory', existingHistory);
    }
  }

  /**
   * Pull data from Google Sheets into local cache.
   * Uses `readAll` when authenticated with a valid server token,
   * or `readPublic` (catalog, announcements, public settings only) for public visitors.
   */
  async syncFromSheet(opts?: { includeAllOrders?: boolean }): Promise<void> {
    if (!this.scriptUrl) return;
    if (this.syncPromise) return this.syncPromise;

    const wantAll = Boolean(opts?.includeAllOrders || this.fullHistoryLoaded);

    this.syncPromise = (async () => {
      try {
        const token = this.getAuthToken();
        const json = token
          ? await this.callScript<{ ok?: boolean; error?: string; data?: Record<string, unknown> }>({
              action: 'readAll',
              token,
              includeAllOrders: wantAll,
            })
          : await this.callScript<{ ok?: boolean; error?: string; data?: Record<string, unknown> }>({
              action: 'readPublic',
            });

        if (json && json.ok && json.data) {
          const { orders, services, staff, announcements, settings, customers, fragrances, products, hasStaff, hasArchivedOrders } = json.data;
          if (typeof hasStaff === 'boolean') {
            this.sheetKv.set(HAS_STAFF_KV_KEY, hasStaff);
          }
          if (wantAll) {
            this.fullHistoryLoaded = true;
            this.archivedOrdersAvailable = false;
          } else if (typeof hasArchivedOrders === 'boolean') {
            this.archivedOrdersAvailable = hasArchivedOrders;
          }
          const nowIso = new Date().toISOString();

          if (token && Array.isArray(orders)) {
            const parsedOrders: Order[] = orders
              .map((o: Record<string, unknown>) => this.normalizeOrderRow(o))
              .filter((o): o is Order => o !== null);
            this.sheetKv.set('orders', parsedOrders);

            const parsedCustomers: Customer[] = Array.isArray(customers)
              ? customers
                  .map((c: Record<string, unknown>, idx: number) => {
                    const rawPh = c.phone != null ? String(c.phone).trim() : '';
                    const phone = !rawPh || rawPh === '-' ? '-' : normalizePhone(rawPh);
                    return {
                      id: String(c.id || `cust-${idx}`),
                      name: String(c.name || '').trim(),
                      phone: phone || '-',
                      notes: String(c.notes || '').trim(),
                      createdAt: String(c.createdAt || nowIso),
                      updatedAt: String(c.updatedAt || c.createdAt || nowIso),
                    };
                  })
                  .filter((c) => c.name)
              : [];
            this.reconstructOrderRelations(parsedOrders, parsedCustomers);
          }

          if (Array.isArray(services)) {
            const parsedServices: Service[] = services
              .map((s: Record<string, unknown>, idx: number) => ({
                id: String(s.id || `svc-${idx}`),
                name: String(s.name || '').trim(),
                category: (VALID_CATEGORIES.has(String(s.category)) ? String(s.category) : 'main') as ServiceCategory,
                description: String(s.description || ''),
                terms: String(s.terms || ''),
                priceMin: Number(s.priceMin) || 0,
                priceMax: s.priceMax === '' || s.priceMax == null ? null : Number(s.priceMax),
                durationMinDays: Number(s.durationMinDays) || 0,
                durationMaxDays: Number(s.durationMaxDays) || 0,
                workloadWeight: Number(s.workloadWeight) || 1,
                expressHours: s.expressHours === '' || s.expressHours == null ? null : Number(s.expressHours),
                expressEligible: s.expressEligible === true || s.expressEligible === 'true',
                active: s.active !== false && s.active !== 'false',
                sortOrder: Number(s.sortOrder) || idx,
                createdAt: String(s.createdAt || nowIso),
                updatedAt: String(s.updatedAt || nowIso),
              }))
              .filter((s) => s.id && s.name);
            if (parsedServices.length >= 10) {
              this.sheetKv.set('services', parsedServices);
            } else if (token) {
              void (async () => {
                const fullServices = await super.listServices(true);
                for (const s of fullServices) {
                  await this.callScript({ action: 'saveService', service: s });
                }
              })();
            }
          }

          if (token && Array.isArray(staff) && staff.length > 0) {
            const prevStaff = this.sheetKv.get<StaffUser[]>('staff') ?? [];
            const parsedStaff: StaffUser[] = staff
              .map((st: Record<string, unknown>) => ({
                id: String(st.id || '').trim(),
                email: String(st.email || '').trim().toLowerCase(),
                name: String(st.name || '').trim(),
                role: (st.role === 'admin' ? 'admin' : 'staff') as Role,
                active: st.active !== false && st.active !== 'false',
                createdAt: String(st.createdAt || nowIso),
              }))
              .filter((st) => st.id && st.email);

            if (parsedStaff.length > 0) {
              const session = this.sheetKv.get<{ userId: string; expiresAt: string } | null>('session');
              if (session && !parsedStaff.some((s) => s.id === session.userId)) {
                const prevUser = prevStaff.find((s) => s.id === session.userId);
                const matched = prevUser && parsedStaff.find((s) => s.email === prevUser.email);
                if (matched) {
                  this.sheetKv.set('session', { ...session, userId: matched.id });
                }
              }
              this.sheetKv.set('staff', parsedStaff);
            }
          }

          if (Array.isArray(announcements)) {
            const parsedAnnouncements: Announcement[] = announcements
              .map((a: Record<string, unknown>) => ({
                id: String(a.id || '').trim(),
                title: String(a.title || '').trim(),
                body: String(a.body ?? a.content ?? '').trim(),
                category: String(a.category || 'promosi').trim(),
                publishAt: String(a.publishAt || a.createdAt || nowIso),
                expiresAt: a.expiresAt ? String(a.expiresAt) : null,
                status: (a.status === 'draft' ? 'draft' : 'published') as Announcement['status'],
                important: a.important === true || a.important === 'true' || (a.important === undefined && Boolean(a.active)),
                createdAt: String(a.createdAt || nowIso),
                updatedAt: String(a.updatedAt || a.createdAt || nowIso),
              }))
              .filter((a) => a.id && a.title);
            this.sheetKv.set('announcements', parsedAnnouncements);
          }

          if (settings && typeof settings === 'object' && Object.keys(settings).length > 0) {
            const cur = await super.getSettings();
            const rawSettings = settings as Record<string, unknown>;
            const normalizeTime = (val: unknown, fallback: string) => {
              const s = String(val || '').trim();
              if (/^\d{1,2}:\d{2}$/.test(s)) return s.padStart(5, '0');
              if (s.includes('T') && !s.startsWith('1899-')) {
                const d = new Date(s);
                if (!Number.isNaN(d.getTime())) {
                  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                }
              }
              return fallback;
            };
            const rawWa = rawSettings.whatsappNumber != null ? String(rawSettings.whatsappNumber).trim() : cur.whatsappNumber;
            const whatsappNumber = rawWa && rawWa.startsWith('8') ? '0' + rawWa : rawWa;
            const parsedDeliveryOptions: DeliveryOption[] | undefined = Array.isArray(rawSettings.deliveryOptions)
              ? rawSettings.deliveryOptions
                  .map((item, idx) => {
                    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
                    const title = String(obj.title || '').trim();
                    const key = String(obj.key || `del-${idx}`).trim();
                    const sub = obj.sub ? String(obj.sub).trim() : undefined;
                    const extraFee = Math.max(0, Number(obj.extraFee) || 0);
                    const minShoesRaw = Number(obj.minShoes);
                    const minShoes = Number.isFinite(minShoesRaw) && minShoesRaw > 0 ? Math.floor(minShoesRaw) : undefined;
                    return { key, title, sub, extraFee, minShoes };
                  })
                  .filter((d) => d.key && d.title)
              : undefined;
            const merged: Settings = {
              ...cur,
              ...(rawSettings as Partial<Settings>),
              openTime: normalizeTime(rawSettings.openTime, cur.openTime),
              closeTime: normalizeTime(rawSettings.closeTime, cur.closeTime),
              dailyCapacity: Number(rawSettings.dailyCapacity ?? cur.dailyCapacity) || cur.dailyCapacity,
              estimateHorizonDays: Number(rawSettings.estimateHorizonDays ?? cur.estimateHorizonDays) || cur.estimateHorizonDays,
              priceDisclaimer:
                rawSettings.priceDisclaimer != null && String(rawSettings.priceDisclaimer).trim()
                  ? String(rawSettings.priceDisclaimer)
                  : cur.priceDisclaimer,
              deliveryTerms:
                rawSettings.deliveryTerms != null && String(rawSettings.deliveryTerms).trim()
                  ? String(rawSettings.deliveryTerms)
                  : cur.deliveryTerms,
              deliveryOptions:
                parsedDeliveryOptions && parsedDeliveryOptions.length > 0
                  ? parsedDeliveryOptions
                  : cur.deliveryOptions,
              trackingRequirePhoneSuffix:
                rawSettings.trackingRequirePhoneSuffix !== undefined
                  ? rawSettings.trackingRequirePhoneSuffix === true || rawSettings.trackingRequirePhoneSuffix === 'true'
                  : cur.trackingRequirePhoneSuffix,
              closedWeekdays: Array.isArray(rawSettings.closedWeekdays)
                ? rawSettings.closedWeekdays.map(Number)
                : cur.closedWeekdays,
              holidays: Array.isArray(rawSettings.holidays)
                ? rawSettings.holidays.map(String)
                : cur.holidays,
              whatsappNumber,
            };
            this.sheetKv.set('settings', merged);
          }

          if (Array.isArray(fragrances)) {
            const parsedFragrances: Fragrance[] = fragrances
              .map((f: Record<string, unknown>, idx: number) => {
                let name = String(f.name || '').trim();
                if (name === 'Vanila Latte') name = 'Vanilla Latte';
                if (name === 'Coffe') name = 'Coffee';
                return {
                  id: String(f.id || `frag-${idx}`),
                  name,
                  description: String(f.description || ''),
                  active: f.active !== false && f.active !== 'false',
                  createdAt: String(f.createdAt || nowIso),
                  updatedAt: String(f.updatedAt || nowIso),
                };
              })
              .filter((f) => f.id && f.name);
            if (parsedFragrances.length > 0) {
              this.sheetKv.set('fragrances', parsedFragrances);
            } else if (token) {
              void (async () => {
                const localFrags = await super.listFragrances(true);
                for (const fr of localFrags) {
                  await this.callScript({ action: 'saveFragrance', fragrance: fr });
                }
              })();
            }
          }

          if (Array.isArray(products)) {
            const parsedProducts: Product[] = products
              .map((p: Record<string, unknown>, idx: number) => {
                let name = String(p.name || '').trim();
                if (name.includes('Vanila Latte')) name = name.replace('Vanila Latte', 'Vanilla Latte');
                if (name.endsWith(' - Coffe')) name = name.replace(/ - Coffe$/, ' - Coffee');
                return {
                  id: String(p.id || `prod-${idx}`),
                  name,
                  description: String(p.description || ''),
                  price: Number(p.price) || 0,
                  active: p.active !== false && p.active !== 'false',
                  createdAt: String(p.createdAt || nowIso),
                  updatedAt: String(p.updatedAt || nowIso),
                };
              })
              .filter((p) => p.id && p.name);
            if (parsedProducts.length > 0) {
              this.sheetKv.set('products', parsedProducts);
            } else if (token) {
              void (async () => {
                const localProds = await super.listProducts(true);
                for (const pr of localProds) {
                  await this.callScript({ action: 'saveProduct', product: pr });
                }
              })();
            }
          }

          this.lastSyncAt = Date.now();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('solecare:sheet-synced'));
          }
        } else if (token) {
          await this.pushInitialDataToSheet();
        }
      } catch (err) {
        console.warn('Gagal sinkron dari Google Sheets, menggunakan cache lokal:', err);
      } finally {
        this.syncPromise = null;
      }
    })();

    return this.syncPromise;
  }

  private async pushInitialDataToSheet(): Promise<void> {
    try {
      const services = await super.listServices(true);
      for (const s of services) {
        await this.callScript({ action: 'saveService', service: s });
      }
      const fragrances = await super.listFragrances(true);
      for (const f of fragrances) {
        await this.callScript({ action: 'saveFragrance', fragrance: f });
      }
      const products = await super.listProducts(true);
      for (const p of products) {
        await this.callScript({ action: 'saveProduct', product: p });
      }
      const staff = await super.listStaff();
      for (const st of staff) {
        await this.callScript({ action: 'saveStaff', staff: st });
      }
      const announcements = await super.listAnnouncements();
      for (const a of announcements) {
        await this.callScript({ action: 'saveAnnouncement', announcement: a });
      }
      const settings = await super.getSettings();
      await this.callScript({ action: 'saveSettings', settings });
    } catch (e) {
      console.warn('Initial push to sheet error:', e);
    }
  }

  // -----------------------------------------------------------------
  // HELPER: Format Order agar kolom di Spreadsheet rapi & manusiawi
  // -----------------------------------------------------------------
  private formatOrderForSheet(order: Order) {
    const serviceNames = (order.services || []).map((s) => s.name).join(', ') || '-';
    const paymentStatus = order.payment
      ? `${order.payment.status.toUpperCase()} (${order.payment.method})`
      : 'BELUM BAYAR';

    return {
      code: order.code,
      'No Resi': order.code,
      'Nama Pelanggan': order.customerName || '-',
      'No WhatsApp': order.customerPhone || '-',
      'Total Biaya': order.total || 0,
      'Status Pengerjaan': order.status,
      'Status Pembayaran': paymentStatus,
      'Layanan': serviceNames,
      'Merek Sepatu': order.brand || '-',
      'Model Sepatu': order.model || '-',
      'Kondisi Sepatu': order.conditionNotes || '-',
      'Parfum': order.fragranceName || '-',
      'Catatan Kasir': order.internalNotes || '-',
      'Tanggal Masuk': order.createdAt ? new Date(order.createdAt).toLocaleString('id-ID') : '-',
      'Estimasi Selesai': order.estimatedAt ? new Date(order.estimatedAt).toLocaleString('id-ID') : '-',
      // Kolom sistem (disimpan di belakang untuk sinkronisasi internal)
      '_id': order.id,
      '_rawJson': JSON.stringify(order),
    };
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Auth (Server-verified session tokens)
  // -----------------------------------------------------------------
  override async needsSetup(): Promise<boolean> {
    if (this.sheetKv.get<boolean>(HAS_STAFF_KV_KEY) === undefined) {
      await this.syncFromSheet();
    }
    const hasStaff = this.sheetKv.get<boolean>(HAS_STAFF_KV_KEY);
    if (typeof hasStaff === 'boolean') {
      return !hasStaff;
    }
    const staff = this.sheetKv.get<StaffUser[]>('staff') ?? [];
    return staff.length === 0;
  }

  override async setupFirstAdmin(input: { name: string; email: string; password: string }): Promise<StaffUser> {
    const res = await this.callScript<AuthScriptResponse>({
      action: 'setupFirstAdmin',
      name: input.name,
      email: input.email,
      password: input.password,
    });
    if (res) {
      if (!res.ok || !res.token || !res.user) {
        throw new Error(res.message || 'Gagal membuat akun admin pertama.');
      }
      this.sheetKv.set(TOKEN_KV_KEY, res.token);
      this.sheetKv.set(HAS_STAFF_KV_KEY, true);
      this.sheetKv.set('session', { userId: res.user.id, expiresAt: res.expiresAt || new Date(Date.now() + 6 * 3600_000).toISOString() });
      const staff = this.sheetKv.get<StaffUser[]>('staff') ?? [];
      this.sheetKv.set('staff', [...staff.filter((s) => s.id !== res.user!.id), res.user]);
      await this.pushInitialDataToSheet();
      return res.user;
    }
    return super.setupFirstAdmin(input);
  }

  override async signIn(email: string, password: string): Promise<StaffUser> {
    const res = await this.callScript<AuthScriptResponse>({
      action: 'login',
      email,
      password,
    });
    if (res) {
      if (!res.ok || !res.token || !res.user) {
        throw new Error(res.message || 'Email atau kata sandi salah.');
      }
      this.sheetKv.set(TOKEN_KV_KEY, res.token);
      this.sheetKv.set(HAS_STAFF_KV_KEY, true);
      this.sheetKv.set('session', {
        userId: res.user.id,
        expiresAt: res.expiresAt || new Date(Date.now() + 6 * 3600_000).toISOString(),
      });
      const prevStaff = this.sheetKv.get<StaffUser[]>('staff') ?? [];
      const sanitizedUser: StaffUser = { ...res.user };
      this.sheetKv.set('staff', [...prevStaff.filter((s) => s.id !== sanitizedUser.id && s.email !== sanitizedUser.email), sanitizedUser]);
      await this.syncFromSheet();
      return sanitizedUser;
    }
    return super.signIn(email, password);
  }

  override async signOut(): Promise<void> {
    const token = this.getAuthToken();
    if (token) {
      void this.callScript({ action: 'logout', token });
    }
    this.clearAuthSession();
    await super.signOut();
  }

  override async currentUser(): Promise<StaffUser | null> {
    if (!this.getAuthToken()) return null;
    return super.currentUser();
  }

  hasArchivedOrders(): boolean {
    return this.archivedOrdersAvailable;
  }

  async loadFullOrderHistory(): Promise<void> {
    this.fullHistoryLoaded = true;
    this.archivedOrdersAvailable = false;
    if (this.syncPromise) {
      await this.syncPromise;
    }
    await this.syncFromSheet({ includeAllOrders: true });
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Orders
  // -----------------------------------------------------------------
  override async listOrders(): Promise<Order[]> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.listOrders();
  }

  override async getOrder(id: ID): Promise<Order | null> {
    if (Date.now() - this.lastSyncAt > 10_000) {
      void this.syncFromSheet();
    }
    const local = await super.getOrder(id);
    if (local) return local;
    await this.syncFromSheet();
    return super.getOrder(id);
  }

  override async createOrder(input: OrderInput): Promise<Order> {
    const order = await super.createOrder(input);
    this.lastSyncAt = Date.now();
    const customers = this.sheetKv.get<Customer[]>('customers') ?? [];
    const cust = customers.find((c) => c.id === order.customerId);
    if (cust) {
      void this.callScript({ action: 'saveCustomer', customer: cust });
    }
    void this.callScript({ action: 'saveOrder', order: this.formatOrderForSheet(order), code: order.code });
    return order;
  }

  override async updateOrder(id: ID, input: OrderInput): Promise<Order> {
    const order = await super.updateOrder(id, input);
    this.lastSyncAt = Date.now();
    const customers = this.sheetKv.get<Customer[]>('customers') ?? [];
    const cust = customers.find((c) => c.id === order.customerId);
    if (cust) {
      void this.callScript({ action: 'saveCustomer', customer: cust });
    }
    void this.callScript({ action: 'saveOrder', order: this.formatOrderForSheet(order), code: order.code });
    return order;
  }

  override async updateStatus(id: ID, to: OrderStatus, note: string): Promise<Order> {
    const order = await super.updateStatus(id, to, note);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveOrder', order: this.formatOrderForSheet(order), code: order.code });
    return order;
  }

  override async adjustEstimate(
    id: ID,
    input: { estimatedAt: string; earliestAt?: string | null; reason: string },
  ): Promise<Order> {
    const order = await super.adjustEstimate(id, input);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveOrder', order: this.formatOrderForSheet(order), code: order.code });
    return order;
  }

  override async recordPayment(id: ID, input: PaymentInput & { total?: number }): Promise<Order> {
    const order = await super.recordPayment(id, input);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveOrder', order: this.formatOrderForSheet(order), code: order.code });
    return order;
  }

  override async deleteOrder(id: ID): Promise<void> {
    const order = await super.getOrder(id);
    await super.deleteOrder(id);
    this.lastSyncAt = Date.now();
    if (order) {
      void this.callScript({ action: 'delete', table: 'orders', keyField: 'code', keyValue: order.code });
    }
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Services
  // -----------------------------------------------------------------
  override async listServices(includeInactive = false): Promise<Service[]> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.listServices(includeInactive);
  }

  override async saveService(s: SaveInput<Service>): Promise<Service> {
    const svc = await super.saveService(s);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveService', service: svc });
    return svc;
  }

  override async deleteService(id: ID): Promise<void> {
    await super.deleteService(id);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'delete', table: 'services', keyField: 'id', keyValue: id });
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Fragrances & Products
  // -----------------------------------------------------------------
  override async listFragrances(includeInactive = false): Promise<Fragrance[]> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.listFragrances(includeInactive);
  }

  override async saveFragrance(f: SaveInput<Fragrance>): Promise<Fragrance> {
    const frag = await super.saveFragrance(f);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveFragrance', fragrance: frag });
    return frag;
  }

  override async deleteFragrance(id: ID): Promise<void> {
    await super.deleteFragrance(id);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'delete', table: 'fragrances', keyField: 'id', keyValue: id });
  }

  override async listProducts(includeInactive = false): Promise<Product[]> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.listProducts(includeInactive);
  }

  override async saveProduct(p: SaveInput<Product>): Promise<Product> {
    const prod = await super.saveProduct(p);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveProduct', product: prod });
    return prod;
  }

  override async deleteProduct(id: ID): Promise<void> {
    await super.deleteProduct(id);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'delete', table: 'products', keyField: 'id', keyValue: id });
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Customers
  // -----------------------------------------------------------------
  override async listCustomers(): Promise<Customer[]> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.listCustomers();
  }

  override async saveCustomer(c: SaveInput<Customer>): Promise<Customer> {
    const cust = await super.saveCustomer(c);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveCustomer', customer: cust });
    return cust;
  }

  override async deleteCustomer(id: ID): Promise<void> {
    await super.deleteCustomer(id);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'delete', table: 'customers', keyField: 'id', keyValue: id });
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Staff & Password
  // -----------------------------------------------------------------
  override async listStaff(): Promise<StaffUser[]> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.listStaff();
  }

  override async createStaff(input: { name: string; email: string; password: string; role: Role }): Promise<StaffUser> {
    const user = await super.createStaff(input);
    this.lastSyncAt = Date.now();
    const { plainPassword: _omit, ...safeStaff } = user;
    void _omit;
    await this.callScript({
      action: 'saveStaff',
      staff: { ...safeStaff, password: input.password },
    });
    return safeStaff;
  }

  override async updateStaff(
    id: ID,
    patch: Partial<Pick<StaffUser, 'name' | 'email' | 'role' | 'active'>>,
  ): Promise<StaffUser> {
    const user = await super.updateStaff(id, patch);
    this.lastSyncAt = Date.now();
    const { plainPassword: _omit, ...safeStaff } = user;
    void _omit;
    const res = await this.callScript({ action: 'saveStaff', staff: safeStaff });
    if (res && !res.ok) {
      throw new Error((res as { message?: string }).message || 'Gagal memperbarui data pegawai di server.');
    }
    return safeStaff;
  }

  override async changePassword(id: ID, newPassword: string): Promise<void> {
    await super.changePassword(id, newPassword);
    this.lastSyncAt = Date.now();
    const res = await this.callScript({ action: 'changeStaffPassword', id, newPassword });
    if (res && !res.ok) {
      throw new Error((res as { message?: string }).message || 'Gagal memperbarui kata sandi di server.');
    }
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Announcements
  // -----------------------------------------------------------------
  override async listAnnouncements(): Promise<Announcement[]> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.listAnnouncements();
  }

  override async listPublicAnnouncements(): Promise<Announcement[]> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.listPublicAnnouncements();
  }

  override async saveAnnouncement(a: SaveInput<Announcement>): Promise<Announcement> {
    const ann = await super.saveAnnouncement(a);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveAnnouncement', announcement: ann });
    return ann;
  }

  override async deleteAnnouncement(id: ID): Promise<void> {
    await super.deleteAnnouncement(id);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'delete', table: 'announcements', keyField: 'id', keyValue: id });
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Settings
  // -----------------------------------------------------------------
  override async getSettings(): Promise<Settings> {
    if (Date.now() - this.lastSyncAt > SYNC_INTERVAL_MS) {
      void this.syncFromSheet();
    }
    return super.getSettings();
  }

  override async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const s = await super.updateSettings(patch);
    this.lastSyncAt = Date.now();
    void this.callScript({ action: 'saveSettings', settings: s });
    return s;
  }

  // -----------------------------------------------------------------
  // OVERRIDES: Public Tracking (Direct single-order lookup without exposing all orders)
  // -----------------------------------------------------------------
  override async trackOrder(code: string, phoneSuffix?: string): Promise<TrackResult> {
    const res = await this.callScript<TrackResult>({
      action: 'trackOrder',
      code,
      phoneSuffix: phoneSuffix || '',
    });
    if (res && typeof res.ok === 'boolean') {
      return res;
    }
    return super.trackOrder(code, phoneSuffix);
  }
}
