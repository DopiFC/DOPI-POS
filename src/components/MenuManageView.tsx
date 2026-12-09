import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Coffee,
  Layers,
  Minus,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { matchRecipeSuggestion, stripVietnameseAccents } from '../data/recipeSuggestions';
import { dopiBackend } from '../services/backend';
import type {
  ComboComponent,
  Ingredient,
  MenuItem,
  Promotion,
  RecipeIngredient,
  SalesChannel,
  StoreSnapshot,
  ToppingOption,
} from '../types/pos';
import {
  computeChannelMarginPreview,
  computeDraftRecipeCost,
  computeIngredientUnitCost,
  computeRecipeCogs,
  computeToppingCogs,
  formatVnd,
  generateId,
  generateNextCode,
  resolveChannelCommissions,
  resolveStoreToppings,
  suggestPartnerChannelPrice,
  type DraftRecipeLine,
} from '../utils/posMath';

interface MenuManageViewProps {
  snapshot: StoreSnapshot;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
}

const ACCENT_COLORS = ['#0f172a', '#2563eb', '#059669', '#d97706', '#e11d48', '#7c3aed'];
const MENU_UNITS = ['Ly', 'Phần', 'Bịch', 'Set', 'Hộp', 'Chai', 'Ổ', 'Cây'];

type PartnerAppChannel = 'grabfood' | 'shopeefood' | 'befood';

const PARTNER_APPS: Array<{
  id: PartnerAppChannel;
  label: string;
  shortLabel: string;
  badgeClass: string;
}> = [
  { id: 'grabfood', label: 'GrabFood', shortLabel: 'Grab', badgeClass: 'bg-[#ECFDF5] text-[#059669] border-emerald-200' },
  { id: 'shopeefood', label: 'ShopeeFood', shortLabel: 'Shopee', badgeClass: 'bg-orange-50 text-[#EA580C] border-orange-200' },
  { id: 'befood', label: 'BeFood', shortLabel: 'Be', badgeClass: 'bg-[#FFFBEB] text-[#D97706] border-amber-200' },
];

type PartnerPriceInputs = Record<PartnerAppChannel, string>;

const EMPTY_PARTNER_PRICES: PartnerPriceInputs = {
  grabfood: '',
  shopeefood: '',
  befood: '',
};

function toPartnerPriceInputs(channelPrices?: Partial<Record<SalesChannel, number>>): PartnerPriceInputs {
  return {
    grabfood: channelPrices?.grabfood && channelPrices.grabfood > 0 ? String(channelPrices.grabfood) : '',
    shopeefood: channelPrices?.shopeefood && channelPrices.shopeefood > 0 ? String(channelPrices.shopeefood) : '',
    befood: channelPrices?.befood && channelPrices.befood > 0 ? String(channelPrices.befood) : '',
  };
}

function parsePartnerPriceInputs(
  inputs: PartnerPriceInputs
): Partial<Record<SalesChannel, number>> | undefined {
  const result: Partial<Record<SalesChannel, number>> = {};
  for (const app of PARTNER_APPS) {
    const raw = inputs[app.id].trim();
    if (!raw) continue;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      result[app.id] = Math.round(parsed);
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function MenuManageView({ snapshot, onNotify }: MenuManageViewProps) {
  const [subTab, setSubTab] = useState<'items' | 'toppings' | 'combos' | 'promos'>('items');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  // Single Menu Item modal + Smart Auto-Recipe
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Cà phê');
  const [unit, setUnit] = useState('Ly');
  const [price, setPrice] = useState('35000');
  const [originalPrice, setOriginalPrice] = useState('');
  const [description, setDescription] = useState('');
  const [isDrink, setIsDrink] = useState(true);
  const [accentColor, setAccentColor] = useState(ACCENT_COLORS[0]);
  const [draftRecipe, setDraftRecipe] = useState<DraftRecipeLine[]>([]);
  const [pickIngredientId, setPickIngredientId] = useState('');
  const [savingMissingIdx, setSavingMissingIdx] = useState<number | null>(null);
  const [channelPriceInputs, setChannelPriceInputs] = useState<PartnerPriceInputs>(EMPTY_PARTNER_PRICES);

  // Combo modal
  const [comboModalOpen, setComboModalOpen] = useState(false);
  const [editingCombo, setEditingCombo] = useState<MenuItem | null>(null);
  const [comboName, setComboName] = useState('');
  const [comboPrice, setComboPrice] = useState('55000');
  const [comboDesc, setComboDesc] = useState('');
  const [comboComponents, setComboComponents] = useState<ComboComponent[]>([]);
  const [pickItemId, setPickItemId] = useState('');
  const [comboChannelPriceInputs, setComboChannelPriceInputs] = useState<PartnerPriceInputs>(EMPTY_PARTNER_PRICES);

  const channelCommissions = useMemo(
    () => resolveChannelCommissions(snapshot.store.channelCommissions),
    [snapshot.store.channelCommissions]
  );

  // Promotion modal
  const [promoModalOpen, setPromoModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<Promotion | null>(null);
  const [promoCode, setPromoCode] = useState('');
  const [promoName, setPromoName] = useState('');
  const [promoType, setPromoType] = useState<'percent' | 'amount' | 'freeship'>('percent');
  const [promoValue, setPromoValue] = useState('10');
  const [promoMinOrder, setPromoMinOrder] = useState('0');
  const [promoStart, setPromoStart] = useState('');
  const [promoEnd, setPromoEnd] = useState('');
  const [promoExpiresAt, setPromoExpiresAt] = useState('');
  const [promoActive, setPromoActive] = useState(true);

  // Topping modal + Ingredient recipe builder
  const [toppingModalOpen, setToppingModalOpen] = useState(false);
  const [editingTopping, setEditingTopping] = useState<ToppingOption | null>(null);
  const [toppingName, setToppingName] = useState('');
  const [toppingPrice, setToppingPrice] = useState('8000');
  const [toppingNote, setToppingNote] = useState('');
  const [toppingAvailable, setToppingAvailable] = useState(true);
  const [toppingRecipe, setToppingRecipe] = useState<RecipeIngredient[]>([]);
  const [pickToppingIngId, setPickToppingIngId] = useState('');
  const [showQuickIngForm, setShowQuickIngForm] = useState(false);
  const [quickIngName, setQuickIngName] = useState('');
  const [quickIngPurchaseUnit, setQuickIngPurchaseUnit] = useState('kg');
  const [quickIngBaseUnit, setQuickIngBaseUnit] = useState('g');
  const [quickIngConv, setQuickIngConv] = useState('1000');
  const [quickIngPrice, setQuickIngPrice] = useState('65000');
  const [quickIngSaving, setQuickIngSaving] = useState(false);

  const storeToppings = useMemo(
    () => resolveStoreToppings(snapshot.store.toppings),
    [snapshot.store.toppings]
  );

  const ingredientMap = useMemo(
    () => new Map(snapshot.ingredients.map((i) => [i.id, i])),
    [snapshot.ingredients]
  );

  const filteredToppings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return storeToppings.filter((t) => {
      if (!q) return true;
      if (t.name.toLowerCase().includes(q) || (t.note || '').toLowerCase().includes(q)) return true;
      return (t.recipe || []).some((r) => {
        const ing = ingredientMap.get(r.ingredientId);
        return ing ? ing.name.toLowerCase().includes(q) : false;
      });
    });
  }, [storeToppings, search, ingredientMap]);

  const draftToppingCogs = useMemo(
    () =>
      computeToppingCogs(
        { price: Math.max(0, Math.round(Number(toppingPrice) || 0)), recipe: toppingRecipe },
        snapshot.ingredients
      ),
    [toppingPrice, toppingRecipe, snapshot.ingredients]
  );

  const singleItems = useMemo(
    () => snapshot.menuItems.filter((m) => !m.isCombo),
    [snapshot.menuItems]
  );

  const comboItemsList = useMemo(
    () => snapshot.menuItems.filter((m) => Boolean(m.isCombo)),
    [snapshot.menuItems]
  );

  const filteredSingleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return singleItems.filter(
      (m) =>
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.sku || '').toLowerCase().includes(q)
    );
  }, [singleItems, search]);

  const filteredCombos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return comboItemsList.filter(
      (m) => !q || m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q)
    );
  }, [comboItemsList, search]);

  const liveSuggestion = useMemo(() => matchRecipeSuggestion(name), [name]);

  const draftCostSummary = useMemo(
    () => computeDraftRecipeCost(draftRecipe, snapshot.ingredients, Number(price) || 0),
    [draftRecipe, snapshot.ingredients, price]
  );

  function findMatchingWarehouseIngredient(targetName: string): Ingredient | undefined {
    const targetNorm = stripVietnameseAccents(targetName);
    if (!targetNorm) return undefined;
    const exact = snapshot.ingredients.find((i) => stripVietnameseAccents(i.name) === targetNorm);
    if (exact) return exact;
    return snapshot.ingredients.find((i) => {
      const ingNorm = stripVietnameseAccents(i.name);
      return ingNorm.includes(targetNorm) || targetNorm.includes(ingNorm);
    });
  }

  // Single item handlers
  function openCreate() {
    setEditing(null);
    setSku(generateNextCode('SP', snapshot.menuItems.map((m) => m.sku), 3));
    setName('');
    setCategory('Cà phê');
    setUnit('Ly');
    setPrice('35000');
    setOriginalPrice('');
    setDescription('');
    setIsDrink(true);
    setAccentColor(ACCENT_COLORS[0]);
    setDraftRecipe([]);
    setPickIngredientId(snapshot.ingredients[0]?.id || '');
    setChannelPriceInputs(EMPTY_PARTNER_PRICES);
    setModalOpen(true);
  }

  function openEdit(item: MenuItem) {
    setEditing(item);
    setSku(item.sku || generateNextCode('SP', snapshot.menuItems.map((m) => m.sku), 3));
    setName(item.name);
    setCategory(item.category);
    setUnit(item.unit || (item.isDrink ? 'Ly' : 'Phần'));
    setPrice(String(item.price));
    setOriginalPrice(item.originalPrice && item.originalPrice > item.price ? String(item.originalPrice) : '');
    setDescription(item.description);
    setIsDrink(item.isDrink);
    setAccentColor(item.accentColor || ACCENT_COLORS[0]);
    const ingMap = new Map(snapshot.ingredients.map((i) => [i.id, i]));
    const mapped: DraftRecipeLine[] = (item.recipe || []).map((r) => {
      const ing = ingMap.get(r.ingredientId);
      return {
        ingredientId: ing?.id,
        name: ing?.name || 'Nguyên liệu đã xóa',
        quantity: r.quantity,
        baseUnit: ing?.baseUnit || 'g',
        purchaseUnit: ing?.purchaseUnit || 'kg',
        conversionRate: ing?.conversionRate || 1000,
        estimatedImportPrice: ing?.lastImportPrice || 0,
      };
    });
    setDraftRecipe(mapped);
    setPickIngredientId(snapshot.ingredients[0]?.id || '');
    setChannelPriceInputs(toPartnerPriceInputs(item.channelPrices));
    setModalOpen(true);
  }

  function handleAutoMarkupPartnerPrices(target: 'single' | 'combo') {
    const base = Math.max(0, Math.round(Number(target === 'single' ? price : comboPrice) || 0));
    if (base <= 0) {
      onNotify('warning', 'Vui lòng nhập giá bán tại quán trước khi tự động cân giá sàn.');
      return;
    }
    const next: PartnerPriceInputs = {
      grabfood: String(suggestPartnerChannelPrice(base, channelCommissions.grabfood || 0)),
      shopeefood: String(suggestPartnerChannelPrice(base, channelCommissions.shopeefood || 0)),
      befood: String(suggestPartnerChannelPrice(base, channelCommissions.befood || 0)),
    };
    if (target === 'single') {
      setChannelPriceInputs(next);
    } else {
      setComboChannelPriceInputs(next);
    }
    onNotify(
      'success',
      'Đã tự động cân giá bán trên các App đối tác',
      `Đã cộng bù phí sàn để thực thu về quán luôn bằng hoặc cao hơn ${formatVnd(base)}.`
    );
  }

  function handleApplySuggestion() {
    if (!liveSuggestion) return;
    const mapped: DraftRecipeLine[] = liveSuggestion.ingredients.map((s) => {
      const matched = findMatchingWarehouseIngredient(s.name);
      if (matched) {
        return {
          ingredientId: matched.id,
          name: matched.name,
          quantity: s.quantity,
          baseUnit: matched.baseUnit,
          purchaseUnit: matched.purchaseUnit,
          conversionRate: matched.conversionRate,
          estimatedImportPrice: matched.lastImportPrice,
        };
      }
      return {
        ingredientId: undefined,
        name: s.name,
        quantity: s.quantity,
        baseUnit: s.baseUnit,
        purchaseUnit: s.purchaseUnit,
        conversionRate: s.conversionRate,
        estimatedImportPrice: s.estimatedImportPrice,
      };
    });
    setDraftRecipe(mapped);
    if (!editing) {
      setUnit(liveSuggestion.defaultUnit);
      if (!category.trim() || category === 'Cà phê') {
        setCategory(liveSuggestion.category);
      }
    }
    onNotify(
      'success',
      `Đã áp dụng định lượng mẫu "${liveSuggestion.title}"`,
      'Hệ thống tự đối chiếu giá nhập từ kho để tính Cost tức thì.'
    );
  }

  function handleAddIngredientToDraft() {
    if (!pickIngredientId) return;
    const ing = snapshot.ingredients.find((i) => i.id === pickIngredientId);
    if (!ing) return;
    setDraftRecipe((prev) => {
      const idx = prev.findIndex((l) => l.ingredientId === ing.id);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 10 } : l));
      }
      return [
        ...prev,
        {
          ingredientId: ing.id,
          name: ing.name,
          quantity: ing.baseUnit === 'cái' || ing.baseUnit === 'gói' ? 1 : 20,
          baseUnit: ing.baseUnit,
          purchaseUnit: ing.purchaseUnit,
          conversionRate: ing.conversionRate,
          estimatedImportPrice: ing.lastImportPrice,
        },
      ];
    });
  }

  function handleDraftQtyChange(idx: number, nextQty: number) {
    setDraftRecipe((prev) =>
      prev.map((l, i) => (i === idx ? { ...l, quantity: Math.max(0, Number.isFinite(nextQty) ? nextQty : 0) } : l))
    );
  }

  function handleRemoveDraftLine(idx: number) {
    setDraftRecipe((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSaveMissingIngredient(idx: number) {
    const line = draftRecipe[idx];
    if (!line || line.ingredientId) return;
    setSavingMissingIdx(idx);
    try {
      const nextCode = generateNextCode(
        'NL',
        snapshot.ingredients.map((i) => i.code),
        2
      );
      const created = await dopiBackend.saveIngredient(snapshot.store.id, {
        id: '',
        code: nextCode,
        name: line.name,
        purchaseUnit: line.purchaseUnit,
        baseUnit: line.baseUnit,
        conversionRate: line.conversionRate,
        lastImportPrice: line.estimatedImportPrice,
        currentStock: line.conversionRate,
        minThreshold: Math.max(1, Math.round(line.conversionRate * 0.2)),
        history: [],
      });
      setDraftRecipe((prev) =>
        prev.map((l, i) =>
          i === idx
            ? {
                ...l,
                ingredientId: created.id,
                name: created.name,
                baseUnit: created.baseUnit,
                purchaseUnit: created.purchaseUnit,
                conversionRate: created.conversionRate,
                estimatedImportPrice: created.lastImportPrice,
              }
            : l
        )
      );
      onNotify('success', `Đã lưu "${created.name}" (${nextCode}) vào kho`, 'Định lượng món đã liên kết trực tiếp với kho.');
    } catch (err) {
      onNotify('error', 'Không thể lưu nguyên liệu vào kho', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingMissingIdx(null);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      onNotify('warning', 'Vui lòng nhập tên món.');
      return;
    }
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      onNotify('warning', 'Giá bán không hợp lệ.');
      return;
    }
    const parsedOriginal = originalPrice.trim() ? Number(originalPrice) : 0;
    setBusy(true);
    try {
      // Auto-persist any missing suggested ingredients so recipe links 100% to real warehouse IDs
      const finalRecipe: RecipeIngredient[] = [];
      const existingCodes = snapshot.ingredients.map((i) => i.code);

      for (const line of draftRecipe) {
        if (!Number.isFinite(line.quantity) || line.quantity <= 0) continue;
        let ingId = line.ingredientId;
        if (!ingId) {
          const matched = findMatchingWarehouseIngredient(line.name);
          if (matched) {
            ingId = matched.id;
          } else {
            const nextCode = generateNextCode('NL', existingCodes, 2);
            existingCodes.push(nextCode);
            const created = await dopiBackend.saveIngredient(snapshot.store.id, {
              id: '',
              code: nextCode,
              name: line.name,
              purchaseUnit: line.purchaseUnit,
              baseUnit: line.baseUnit,
              conversionRate: line.conversionRate,
              lastImportPrice: line.estimatedImportPrice,
              currentStock: line.conversionRate,
              minThreshold: Math.max(1, Math.round(line.conversionRate * 0.2)),
              history: [],
            });
            ingId = created.id;
          }
        }
        const existingIdx = finalRecipe.findIndex((r) => r.ingredientId === ingId);
        if (existingIdx >= 0) {
          finalRecipe[existingIdx] = {
            ingredientId: ingId,
            quantity: finalRecipe[existingIdx].quantity + line.quantity,
          };
        } else {
          finalRecipe.push({ ingredientId: ingId, quantity: line.quantity });
        }
      }

      await dopiBackend.saveMenuItem(snapshot.store.id, {
        id: editing?.id || '',
        sku: sku.trim() || generateNextCode('SP', snapshot.menuItems.map((m) => m.sku), 3),
        name: name.trim(),
        category: category.trim() || 'Khác',
        unit: unit.trim() || (isDrink ? 'Ly' : 'Phần'),
        price: Math.round(parsedPrice),
        originalPrice:
          Number.isFinite(parsedOriginal) && parsedOriginal > parsedPrice
            ? Math.round(parsedOriginal)
            : undefined,
        channelPrices: parsePartnerPriceInputs(channelPriceInputs),
        description: description.trim(),
        available: editing ? editing.available : true,
        isDrink,
        accentColor,
        recipe: finalRecipe,
        isCombo: false,
      });
      setModalOpen(false);
      onNotify(
        'success',
        editing ? `Đã cập nhật ${name.trim()}` : `Đã thêm món ${name.trim()}`,
        finalRecipe.length > 0
          ? `Đã gắn ${finalRecipe.length} định lượng · Giá vốn ${formatVnd(draftCostSummary.cogs)} (${draftCostSummary.costRatioPercent}%).`
          : undefined
      );
    } catch (err) {
      onNotify('error', 'Không thể lưu món', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  // Combo handlers
  function openCreateCombo() {
    setEditingCombo(null);
    setComboName('');
    setComboPrice('59000');
    setComboDesc('');
    setComboComponents([]);
    setPickItemId(singleItems[0]?.id || '');
    setComboChannelPriceInputs(EMPTY_PARTNER_PRICES);
    setComboModalOpen(true);
  }

  function openEditCombo(combo: MenuItem) {
    setEditingCombo(combo);
    setComboName(combo.name);
    setComboPrice(String(combo.price));
    setComboDesc(combo.description);
    setComboComponents(combo.comboItems ? [...combo.comboItems] : []);
    setPickItemId(singleItems[0]?.id || '');
    setComboChannelPriceInputs(toPartnerPriceInputs(combo.channelPrices));
    setComboModalOpen(true);
  }

  function addComboComponent() {
    if (!pickItemId) return;
    const found = singleItems.find((m) => m.id === pickItemId);
    if (!found) return;
    setComboComponents((prev) => {
      const idx = prev.findIndex((c) => c.menuItemId === found.id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { menuItemId: found.id, menuItemName: found.name, quantity: 1 }];
    });
  }

  function adjustComboQty(menuItemId: string, delta: number) {
    setComboComponents((prev) =>
      prev
        .map((c) => (c.menuItemId === menuItemId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  }

  async function handleSaveCombo(e: FormEvent) {
    e.preventDefault();
    if (!comboName.trim()) {
      onNotify('warning', 'Vui lòng nhập tên gói Combo.');
      return;
    }
    if (comboComponents.length === 0) {
      onNotify('warning', 'Vui lòng chọn ít nhất 1 món thành phần trong Combo.');
      return;
    }
    const parsedPrice = Number(comboPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      onNotify('warning', 'Giá bán Combo không hợp lệ.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.saveMenuItem(snapshot.store.id, {
        id: editingCombo?.id || '',
        name: comboName.trim(),
        category: 'Combo ưu đãi',
        price: Math.round(parsedPrice),
        channelPrices: parsePartnerPriceInputs(comboChannelPriceInputs),
        description:
          comboDesc.trim() ||
          comboComponents.map((c) => `${c.quantity}x ${c.menuItemName}`).join(' + '),
        available: editingCombo ? editingCombo.available : true,
        isDrink: false,
        accentColor: '#ea580c',
        recipe: [],
        isCombo: true,
        comboItems: comboComponents,
      });
      setComboModalOpen(false);
      onNotify(
        'success',
        editingCombo ? `Đã cập nhật ${comboName.trim()}` : `Đã tạo gói ${comboName.trim()}`,
        'Combo đã xuất hiện trên màn hình POS và tự trừ định lượng kho các món thành phần.'
      );
    } finally {
      setBusy(false);
    }
  }

  // Promotion handlers
  function openCreatePromo() {
    setEditingPromo(null);
    setPromoCode('');
    setPromoName('');
    setPromoType('percent');
    setPromoValue('10');
    setPromoMinOrder('0');
    setPromoStart('');
    setPromoEnd('');
    setPromoExpiresAt('');
    setPromoActive(true);
    setPromoModalOpen(true);
  }

  function openEditPromo(p: Promotion) {
    setEditingPromo(p);
    setPromoCode(p.code);
    setPromoName(p.name);
    setPromoType(p.discountType);
    setPromoValue(String(p.discountValue));
    setPromoMinOrder(String(p.minOrderAmount || 0));
    setPromoStart(p.happyHourStart || '');
    setPromoEnd(p.happyHourEnd || '');
    setPromoExpiresAt(p.expiresAt ? new Date(p.expiresAt).toISOString().slice(0, 10) : '');
    setPromoActive(p.active);
    setPromoModalOpen(true);
  }

  async function handleSavePromo(e: FormEvent) {
    e.preventDefault();
    const cleanCode = promoCode.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanCode || !promoName.trim()) {
      onNotify('warning', 'Vui lòng nhập Mã khuyến mãi và Tên chương trình.');
      return;
    }
    const val = promoType === 'freeship' ? 0 : Number(promoValue);
    if (promoType !== 'freeship' && (!Number.isFinite(val) || val <= 0)) {
      onNotify('warning', 'Giá trị giảm phải lớn hơn 0.');
      return;
    }
    const parsedExpiresAt = promoExpiresAt.trim()
      ? new Date(`${promoExpiresAt.trim()}T23:59:59`).getTime()
      : null;

    setBusy(true);
    try {
      await dopiBackend.savePromotion(snapshot.store.id, {
        id: editingPromo?.id || '',
        code: cleanCode,
        name: promoName.trim(),
        discountType: promoType,
        discountValue: Math.round(val),
        minOrderAmount: Math.max(0, Math.round(Number(promoMinOrder) || 0)),
        happyHourStart: promoStart.trim() || undefined,
        happyHourEnd: promoEnd.trim() || undefined,
        expiresAt: parsedExpiresAt && Number.isFinite(parsedExpiresAt) ? parsedExpiresAt : null,
        active: promoActive,
        createdAt: editingPromo?.createdAt || Date.now(),
      });
      setPromoModalOpen(false);
      onNotify('success', editingPromo ? `Đã cập nhật mã ${cleanCode}` : `Đã tạo khuyến mãi ${cleanCode}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleAvailable(item: MenuItem) {
    const next = !item.available;
    await dopiBackend.toggleMenuAvailability(snapshot.store.id, item.id, next);
    onNotify(
      next ? 'success' : 'warning',
      next ? `Đã mở bán lại: ${item.name}` : `Đã báo Tạm hết: ${item.name}`,
      next ? 'Nhân viên Order đã có thể gọi món này.' : 'Món này đã bị khóa tức thì trên máy của nhân viên Order.'
    );
  }

  async function handleTogglePin(item: MenuItem) {
    const next = !item.isPinned;
    try {
      await dopiBackend.toggleMenuPin(snapshot.store.id, item.id, next);
      onNotify(
        next ? 'success' : 'info',
        next ? `Đã ghim "${item.name}" lên ⭐ Món bán chạy` : `Đã bỏ ghim "${item.name}"`
      );
    } catch (err) {
      onNotify(
        'warning',
        'Giới hạn món bán chạy',
        err instanceof Error ? err.message : undefined
      );
    }
  }

  // Topping handlers
  function openCreateTopping() {
    setEditingTopping(null);
    setToppingName('');
    setToppingPrice('8000');
    setToppingNote('');
    setToppingAvailable(true);
    setToppingRecipe([]);
    setPickToppingIngId(snapshot.ingredients[0]?.id || '');
    setShowQuickIngForm(false);
    setQuickIngName('');
    setToppingModalOpen(true);
  }

  function openEditTopping(t: ToppingOption) {
    setEditingTopping(t);
    setToppingName(t.name);
    setToppingPrice(String(t.price));
    setToppingNote(t.note || '');
    setToppingAvailable(t.available);
    setToppingRecipe((t.recipe || []).map((r) => ({ ...r })));
    setPickToppingIngId(snapshot.ingredients[0]?.id || '');
    setShowQuickIngForm(false);
    setQuickIngName('');
    setToppingModalOpen(true);
  }

  function handleAddIngredientToTopping() {
    if (!pickToppingIngId) return;
    const ing = ingredientMap.get(pickToppingIngId);
    if (!ing) return;
    setToppingRecipe((prev) => {
      const idx = prev.findIndex((r) => r.ingredientId === ing.id);
      if (idx >= 0) {
        return prev.map((r, i) => (i === idx ? { ...r, quantity: r.quantity + 10 } : r));
      }
      const defaultQty = ing.baseUnit === 'cái' || ing.baseUnit === 'gói' || ing.baseUnit === 'viên' ? 1 : 30;
      return [...prev, { ingredientId: ing.id, quantity: defaultQty }];
    });
  }

  function handleToppingRecipeQtyChange(ingredientId: string, nextQty: number) {
    setToppingRecipe((prev) =>
      prev.map((r) =>
        r.ingredientId === ingredientId ? { ...r, quantity: Math.max(0, Number.isFinite(nextQty) ? nextQty : 0) } : r
      )
    );
  }

  function handleRemoveToppingRecipeLine(ingredientId: string) {
    setToppingRecipe((prev) => prev.filter((r) => r.ingredientId !== ingredientId));
  }

  async function handleQuickCreateToppingIngredient() {
    if (!quickIngName.trim()) {
      onNotify('warning', 'Vui lòng nhập tên nguyên liệu.');
      return;
    }
    const conv = Math.max(1, Number(quickIngConv) || 1);
    const importPrice = Math.max(0, Math.round(Number(quickIngPrice) || 0));
    setQuickIngSaving(true);
    try {
      const nextCode = generateNextCode(
        'NL',
        snapshot.ingredients.map((i) => i.code),
        2
      );
      const created = await dopiBackend.saveIngredient(snapshot.store.id, {
        id: '',
        code: nextCode,
        name: quickIngName.trim(),
        purchaseUnit: quickIngPurchaseUnit.trim() || 'kg',
        baseUnit: quickIngBaseUnit.trim() || 'g',
        conversionRate: conv,
        lastImportPrice: importPrice,
        currentStock: conv,
        minThreshold: Math.max(1, Math.round(conv * 0.2)),
        history: [],
      });
      setToppingRecipe((prev) => [
        ...prev,
        { ingredientId: created.id, quantity: created.baseUnit === 'cái' ? 1 : 30 },
      ]);
      setPickToppingIngId(created.id);
      setQuickIngName('');
      setShowQuickIngForm(false);
      onNotify(
        'success',
        `Đã thêm "${created.name}" (${nextCode}) vào kho`,
        'Nguyên liệu đã tự động gắn vào định lượng topping này.'
      );
    } catch (err) {
      onNotify('error', 'Không thể tạo nguyên liệu mới', err instanceof Error ? err.message : undefined);
    } finally {
      setQuickIngSaving(false);
    }
  }

  async function handleSaveTopping(e: FormEvent) {
    e.preventDefault();
    if (!toppingName.trim()) {
      onNotify('warning', 'Vui lòng nhập tên Topping.');
      return;
    }
    const parsedPrice = Number(toppingPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      onNotify('warning', 'Giá bán Topping không hợp lệ.');
      return;
    }
    const cleanedRecipe = toppingRecipe.filter((r) => r.ingredientId && r.quantity > 0);
    const nextItem: ToppingOption = {
      id: editingTopping?.id || generateId('top'),
      name: toppingName.trim(),
      price: Math.round(parsedPrice),
      available: toppingAvailable,
      recipe: cleanedRecipe,
      ...(toppingNote.trim() ? { note: toppingNote.trim() } : {}),
    };
    const nextList = editingTopping
      ? storeToppings.map((t) => (t.id === editingTopping.id ? nextItem : t))
      : [...storeToppings, nextItem];

    setBusy(true);
    try {
      await dopiBackend.updateStoreProfile(snapshot.store.id, { toppings: nextList });
      setToppingModalOpen(false);
      onNotify(
        'success',
        editingTopping ? `Đã cập nhật topping ${nextItem.name}` : `Đã thêm topping ${nextItem.name}`,
        cleanedRecipe.length > 0
          ? `Đã liên kết ${cleanedRecipe.length} nguyên liệu kho · Giá vốn ${formatVnd(draftToppingCogs.cogs)} (${draftToppingCogs.costRatioPercent}%).`
          : 'Topping đã đồng bộ ngay lên màn hình POS & máy Order.'
      );
    } catch (err) {
      onNotify('error', 'Không thể lưu Topping', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleToppingAvailable(topping: ToppingOption) {
    const nextAvail = !topping.available;
    const nextList = storeToppings.map((t) =>
      t.id === topping.id ? { ...t, available: nextAvail } : t
    );
    await dopiBackend.updateStoreProfile(snapshot.store.id, { toppings: nextList });
    onNotify(
      nextAvail ? 'success' : 'warning',
      nextAvail ? `Đã mở bán lại topping: ${topping.name}` : `Đã báo tạm hết topping: ${topping.name}`,
      nextAvail
        ? 'Nhân viên đã có thể chọn topping này khi lên đơn.'
        : 'Topping đã tạm ẩn trên màn hình chọn món của nhân viên.'
    );
  }

  async function handleDeleteTopping(topping: ToppingOption) {
    const nextList = storeToppings.filter((t) => t.id !== topping.id);
    await dopiBackend.updateStoreProfile(snapshot.store.id, { toppings: nextList });
    onNotify('info', `Đã xóa topping "${topping.name}"`);
  }

  const singlePriceMap = useMemo(
    () => new Map(singleItems.map((m) => [m.id, m.price])),
    [singleItems]
  );

  const selectedComboRegularPrice = useMemo(
    () => comboComponents.reduce((sum, c) => sum + (singlePriceMap.get(c.menuItemId) || 0) * c.quantity, 0),
    [comboComponents, singlePriceMap]
  );

  return (
    <div className="space-y-4">
      {/* Smooth horizontal scroll Segmented Control Tabs */}
      <div className="overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/70">
          <button
            type="button"
            onClick={() => setSubTab('items')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'items' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Coffee className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Thực đơn món lẻ ({singleItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('toppings')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'toppings' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Topping &amp; Định lượng ({storeToppings.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('combos')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'combos' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Gói Combo ({comboItemsList.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('promos')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'promos' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Khuyến mãi &amp; Giờ vàng ({snapshot.promotions.length})</span>
          </button>
        </div>
      </div>

      {/* Inline Search + Compact Primary Add Button on the SAME row */}
      {subTab !== 'promos' ? (
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              aria-label="Tìm món trong thực đơn"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                subTab === 'toppings'
                  ? 'Tìm tên topping, nguyên liệu...'
                  : subTab === 'combos'
                    ? 'Tìm gói Combo...'
                    : 'Tìm tên món, danh mục...'
              }
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
            />
          </div>
          {subTab === 'items' && (
            <button
              type="button"
              onClick={openCreate}
              className="h-10 px-3.5 sm:px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Thêm món</span>
            </button>
          )}
          {subTab === 'toppings' && (
            <button
              type="button"
              onClick={openCreateTopping}
              className="h-10 px-3.5 sm:px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Thêm Topping</span>
            </button>
          )}
          {subTab === 'combos' && (
            <button
              type="button"
              onClick={openCreateCombo}
              className="h-10 px-3.5 sm:px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Tạo Combo</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-[#64748B] truncate min-w-0">
            Áp dụng 1 chạm tại màn hình thanh toán POS
          </p>
          <button
            type="button"
            onClick={openCreatePromo}
            className="h-10 px-3.5 sm:px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Tạo mã KM</span>
          </button>
        </div>
      )}

      {/* TAB 1: SINGLE MENU ITEMS */}
      {subTab === 'items' && (
        <>
          {filteredSingleItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="text-xs text-[#64748B]">Không có món nào phù hợp.</p>
            </div>
          ) : (
            <>
              {/* Desktop Fintech Table */}
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Tên món</th>
                        <th className="py-3 px-4">Danh mục</th>
                        <th className="py-3 px-4 text-right">Giá bán</th>
                        <th className="py-3 px-4 text-right">Giá vốn &amp; % Cost</th>
                        <th className="py-3 px-4">Trạng thái bán</th>
                        <th className="py-3 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSingleItems.map((item) => {
                        const cogs = computeRecipeCogs(item, snapshot.ingredients, snapshot.menuItems);
                        const highCost = cogs.costRatioPercent > 45;
                        return (
                          <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: item.accentColor || '#2563EB' }}
                                  aria-hidden="true"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    {item.sku && (
                                      <span className="font-mono text-[10px] font-semibold text-slate-400">
                                        {item.sku}
                                      </span>
                                    )}
                                    <p className="font-semibold text-[#0F172A]">{item.name}</p>
                                  </div>
                                  {item.description && (
                                    <p className="text-[11px] text-[#64748B] line-clamp-1">{item.description}</p>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium">
                                {item.category}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                              {item.originalPrice && item.originalPrice > item.price && (
                                <p className="text-[10px] text-slate-400 line-through">
                                  {formatVnd(item.originalPrice)}
                                </p>
                              )}
                              <p className="font-bold text-[#0F172A]">
                                {formatVnd(item.price)}
                                <span className="text-[10px] font-sans font-normal text-slate-400 ml-1">
                                  /{item.unit || (item.isDrink ? 'Ly' : 'Phần')}
                                </span>
                              </p>
                              {item.channelPrices && (
                                <div className="mt-1 flex flex-wrap justify-end gap-1">
                                  {PARTNER_APPS.map((app) => {
                                    const appPrice = item.channelPrices?.[app.id];
                                    if (!appPrice || appPrice <= 0) return null;
                                    return (
                                      <span
                                        key={app.id}
                                        className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold font-mono tabular-nums ${app.badgeClass}`}
                                      >
                                        {app.shortLabel} {formatVnd(appPrice)}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-semibold ${
                                  highCost
                                    ? 'bg-[#FFF1F2] text-[#E11D48]'
                                    : cogs.costRatioPercent > 35
                                      ? 'bg-[#FFFBEB] text-[#D97706]'
                                      : 'bg-[#ECFDF5] text-[#059669]'
                                }`}
                              >
                                {formatVnd(cogs.cogs)} · {cogs.costRatioPercent}%
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={item.available}
                                onClick={() => handleToggleAvailable(item)}
                                className={`inline-flex items-center gap-2 font-semibold ${
                                  item.available ? 'text-[#059669]' : 'text-[#E11D48]'
                                }`}
                              >
                                <span
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                                    item.available ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                                  }`}
                                >
                                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                                </span>
                                <span>{item.available ? 'Còn hàng' : 'Tạm hết'}</span>
                              </button>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleTogglePin(item)}
                                  title={item.isPinned ? 'Bỏ ghim món bán chạy' : 'Ghim lên ⭐ Món bán chạy POS'}
                                  aria-label={`Ghim món ${item.name}`}
                                  className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                                    item.isPinned
                                      ? 'border-amber-300 bg-amber-50 text-amber-500'
                                      : 'border-slate-200 hover:bg-amber-50/70 text-slate-400 hover:text-amber-500'
                                  }`}
                                >
                                  <Star className={`w-3.5 h-3.5 ${item.isPinned ? 'fill-amber-400' : ''}`} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEdit(item)}
                                  aria-label={`Sửa món ${item.name}`}
                                  className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await dopiBackend.deleteMenuItem(snapshot.store.id, item.id);
                                    onNotify('info', `Đã xóa ${item.name} khỏi thực đơn`);
                                  }}
                                  aria-label={`Xóa món ${item.name}`}
                                  className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] hover:border-rose-200 text-slate-500 flex items-center justify-center transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Smart Card List */}
              <div className="md:hidden space-y-2.5">
                {filteredSingleItems.map((item) => {
                  const cogs = computeRecipeCogs(item, snapshot.ingredients, snapshot.menuItems);
                  const highCost = cogs.costRatioPercent > 45;
                  return (
                    <div
                      key={item.id}
                      className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3"
                    >
                      {/* Top row: Bold item name + Category tag + Edit/Delete icons */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: item.accentColor || '#2563EB' }}
                              aria-hidden="true"
                            />
                            <h3 className="text-[15px] font-bold text-[#0F172A] truncate">{item.name}</h3>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[#64748B] text-[10px] font-semibold">
                              {item.category}
                            </span>
                            <span className="text-[11px] text-[#64748B]">
                              {item.isDrink ? 'Đồ uống' : 'Đồ ăn'}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleTogglePin(item)}
                            title={item.isPinned ? 'Bỏ ghim món bán chạy' : 'Ghim lên ⭐ Món bán chạy'}
                            aria-label={`Ghim món ${item.name}`}
                            className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                              item.isPinned
                                ? 'border-amber-300 bg-amber-50 text-amber-500'
                                : 'border-slate-200 text-slate-400 hover:text-amber-500'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${item.isPinned ? 'fill-amber-400' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            aria-label={`Sửa món ${item.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await dopiBackend.deleteMenuItem(snapshot.store.id, item.id);
                              onNotify('info', `Đã xóa ${item.name} khỏi thực đơn`);
                            }}
                            aria-label={`Xóa món ${item.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Bottom row: Bold tabular price + Cost % pill on left | iOS switch on right */}
                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <span className="text-[15px] font-bold font-mono tabular-nums text-[#0F172A]">
                            {formatVnd(item.price)}
                          </span>
                          {item.originalPrice && item.originalPrice > item.price && (
                            <span className="text-[11px] font-mono tabular-nums text-slate-400 line-through">
                              {formatVnd(item.originalPrice)}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums ${
                              highCost
                                ? 'bg-[#FFF1F2] text-[#E11D48]'
                                : cogs.costRatioPercent > 35
                                  ? 'bg-[#FFFBEB] text-[#D97706]'
                                  : 'bg-[#ECFDF5] text-[#059669]'
                            }`}
                          >
                            Vốn {formatVnd(cogs.cogs)} ({cogs.costRatioPercent}%)
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.available}
                          aria-label={item.available ? `Tắt ${item.name}` : `Bật ${item.name}`}
                          onClick={() => handleToggleAvailable(item)}
                          className="inline-flex items-center gap-1.5 shrink-0"
                        >
                          <span
                            className={`text-[11px] font-semibold ${
                              item.available ? 'text-[#059669]' : 'text-[#E11D48]'
                            }`}
                          >
                            {item.available ? 'Còn' : 'Hết'}
                          </span>
                          <span
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                              item.available ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>
                      </div>
                      {item.channelPrices &&
                        PARTNER_APPS.some((app) => (item.channelPrices?.[app.id] || 0) > 0) && (
                          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                            {PARTNER_APPS.map((app) => {
                              const appPrice = item.channelPrices?.[app.id];
                              if (!appPrice || appPrice <= 0) return null;
                              return (
                                <span
                                  key={app.id}
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold tabular-nums ${app.badgeClass}`}
                                >
                                  {app.shortLabel}: {formatVnd(appPrice)}
                                </span>
                              );
                            })}
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {/* TAB 1.5: CUSTOMIZABLE TOPPINGS & RECIPES */}
      {subTab === 'toppings' && (
        <>
          <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl px-4 py-3 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[#0F172A]">
                Kiểm soát nguyên liệu &amp; giá vốn cho từng phần Topping
              </p>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                Gắn định lượng kho (VD: 30g Trân châu, 20ml Kem cheese) để tự động tính giá vốn &amp; trừ tồn kho mỗi khi khách gọi thêm Topping.
              </p>
            </div>
            <span className="text-[11px] font-mono font-semibold text-[#2563EB] shrink-0">
              {storeToppings.filter((t) => t.available).length}/{storeToppings.length} đang mở bán
            </span>
          </div>

          {filteredToppings.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <Sparkles className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#0F172A]">Chưa có Topping nào phù hợp</p>
              <p className="text-xs text-[#64748B]">
                Bấm &ldquo;Thêm Topping&rdquo; để tùy chỉnh danh sách topping riêng cho quán và gắn định lượng nguyên liệu.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Toppings Table */}
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Tên Topping</th>
                        <th className="py-3 px-4">Định lượng nguyên liệu kho</th>
                        <th className="py-3 px-4 text-right">Giá bán thêm</th>
                        <th className="py-3 px-4 text-right">Giá vốn &amp; % Cost</th>
                        <th className="py-3 px-4">Trạng thái</th>
                        <th className="py-3 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredToppings.map((t) => {
                        const cogs = computeToppingCogs(t, snapshot.ingredients);
                        const highCost = cogs.costRatioPercent > 45;
                        return (
                          <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3.5 px-4">
                              <p className="font-semibold text-[#0F172A]">{t.name}</p>
                              {t.note && <p className="text-[11px] text-[#64748B] mt-0.5">{t.note}</p>}
                            </td>
                            <td className="py-3.5 px-4">
                              {t.recipe && t.recipe.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {t.recipe.map((r) => {
                                    const ing = ingredientMap.get(r.ingredientId);
                                    return (
                                      <span
                                        key={r.ingredientId}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium"
                                      >
                                        <span className="font-mono font-semibold text-[#0F172A]">
                                          {r.quantity}
                                          {ing?.baseUnit || ''}
                                        </span>
                                        <span>{ing?.name || 'Nguyên liệu đã xóa'}</span>
                                      </span>
                                    );
                                  })}
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-400 italic">
                                  Chưa gắn định lượng (bấm Sửa để cấu hình)
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-[#0F172A]">
                              +{formatVnd(t.price)}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {t.recipe && t.recipe.length > 0 ? (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-semibold ${
                                    highCost
                                      ? 'bg-[#FFF1F2] text-[#E11D48]'
                                      : cogs.costRatioPercent > 35
                                        ? 'bg-[#FFFBEB] text-[#D97706]'
                                        : 'bg-[#ECFDF5] text-[#059669]'
                                  }`}
                                >
                                  {formatVnd(cogs.cogs)} · {cogs.costRatioPercent}%
                                </span>
                              ) : (
                                <span className="font-mono text-[11px] text-slate-400">0đ</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={t.available}
                                onClick={() => handleToggleToppingAvailable(t)}
                                className={`inline-flex items-center gap-2 font-semibold ${
                                  t.available ? 'text-[#059669]' : 'text-[#E11D48]'
                                }`}
                              >
                                <span
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                                    t.available ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                                  }`}
                                >
                                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                                </span>
                                <span>{t.available ? 'Còn bán' : 'Tạm hết'}</span>
                              </button>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditTopping(t)}
                                  aria-label={`Sửa topping ${t.name}`}
                                  className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTopping(t)}
                                  aria-label={`Xóa topping ${t.name}`}
                                  className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] hover:border-rose-200 text-slate-500 flex items-center justify-center transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Smart Cards */}
              <div className="md:hidden space-y-2.5">
                {filteredToppings.map((t) => {
                  const cogs = computeToppingCogs(t, snapshot.ingredients);
                  const highCost = cogs.costRatioPercent > 45;
                  return (
                    <div
                      key={t.id}
                      className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-[15px] font-bold text-[#0F172A] truncate">{t.name}</h3>
                          {t.recipe && t.recipe.length > 0 ? (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {t.recipe.map((r) => {
                                const ing = ingredientMap.get(r.ingredientId);
                                return (
                                  <span
                                    key={r.ingredientId}
                                    className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-medium text-slate-700"
                                  >
                                    {r.quantity}
                                    {ing?.baseUnit || ''} {ing?.name || 'NL'}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-400 italic mt-1">Chưa gắn định lượng kho</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditTopping(t)}
                            aria-label={`Sửa topping ${t.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTopping(t)}
                            aria-label={`Xóa topping ${t.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[15px] font-bold font-mono tabular-nums text-[#0F172A]">
                            +{formatVnd(t.price)}
                          </span>
                          {t.recipe && t.recipe.length > 0 && (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums ${
                                highCost
                                  ? 'bg-[#FFF1F2] text-[#E11D48]'
                                  : cogs.costRatioPercent > 35
                                    ? 'bg-[#FFFBEB] text-[#D97706]'
                                    : 'bg-[#ECFDF5] text-[#059669]'
                              }`}
                            >
                              Vốn {formatVnd(cogs.cogs)} ({cogs.costRatioPercent}%)
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={t.available}
                          aria-label={t.available ? `Tắt ${t.name}` : `Bật ${t.name}`}
                          onClick={() => handleToggleToppingAvailable(t)}
                          className="inline-flex items-center gap-1.5 shrink-0"
                        >
                          <span className={`text-[11px] font-semibold ${t.available ? 'text-[#059669]' : 'text-[#E11D48]'}`}>
                            {t.available ? 'Còn' : 'Hết'}
                          </span>
                          <span
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                              t.available ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {/* TAB 2: COMBOS */}
      {subTab === 'combos' && (
        <>
          {filteredCombos.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <Layers className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#0F172A]">Chưa có gói Combo ưu đãi nào</p>
              <p className="text-xs text-[#64748B]">
                Gộp nhiều món bán kèm giá ưu đãi để tăng giá trị trung bình mỗi hóa đơn.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Combos Table */}
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Tên gói Combo</th>
                        <th className="py-3 px-4">Món thành phần</th>
                        <th className="py-3 px-4 text-right">Giá bán lẻ</th>
                        <th className="py-3 px-4 text-right">Giá Combo</th>
                        <th className="py-3 px-4 text-right">Giá vốn</th>
                        <th className="py-3 px-4">Trạng thái</th>
                        <th className="py-3 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCombos.map((combo) => {
                        const cogs = computeRecipeCogs(combo, snapshot.ingredients, snapshot.menuItems);
                        const highCost = cogs.costRatioPercent > 45;
                        const regularPrice = (combo.comboItems || []).reduce(
                          (s, c) => s + (singlePriceMap.get(c.menuItemId) || 0) * c.quantity,
                          0
                        );
                        const saving = Math.max(0, regularPrice - combo.price);
                        return (
                          <tr key={combo.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3.5 px-4">
                              <p className="font-semibold text-[#0F172A]">{combo.name}</p>
                              {saving > 0 && (
                                <p className="text-[11px] font-semibold text-[#059669] tabular-nums">
                                  Tiết kiệm {formatVnd(saving)}
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-[#64748B]">
                              {(combo.comboItems || [])
                                .map((c) => `${c.quantity}x ${c.menuItemName}`)
                                .join(' + ') || combo.description}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-400 line-through">
                              {regularPrice > 0 ? formatVnd(regularPrice) : '—'}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#2563EB]">
                              <p>{formatVnd(combo.price)}</p>
                              {combo.channelPrices && (
                                <div className="mt-1 flex flex-wrap justify-end gap-1">
                                  {PARTNER_APPS.map((app) => {
                                    const appPrice = combo.channelPrices?.[app.id];
                                    if (!appPrice || appPrice <= 0) return null;
                                    return (
                                      <span
                                        key={app.id}
                                        className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold font-mono tabular-nums ${app.badgeClass}`}
                                      >
                                        {app.shortLabel} {formatVnd(appPrice)}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-semibold ${
                                  highCost
                                    ? 'bg-[#FFF1F2] text-[#E11D48]'
                                    : 'bg-[#ECFDF5] text-[#059669]'
                                }`}
                              >
                                {formatVnd(cogs.cogs)} · {cogs.costRatioPercent}%
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={combo.available}
                                onClick={() => handleToggleAvailable(combo)}
                                className={`inline-flex items-center gap-2 font-semibold ${
                                  combo.available ? 'text-[#059669]' : 'text-[#E11D48]'
                                }`}
                              >
                                <span
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                                    combo.available ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                                  }`}
                                >
                                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                                </span>
                                <span>{combo.available ? 'Đang bán' : 'Tạm dừng'}</span>
                              </button>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleTogglePin(combo)}
                                  title={combo.isPinned ? 'Bỏ ghim món bán chạy' : 'Ghim lên ⭐ Món bán chạy POS'}
                                  aria-label={`Ghim gói ${combo.name}`}
                                  className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                                    combo.isPinned
                                      ? 'border-amber-300 bg-amber-50 text-amber-500'
                                      : 'border-slate-200 hover:bg-amber-50/70 text-slate-400 hover:text-amber-500'
                                  }`}
                                >
                                  <Star className={`w-3.5 h-3.5 ${combo.isPinned ? 'fill-amber-400' : ''}`} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditCombo(combo)}
                                  aria-label={`Sửa ${combo.name}`}
                                  className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await dopiBackend.deleteMenuItem(snapshot.store.id, combo.id);
                                    onNotify('info', `Đã xóa gói ${combo.name}`);
                                  }}
                                  aria-label={`Xóa ${combo.name}`}
                                  className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Combos Smart Card List */}
              <div className="md:hidden space-y-2.5">
                {filteredCombos.map((combo) => {
                  const cogs = computeRecipeCogs(combo, snapshot.ingredients, snapshot.menuItems);
                  const highCost = cogs.costRatioPercent > 45;
                  const regularPrice = (combo.comboItems || []).reduce(
                    (s, c) => s + (singlePriceMap.get(c.menuItemId) || 0) * c.quantity,
                    0
                  );
                  const saving = Math.max(0, regularPrice - combo.price);
                  return (
                    <div
                      key={combo.id}
                      className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-[15px] font-bold text-[#0F172A] truncate">{combo.name}</h3>
                          <p className="text-xs text-[#64748B] line-clamp-2 mt-0.5">
                            {(combo.comboItems || [])
                              .map((c) => `${c.quantity}x ${c.menuItemName}`)
                              .join(' + ') || combo.description}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleTogglePin(combo)}
                            title={combo.isPinned ? 'Bỏ ghim món bán chạy' : 'Ghim lên ⭐ Món bán chạy'}
                            aria-label={`Ghim gói ${combo.name}`}
                            className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                              combo.isPinned
                                ? 'border-amber-300 bg-amber-50 text-amber-500'
                                : 'border-slate-200 text-slate-400 hover:text-amber-500'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${combo.isPinned ? 'fill-amber-400' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCombo(combo)}
                            aria-label={`Sửa ${combo.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await dopiBackend.deleteMenuItem(snapshot.store.id, combo.id);
                              onNotify('info', `Đã xóa gói ${combo.name}`);
                            }}
                            aria-label={`Xóa ${combo.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <span className="text-[15px] font-bold font-mono tabular-nums text-[#2563EB]">
                            {formatVnd(combo.price)}
                          </span>
                          {saving > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#059669] text-[10px] font-semibold tabular-nums">
                              Tiết kiệm {formatVnd(saving)}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums ${
                              highCost
                                ? 'bg-[#FFF1F2] text-[#E11D48]'
                                : 'bg-slate-100 text-[#64748B]'
                            }`}
                          >
                            Cost {cogs.costRatioPercent}%
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={combo.available}
                          onClick={() => handleToggleAvailable(combo)}
                          className="shrink-0"
                        >
                          <span
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                              combo.available ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {/* TAB 3: PROMOTIONS & HAPPY HOUR */}
      {subTab === 'promos' && (
        <>
          {snapshot.promotions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <Tag className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#0F172A]">Chưa có mã khuyến mãi hay khung giờ vàng</p>
              <p className="text-xs text-[#64748B]">
                Tạo mã giảm % / VNĐ hoặc ưu đãi giờ vàng (VD: 14:00 - 17:00) để áp dụng 1 chạm khi thanh toán.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Promos Table */}
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        <th className="py-3 px-4">Mã &amp; Tên chương trình</th>
                        <th className="py-3 px-4 text-right">Mức giảm</th>
                        <th className="py-3 px-4 text-right">Đơn tối thiểu</th>
                        <th className="py-3 px-4">Khung giờ áp dụng</th>
                        <th className="py-3 px-4">Trạng thái</th>
                        <th className="py-3 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snapshot.promotions.map((p) => {
                        const isExpired = typeof p.expiresAt === 'number' && p.expiresAt > 0 && p.expiresAt < Date.now();
                        const discountLabel =
                          p.discountType === 'freeship'
                            ? 'Freeship'
                            : p.discountType === 'percent'
                              ? `-${p.discountValue}%`
                              : `-${formatVnd(p.discountValue)}`;
                        const expiryText =
                          typeof p.expiresAt === 'number' && p.expiresAt > 0
                            ? `HSD: ${new Date(p.expiresAt).toLocaleDateString('vi-VN')}`
                            : null;
                        return (
                        <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-1.5">
                              <p className="font-mono font-bold text-[#2563EB]">{p.code}</p>
                              {isExpired && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-bold">
                                  Hết hạn
                                </span>
                              )}
                            </div>
                            <p className="font-semibold text-[#0F172A]">{p.name}</p>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-[#0F172A]">
                            {discountLabel}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#64748B]">
                            {p.minOrderAmount > 0 ? formatVnd(p.minOrderAmount) : 'Không giới hạn'}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700">
                            <div>
                              {p.happyHourStart && p.happyHourEnd ? `${p.happyHourStart} - ${p.happyHourEnd}` : 'Cả ngày'}
                            </div>
                            {expiryText && (
                              <div className={`text-[11px] mt-0.5 ${isExpired ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                                {expiryText}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={p.active}
                              onClick={async () => {
                                await dopiBackend.savePromotion(snapshot.store.id, { ...p, active: !p.active });
                                onNotify('info', !p.active ? `Đã bật khuyến mãi ${p.code}` : `Đã tắt khuyến mãi ${p.code}`);
                              }}
                              className={`inline-flex items-center gap-2 font-semibold ${
                                p.active ? 'text-[#059669]' : 'text-[#64748B]'
                              }`}
                            >
                              <span
                                className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                                  p.active ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                                }`}
                              >
                                <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                              </span>
                              <span>{p.active ? 'Đang bật' : 'Đang tắt'}</span>
                            </button>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditPromo(p)}
                                aria-label={`Sửa ${p.code}`}
                                className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await dopiBackend.deletePromotion(snapshot.store.id, p.id);
                                  onNotify('info', `Đã xóa khuyến mãi ${p.code}`);
                                }}
                                aria-label={`Xóa ${p.code}`}
                                className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Promos Smart Card List */}
              <div className="md:hidden space-y-2.5">
                {snapshot.promotions.map((p) => {
                  const isExpired = typeof p.expiresAt === 'number' && p.expiresAt > 0 && p.expiresAt < Date.now();
                  const discountLabel =
                    p.discountType === 'freeship'
                      ? 'Freeship'
                      : p.discountType === 'percent'
                        ? `-${p.discountValue}%`
                        : `-${formatVnd(p.discountValue)}`;
                  return (
                  <div
                    key={p.id}
                    className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#2563EB] font-mono text-xs font-bold">
                            {p.code}
                          </span>
                          <span className="text-xs font-mono font-bold tabular-nums text-[#0F172A]">
                            {discountLabel}
                          </span>
                          {isExpired && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-bold">
                              Hết hạn
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[#0F172A] mt-1 truncate">{p.name}</p>
                        <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                          {p.happyHourStart && p.happyHourEnd ? `${p.happyHourStart} - ${p.happyHourEnd}` : 'Cả ngày'} ·{' '}
                          {p.minOrderAmount > 0 ? `Tối thiểu ${formatVnd(p.minOrderAmount)}` : 'Mọi đơn'}
                          {typeof p.expiresAt === 'number' && p.expiresAt > 0
                            ? ` · HSD ${new Date(p.expiresAt).toLocaleDateString('vi-VN')}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditPromo(p)}
                          aria-label={`Sửa ${p.code}`}
                          className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await dopiBackend.deletePromotion(snapshot.store.id, p.id);
                            onNotify('info', `Đã xóa khuyến mãi ${p.code}`);
                          }}
                          aria-label={`Xóa ${p.code}`}
                          className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-[#FFF1F2] hover:text-[#E11D48] text-slate-500 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                      <span className={`text-xs font-semibold ${p.active ? 'text-[#059669]' : 'text-[#64748B]'}`}>
                        {p.active ? 'Đang áp dụng' : 'Đang tắt'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={p.active}
                        onClick={async () => {
                          await dopiBackend.savePromotion(snapshot.store.id, { ...p, active: !p.active });
                          onNotify('info', !p.active ? `Đã bật khuyến mãi ${p.code}` : `Đã tắt khuyến mãi ${p.code}`);
                        }}
                      >
                        <span
                          className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                            p.active ? 'bg-[#059669] justify-end' : 'bg-slate-300 justify-start'
                          }`}
                        >
                          <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                        </span>
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {/* MODAL 1: SINGLE MENU ITEM + SMART AUTO-RECIPE & LIVE COST BAR */}
      {modalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs">
          <form onSubmit={handleSave} className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-[0_16px_48px_rgba(15,23,42,0.18)] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-[15px] font-bold text-[#0F172A]">
                  {editing ? 'Chỉnh sửa món & Định lượng Cost' : 'Thêm món mới & Tính giá vốn tự động'}
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Bước 1: Thông tin món · Bước 2: Áp dụng định lượng gợi ý để tính Cost &amp; Lãi gộp tức thì
                </p>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Đóng" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Row 1: SKU + Name */}
              <div className="grid grid-cols-12 gap-3">
                <div className="col-span-4 sm:col-span-3">
                  <label htmlFor="menu-sku" className="block text-xs font-semibold text-slate-700 mb-1">
                    Mã món
                  </label>
                  <input
                    id="menu-sku"
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    placeholder="SP001"
                    className="w-full h-10 px-3 text-xs font-mono font-bold uppercase border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                  />
                </div>
                <div className="col-span-8 sm:col-span-9">
                  <label htmlFor="menu-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Tên món (gõ để hiện gợi ý định lượng tự động)
                  </label>
                  <input
                    id="menu-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Cà phê muối, Trà đào cam sả, Bánh tráng trộn..."
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                  />
                </div>
              </div>

              {/* Row 2: Category, Unit, Sell Price, Original Price */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="menu-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                    Danh mục
                  </label>
                  <input
                    id="menu-cat"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Cà phê, Trà sữa..."
                    className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label htmlFor="menu-unit" className="block text-xs font-semibold text-slate-700 mb-1">
                    Đơn vị bán
                  </label>
                  <select
                    id="menu-unit"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                  >
                    {MENU_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="menu-price" className="block text-xs font-semibold text-slate-700 mb-1">
                    Giá bán (VNĐ)
                  </label>
                  <input
                    id="menu-price"
                    type="number"
                    min={0}
                    step={1000}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full h-10 px-3 text-xs font-mono font-bold tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label htmlFor="menu-orig-price" className="block text-xs font-semibold text-slate-700 mb-1">
                    Giá gốc (gạch ngang)
                  </label>
                  <input
                    id="menu-orig-price"
                    type="number"
                    min={0}
                    step={1000}
                    value={originalPrice}
                    onChange={(e) => setOriginalPrice(e.target.value)}
                    placeholder="Tùy chọn"
                    className="w-full h-10 px-3 text-xs font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                  />
                </div>
              </div>

              {/* PARTNER DELIVERY APP PRICING (GrabFood / ShopeeFood / BeFood) */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#0F172A]">
                      Giá bán trên App đối tác (GrabFood, ShopeeFood, BeFood)
                    </h4>
                    <p className="text-[11px] text-[#64748B]">
                      Để trống nếu bán bằng giá tại quán ({formatVnd(Number(price) || 0)}). Bấm tự động cân giá để bù phí sàn.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAutoMarkupPartnerPrices('single')}
                    className="h-8 px-3 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#2563EB] text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tự động cân giá sàn</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {PARTNER_APPS.map((app) => {
                    const feePct = channelCommissions[app.id] || 0;
                    const basePriceNum = Math.max(0, Math.round(Number(price) || 0));
                    const customVal = Number(channelPriceInputs[app.id]);
                    const effectiveAppPrice =
                      channelPriceInputs[app.id].trim() && Number.isFinite(customVal) && customVal > 0
                        ? Math.round(customVal)
                        : basePriceNum;
                    const preview = computeChannelMarginPreview(
                      effectiveAppPrice,
                      feePct,
                      basePriceNum,
                      draftCostSummary.cogs
                    );
                    const isBelowStoreNet = preview.diffVsStorePrice < 0;
                    return (
                      <div key={app.id} className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <label
                            htmlFor={`menu-ch-${app.id}`}
                            className="text-[11px] font-bold text-[#0F172A]"
                          >
                            {app.label}
                          </label>
                          <span className="text-[10px] font-mono tabular-nums text-[#64748B]">
                            Phí {feePct}%
                          </span>
                        </div>
                        <input
                          id={`menu-ch-${app.id}`}
                          type="number"
                          min={0}
                          step={1000}
                          value={channelPriceInputs[app.id]}
                          onChange={(e) =>
                            setChannelPriceInputs((prev) => ({ ...prev, [app.id]: e.target.value }))
                          }
                          placeholder={basePriceNum > 0 ? `Bằng quán (${basePriceNum})` : 'VD: 45000'}
                          className="w-full h-9 px-2.5 text-xs font-mono font-bold tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#2563EB]"
                        />
                        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                          <span className="text-[#64748B]">Thực thu:</span>
                          <span className={`font-bold ${isBelowStoreNet ? 'text-[#E11D48]' : 'text-[#059669]'}`}>
                            {formatVnd(preview.netProceeds)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* SMART AUTO-RECIPE SECTION (STEP 2 RIGHT INSIDE MODAL) */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    <h4 className="text-xs font-bold text-[#0F172A]">
                      Định lượng nguyên liệu &amp; Tính giá vốn (Cost)
                    </h4>
                  </div>
                  <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                    {draftRecipe.length} thành phần
                  </span>
                </div>

                {/* Live Auto-Suggestion Banner */}
                {liveSuggestion && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/75 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-[#0F172A]">
                        Gợi ý định lượng chuẩn cho &ldquo;{liveSuggestion.title}&rdquo;:
                      </p>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {liveSuggestion.ingredients.map((i) => `${i.quantity}${i.baseUnit} ${i.name}`).join(' + ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleApplySuggestion}
                      className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                    >
                      Áp dụng ngay
                    </button>
                  </div>
                )}

                {/* Add ingredient from warehouse */}
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Chọn nguyên liệu từ kho"
                    value={pickIngredientId}
                    onChange={(e) => setPickIngredientId(e.target.value)}
                    className="flex-1 min-w-0 h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                  >
                    {snapshot.ingredients.length === 0 ? (
                      <option value="">Kho chưa có nguyên liệu (dùng gợi ý ở trên hoặc thêm trong Kho)</option>
                    ) : (
                      snapshot.ingredients.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.code ? `${ing.code} · ` : ''}
                          {ing.name} ({Math.round(computeIngredientUnitCost(ing))}đ/{ing.baseUnit})
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    disabled={!pickIngredientId}
                    onClick={handleAddIngredientToDraft}
                    className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-[#0F172A] whitespace-nowrap shrink-0 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Thêm NL</span>
                  </button>
                </div>

                {/* Draft recipe lines */}
                {draftRecipe.length === 0 ? (
                  <p className="text-[11px] text-[#64748B] text-center py-3">
                    Gõ tên món (VD: Cà phê sữa, Trà đào, Bạc xỉu, Bánh tráng trộn...) để nhận định lượng gợi ý hoặc chọn nguyên liệu từ kho.
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                    {draftRecipe.map((line, idx) => {
                      const matchedIng = line.ingredientId
                        ? snapshot.ingredients.find((i) => i.id === line.ingredientId)
                        : undefined;
                      const unitCost = matchedIng
                        ? computeIngredientUnitCost(matchedIng)
                        : line.conversionRate > 0
                          ? line.estimatedImportPrice / line.conversionRate
                          : 0;
                      const lineCost = Math.round(unitCost * line.quantity);
                      const step = line.baseUnit === 'cái' || line.baseUnit === 'gói' ? 1 : 5;
                      return (
                        <div key={`${line.name}-${idx}`} className="px-3 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-[#0F172A] truncate">{line.name}</span>
                              {matchedIng ? (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#059669] text-[10px] font-semibold">
                                  <Check className="w-2.5 h-2.5" aria-hidden="true" />
                                  Trong kho
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={savingMissingIdx === idx}
                                  onClick={() => handleSaveMissingIngredient(idx)}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FFFBEB] border border-amber-200 text-[#D97706] hover:bg-amber-100 text-[10px] font-semibold transition-colors"
                                >
                                  <PackagePlus className="w-2.5 h-2.5" aria-hidden="true" />
                                  <span>{savingMissingIdx === idx ? 'Đang lưu...' : '+ Lưu vào kho'}</span>
                                </button>
                              )}
                            </div>
                            <p className="text-[10px] text-[#64748B] font-mono tabular-nums mt-0.5">
                              {Math.round(unitCost)}đ/{line.baseUnit} · Thành tiền: <strong className="text-[#0F172A]">{formatVnd(lineCost)}</strong>
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Giảm định lượng ${line.name}`}
                              onClick={() => handleDraftQtyChange(idx, Math.max(0, line.quantity - step))}
                              className="w-7 h-7 rounded-md border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-600"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              aria-label={`Số lượng ${line.name}`}
                              value={line.quantity}
                              onChange={(e) => handleDraftQtyChange(idx, Number(e.target.value))}
                              className="w-14 h-7 px-1.5 text-center font-mono text-xs font-bold tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-[#2563EB]"
                            />
                            <span className="text-[11px] text-[#64748B] w-7">{line.baseUnit}</span>
                            <button
                              type="button"
                              aria-label={`Tăng định lượng ${line.name}`}
                              onClick={() => handleDraftQtyChange(idx, line.quantity + step)}
                              className="w-7 h-7 rounded-md border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-600"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Xóa nguyên liệu ${line.name}`}
                              onClick={() => handleRemoveDraftLine(idx)}
                              className="w-7 h-7 rounded-md text-slate-400 hover:text-[#E11D48] hover:bg-[#FFF1F2] flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

              </div>

              {/* Description + Drink toggle + Color */}
              <div>
                <label htmlFor="menu-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                  Mô tả ngắn
                </label>
                <input
                  id="menu-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Mô tả hương vị hoặc thành phần..."
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isDrink}
                    onChange={(e) => setIsDrink(e.target.checked)}
                    className="w-4 h-4 accent-[#0F172A] rounded"
                  />
                  <span>Cho phép chọn Size / Đường / Đá / Topping</span>
                </label>

                <div className="flex items-center gap-1.5">
                  {ACCENT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Chọn màu ${c}`}
                      onClick={() => setAccentColor(c)}
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${
                        accentColor === c ? 'border-[#0F172A] scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
              {/* Pinned Real-time Color-Coded Cost & Gross Profit Bar */}
              <div
                className={`rounded-lg px-3 py-2 border flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs ${
                  draftCostSummary.tier === 'danger'
                    ? 'bg-[#FFF1F2] border-rose-200 text-[#E11D48]'
                    : draftCostSummary.tier === 'warn'
                      ? 'bg-[#FFFBEB] border-amber-200 text-[#D97706]'
                      : 'bg-[#ECFDF5] border-emerald-200 text-[#059669]'
                }`}
              >
                <span className="font-mono tabular-nums font-bold">
                  Cost: {formatVnd(draftCostSummary.cogs)} ({draftCostSummary.costRatioPercent}%)
                </span>
                <span className="font-mono tabular-nums font-bold">
                  Lãi gộp: {draftCostSummary.grossProfit >= 0 ? '+' : ''}
                  {formatVnd(draftCostSummary.grossProfit)}/{unit}
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button type="button" onClick={() => setModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  Hủy
                </button>
                <button type="submit" disabled={busy} className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors">
                  {busy ? 'Đang lưu...' : 'Lưu món & Định lượng'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 2: COMBO */}
      {comboModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <form onSubmit={handleSaveCombo} className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)] max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                {editingCombo ? 'Chỉnh sửa gói Combo' : 'Tạo gói Combo ưu đãi'}
              </h3>
              <button type="button" onClick={() => setComboModalOpen(false)} aria-label="Đóng" className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cmb-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên gói Combo
                </label>
                <input
                  id="cmb-name"
                  type="text"
                  value={comboName}
                  onChange={(e) => setComboName(e.target.value)}
                  placeholder="VD: Combo Sáng Tỉnh Táo"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="cmb-price" className="block text-xs font-semibold text-slate-700 mb-1">
                  Giá ưu đãi Combo (VNĐ)
                </label>
                <input
                  id="cmb-price"
                  type="number"
                  min={0}
                  step={1000}
                  value={comboPrice}
                  onChange={(e) => setComboPrice(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="cmb-pick" className="block text-xs font-semibold text-slate-700 mb-1">
                Chọn các món có trong Combo
              </label>
              <div className="flex gap-2">
                <select
                  id="cmb-pick"
                  value={pickItemId}
                  onChange={(e) => setPickItemId(e.target.value)}
                  className="flex-1 min-w-0 h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                >
                  {singleItems.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({formatVnd(m.price)})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addComboComponent}
                  className="h-10 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  + Thêm vào gói
                </button>
              </div>
            </div>

            {comboComponents.length > 0 && (
              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                {comboComponents.map((c) => (
                  <div key={c.menuItemId} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0F172A] truncate pr-2">{c.menuItemName}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustComboQty(c.menuItemId, -1)}
                        className="w-7 h-7 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center"
                        aria-label="Giảm"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center font-mono font-bold tabular-nums">{c.quantity}</span>
                      <button
                        type="button"
                        onClick={() => adjustComboQty(c.menuItemId, 1)}
                        className="w-7 h-7 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center"
                        aria-label="Tăng"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="px-3.5 py-2.5 bg-[#F8FAFC] flex items-center justify-between text-xs">
                  <span className="text-[#64748B]">Tổng giá bán lẻ các món:</span>
                  <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                    {formatVnd(selectedComboRegularPrice)}
                  </span>
                </div>
              </div>
            )}

            {/* Combo Partner Delivery App Pricing */}
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[#0F172A]">Giá Combo trên App đối tác</h4>
                  <p className="text-[11px] text-[#64748B]">Để trống nếu áp dụng bằng giá tại quán.</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleAutoMarkupPartnerPrices('combo')}
                  className="h-8 px-2.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#2563EB] text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Cân giá sàn</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {PARTNER_APPS.map((app) => {
                  const feePct = channelCommissions[app.id] || 0;
                  const baseComboNum = Math.max(0, Math.round(Number(comboPrice) || 0));
                  const customVal = Number(comboChannelPriceInputs[app.id]);
                  const effectiveAppPrice =
                    comboChannelPriceInputs[app.id].trim() && Number.isFinite(customVal) && customVal > 0
                      ? Math.round(customVal)
                      : baseComboNum;
                  const preview = computeChannelMarginPreview(effectiveAppPrice, feePct, baseComboNum, 0);
                  return (
                    <div key={app.id} className="rounded-lg border border-slate-200 bg-white p-2 space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <label htmlFor={`cmb-ch-${app.id}`} className="font-bold text-[#0F172A]">
                          {app.label}
                        </label>
                        <span className="font-mono text-[#64748B]">-{feePct}%</span>
                      </div>
                      <input
                        id={`cmb-ch-${app.id}`}
                        type="number"
                        min={0}
                        step={1000}
                        value={comboChannelPriceInputs[app.id]}
                        onChange={(e) =>
                          setComboChannelPriceInputs((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                        placeholder={String(baseComboNum || 0)}
                        className="w-full h-8 px-2 text-xs font-mono font-bold tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-[#2563EB]"
                      />
                      <p className="text-[10px] font-mono tabular-nums text-[#64748B]">
                        Thu về:{' '}
                        <strong className={preview.diffVsStorePrice < 0 ? 'text-[#E11D48]' : 'text-[#059669]'}>
                          {formatVnd(preview.netProceeds)}
                        </strong>
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="cmb-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                Mô tả hiển thị (tùy chọn)
              </label>
              <input
                id="cmb-desc"
                type="text"
                value={comboDesc}
                onChange={(e) => setComboDesc(e.target.value)}
                placeholder="VD: 1 Cà phê sữa + 1 Bánh Croissant nóng giòn"
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setComboModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Hủy
              </button>
              <button type="submit" disabled={busy} className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors">
                Lưu Combo
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: PROMOTION / HAPPY HOUR */}
      {promoModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <form onSubmit={handleSavePromo} className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                {editingPromo ? 'Chỉnh sửa Khuyến mãi' : 'Tạo Mã giảm giá / Giờ vàng'}
              </h3>
              <button type="button" onClick={() => setPromoModalOpen(false)} aria-label="Đóng" className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pr-code" className="block text-xs font-semibold text-slate-700 mb-1">
                  Mã áp dụng
                </label>
                <input
                  id="pr-code"
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="VD: GIOVANG"
                  className="w-full h-10 px-3 text-sm font-mono uppercase border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="pr-min" className="block text-xs font-semibold text-slate-700 mb-1">
                  Đơn tối thiểu (VNĐ)
                </label>
                <input
                  id="pr-min"
                  type="number"
                  min={0}
                  step={5000}
                  value={promoMinOrder}
                  onChange={(e) => setPromoMinOrder(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pr-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Tên chương trình
              </label>
              <input
                id="pr-name"
                type="text"
                value={promoName}
                onChange={(e) => setPromoName(e.target.value)}
                placeholder="VD: Giờ vàng buổi chiều giảm 15%"
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pr-type" className="block text-xs font-semibold text-slate-700 mb-1">
                  Hình thức giảm
                </label>
                <select
                  id="pr-type"
                  value={promoType}
                  onChange={(e) => {
                    const nextType = e.target.value as 'percent' | 'amount' | 'freeship';
                    setPromoType(nextType);
                    if (nextType === 'freeship') {
                      setPromoValue('0');
                    } else if (promoValue === '0') {
                      setPromoValue(nextType === 'percent' ? '10' : '10000');
                    }
                  }}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                >
                  <option value="percent">Giảm theo %</option>
                  <option value="amount">Giảm tiền mặt (VNĐ)</option>
                  <option value="freeship">Miễn phí giao hàng (Freeship)</option>
                </select>
              </div>
              <div>
                <label htmlFor="pr-val" className="block text-xs font-semibold text-slate-700 mb-1">
                  {promoType === 'freeship'
                    ? 'Hỗ trợ ship tối đa (0 = Free 100%)'
                    : `Giá trị giảm (${promoType === 'percent' ? '%' : 'VNĐ'})`}
                </label>
                <input
                  id="pr-val"
                  type="number"
                  min={promoType === 'freeship' ? 0 : 1}
                  value={promoType === 'freeship' ? '0' : promoValue}
                  disabled={promoType === 'freeship'}
                  onChange={(e) => setPromoValue(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pr-start" className="block text-xs font-semibold text-slate-700 mb-1">
                  Giờ vàng bắt đầu
                </label>
                <input
                  id="pr-start"
                  type="time"
                  value={promoStart}
                  onChange={(e) => setPromoStart(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="pr-end" className="block text-xs font-semibold text-slate-700 mb-1">
                  Giờ vàng kết thúc
                </label>
                <input
                  id="pr-end"
                  type="time"
                  value={promoEnd}
                  onChange={(e) => setPromoEnd(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pr-expires" className="block text-xs font-semibold text-slate-700 mb-1">
                Ngày hết hạn (để trống nếu không giới hạn)
              </label>
              <input
                id="pr-expires"
                type="date"
                value={promoExpiresAt}
                onChange={(e) => setPromoExpiresAt(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={promoActive}
                onChange={(e) => setPromoActive(e.target.checked)}
                className="w-4 h-4 accent-[#0F172A] rounded"
              />
              <span>Kích hoạt áp dụng nhanh ngay trên POS</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPromoModalOpen(false)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Hủy
              </button>
              <button type="submit" disabled={busy} className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors">
                Lưu khuyến mãi
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 4: ADD / EDIT TOPPING WITH INGREDIENT RECIPE */}
      {toppingModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs">
          <form
            onSubmit={handleSaveTopping}
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-bold text-[#0F172A]">
                  {editingTopping ? 'Chỉnh sửa Topping & Định lượng' : 'Thêm Topping mới'}
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Gắn nguyên liệu từ kho để tự động tính giá vốn và trừ tồn kho khi bán
                </p>
              </div>
              <button
                type="button"
                onClick={() => setToppingModalOpen(false)}
                aria-label="Đóng"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="top-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên Topping
                </label>
                <input
                  id="top-name"
                  type="text"
                  required
                  value={toppingName}
                  onChange={(e) => setToppingName(e.target.value)}
                  placeholder="VD: Trân châu đường đen, Kem cheese..."
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="top-price" className="block text-xs font-semibold text-slate-700 mb-1">
                  Giá bán thêm (VNĐ)
                </label>
                <input
                  id="top-price"
                  type="number"
                  min={0}
                  step={1000}
                  required
                  value={toppingPrice}
                  onChange={(e) => setToppingPrice(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>
            </div>

            {/* Ingredient Recipe Builder for Topping */}
            <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0F172A]">
                  Định lượng nguyên liệu đầu vào (trừ kho tự động)
                </p>
                <button
                  type="button"
                  onClick={() => setShowQuickIngForm((v) => !v)}
                  className="text-[11px] font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
                >
                  <PackagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{showQuickIngForm ? 'Ẩn tạo nhanh NL' : '+ Tạo nguyên liệu mới'}</span>
                </button>
              </div>

              {showQuickIngForm && (
                <div className="p-3 bg-white border border-blue-200 rounded-lg space-y-2.5">
                  <p className="text-[11px] font-semibold text-[#2563EB]">
                    Thêm nhanh nguyên liệu vào Kho &amp; gắn ngay cho Topping này
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div className="col-span-2 sm:col-span-3">
                      <input
                        type="text"
                        value={quickIngName}
                        onChange={(e) => setQuickIngName(e.target.value)}
                        placeholder="Tên nguyên liệu (VD: Hạt trân châu sống)"
                        className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#64748B] mb-0.5">ĐV nhập (kg, hộp...)</label>
                      <input
                        type="text"
                        value={quickIngPurchaseUnit}
                        onChange={(e) => setQuickIngPurchaseUnit(e.target.value)}
                        className="w-full h-8 px-2 text-xs border border-slate-200 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#64748B] mb-0.5">ĐV pha chế (g, ml...)</label>
                      <input
                        type="text"
                        value={quickIngBaseUnit}
                        onChange={(e) => setQuickIngBaseUnit(e.target.value)}
                        className="w-full h-8 px-2 text-xs border border-slate-200 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#64748B] mb-0.5">Quy đổi (1 ĐV nhập = ?)</label>
                      <input
                        type="number"
                        min={1}
                        value={quickIngConv}
                        onChange={(e) => setQuickIngConv(e.target.value)}
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[10px] text-[#64748B] mb-0.5">Giá nhập / 1 ĐV mua (VNĐ)</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={quickIngPrice}
                        onChange={(e) => setQuickIngPrice(e.target.value)}
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        disabled={quickIngSaving}
                        onClick={handleQuickCreateToppingIngredient}
                        className="w-full h-8 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold transition-colors disabled:opacity-60"
                      >
                        {quickIngSaving ? 'Đang lưu...' : 'Lưu & Gắn'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <select
                  aria-label="Chọn nguyên liệu kho cho topping"
                  value={pickToppingIngId}
                  onChange={(e) => setPickToppingIngId(e.target.value)}
                  className="flex-1 min-w-0 h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                >
                  {snapshot.ingredients.length === 0 ? (
                    <option value="">Chưa có nguyên liệu trong kho</option>
                  ) : (
                    snapshot.ingredients.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.code ? `[${ing.code}] ` : ''}
                        {ing.name} ({formatVnd(ing.lastImportPrice)}/{ing.purchaseUnit} · Tồn {ing.currentStock}
                        {ing.baseUnit})
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  onClick={handleAddIngredientToTopping}
                  disabled={!pickToppingIngId}
                  className="h-9 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1 shrink-0 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Gắn NL</span>
                </button>
              </div>

              {toppingRecipe.length === 0 ? (
                <p className="text-[11px] text-[#64748B] text-center py-2">
                  Chưa chọn nguyên liệu định lượng. Chọn nguyên liệu ở trên để tự động trừ kho khi bán.
                </p>
              ) : (
                <div className="space-y-2">
                  {toppingRecipe.map((line) => {
                    const ing = ingredientMap.get(line.ingredientId);
                    const lineCost = ing ? Math.round(computeIngredientUnitCost(ing) * line.quantity) : 0;
                    return (
                      <div
                        key={line.ingredientId}
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-[#0F172A] truncate">
                            {ing?.name || 'Nguyên liệu đã xóa'}
                          </p>
                          <p className="text-[10px] font-mono tabular-nums text-[#64748B]">
                            Giá vốn: <strong className="text-[#0F172A]">{formatVnd(lineCost)}</strong>
                            {ing ? ` · Tồn: ${ing.currentStock} ${ing.baseUnit}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            aria-label={`Định lượng ${ing?.name || ''}`}
                            value={line.quantity}
                            onChange={(e) =>
                              handleToppingRecipeQtyChange(line.ingredientId, Number(e.target.value))
                            }
                            className="w-20 h-8 px-2 text-right font-mono font-bold tabular-nums text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#2563EB]"
                          />
                          <span className="text-[11px] text-[#64748B] w-8">{ing?.baseUnit || 'g'}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveToppingRecipeLine(line.ingredientId)}
                            aria-label={`Bỏ ${ing?.name || 'nguyên liệu'}`}
                            className="p-1 text-slate-400 hover:text-[#E11D48]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Live Costing Bar */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-center">
                <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
                  <p className="text-[10px] text-[#64748B]">Giá vốn / phần</p>
                  <p className="text-xs font-bold font-mono tabular-nums text-[#0F172A]">
                    {formatVnd(draftToppingCogs.cogs)}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
                  <p className="text-[10px] text-[#64748B]">Tỷ lệ Cost</p>
                  <p
                    className={`text-xs font-bold font-mono tabular-nums ${
                      draftToppingCogs.costRatioPercent > 45
                        ? 'text-[#E11D48]'
                        : draftToppingCogs.costRatioPercent > 35
                          ? 'text-[#D97706]'
                          : 'text-[#059669]'
                    }`}
                  >
                    {draftToppingCogs.costRatioPercent}%
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
                  <p className="text-[10px] text-[#64748B]">Lãi gộp</p>
                  <p className="text-xs font-bold font-mono tabular-nums text-[#059669]">
                    {formatVnd(draftToppingCogs.grossProfit)}
                  </p>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="top-note" className="block text-xs font-semibold text-slate-700 mb-1">
                Ghi chú (tùy chọn)
              </label>
              <input
                id="top-note"
                type="text"
                value={toppingNote}
                onChange={(e) => setToppingNote(e.target.value)}
                placeholder="VD: Nấu mới mỗi 4 tiếng, bảo quản mát..."
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={toppingAvailable}
                onChange={(e) => setToppingAvailable(e.target.checked)}
                className="w-4 h-4 accent-[#0F172A] rounded"
              />
              <span>Đang còn bán (hiển thị trên màn hình POS &amp; máy Order)</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setToppingModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors disabled:opacity-60"
              >
                {busy ? 'Đang lưu...' : 'Lưu Topping'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
