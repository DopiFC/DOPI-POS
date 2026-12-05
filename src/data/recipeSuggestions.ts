import type { QuickReply } from '../types/pos';

export interface PopularIngredientTemplate {
  key: string;
  name: string;
  category: string;
  purchaseUnit: string;
  baseUnit: string;
  conversionRate: number;
  defaultImportPrice: number;
  defaultStock: number;
  minThreshold: number;
}

export interface SuggestedRecipeIngredient {
  name: string;
  quantity: number;
  baseUnit: string;
  purchaseUnit: string;
  conversionRate: number;
  estimatedImportPrice: number; // Giá nhập tham khảo theo 1 đơn vị mua (purchaseUnit)
}

export interface RecipeSuggestion {
  id: string;
  title: string;
  defaultUnit: string;
  category: string;
  keywords: string[];
  ingredients: SuggestedRecipeIngredient[];
}

export const POPULAR_FNB_INGREDIENTS: PopularIngredientTemplate[] = [
  { key: 'coffee_powder', name: 'Cà phê bột', category: 'Cà phê & Trà', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 220000, defaultStock: 2000, minThreshold: 500 },
  { key: 'condensed_milk', name: 'Sữa đặc', category: 'Sữa & Kem', purchaseUnit: 'hộp', baseUnit: 'ml', conversionRate: 380, defaultImportPrice: 25000, defaultStock: 1900, minThreshold: 380 },
  { key: 'fresh_milk', name: 'Sữa tươi không đường', category: 'Sữa & Kem', purchaseUnit: 'lít', baseUnit: 'ml', conversionRate: 1000, defaultImportPrice: 36000, defaultStock: 4000, minThreshold: 1000 },
  { key: 'rich_cream', name: 'Kem béo Rich', category: 'Sữa & Kem', purchaseUnit: 'hộp', baseUnit: 'ml', conversionRate: 454, defaultImportPrice: 35000, defaultStock: 908, minThreshold: 250 },
  { key: 'sugar', name: 'Đường cát', category: 'Pha chế', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 26000, defaultStock: 3000, minThreshold: 500 },
  { key: 'black_tea', name: 'Trà đen', category: 'Cà phê & Trà', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 240000, defaultStock: 1000, minThreshold: 250 },
  { key: 'peach_tea', name: 'Trà đào túi lọc', category: 'Cà phê & Trà', purchaseUnit: 'hộp', baseUnit: 'cái', conversionRate: 25, defaultImportPrice: 55000, defaultStock: 50, minThreshold: 10 },
  { key: 'peach_canned', name: 'Đào ngâm', category: 'Trái cây & Syrup', purchaseUnit: 'hộp', baseUnit: 'g', conversionRate: 820, defaultImportPrice: 52000, defaultStock: 1640, minThreshold: 400 },
  { key: 'syrup', name: 'Syrup đường / trái cây', category: 'Trái cây & Syrup', purchaseUnit: 'chai', baseUnit: 'ml', conversionRate: 750, defaultImportPrice: 120000, defaultStock: 1500, minThreshold: 300 },
  { key: 'boba', name: 'Trân châu đen', category: 'Topping', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 55000, defaultStock: 2000, minThreshold: 500 },
  { key: 'matcha', name: 'Bột Matcha', category: 'Cà phê & Trà', purchaseUnit: 'gói', baseUnit: 'g', conversionRate: 500, defaultImportPrice: 380000, defaultStock: 500, minThreshold: 100 },
  { key: 'cocoa', name: 'Bột Cacao', category: 'Cà phê & Trà', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 260000, defaultStock: 1000, minThreshold: 200 },
  { key: 'orange_fresh', name: 'Cam tươi', category: 'Trái cây & Syrup', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 30000, defaultStock: 5000, minThreshold: 1000 },
  { key: 'avocado', name: 'Bơ sáp', category: 'Trái cây & Syrup', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 55000, defaultStock: 3000, minThreshold: 600 },
  { key: 'mango', name: 'Xoài chín', category: 'Trái cây & Syrup', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 35000, defaultStock: 3000, minThreshold: 600 },
  { key: 'kumquat', name: 'Tắc / Chanh tươi', category: 'Trái cây & Syrup', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 28000, defaultStock: 2000, minThreshold: 400 },
  { key: 'ice', name: 'Đá bi', category: 'Bao bì & Đá', purchaseUnit: 'bịch', baseUnit: 'g', conversionRate: 10000, defaultImportPrice: 18000, defaultStock: 20000, minThreshold: 5000 },
  { key: 'plastic_cup', name: 'Ly nhựa + nắp', category: 'Bao bì & Đá', purchaseUnit: 'cây', baseUnit: 'cái', conversionRate: 50, defaultImportPrice: 45000, defaultStock: 250, minThreshold: 50 },
  { key: 'straw', name: 'Ống hút', category: 'Bao bì & Đá', purchaseUnit: 'bịch', baseUnit: 'cái', conversionRate: 200, defaultImportPrice: 20000, defaultStock: 400, minThreshold: 80 },
  { key: 'rice_paper', name: 'Bánh tráng', category: 'Ăn vặt & Đồ ăn', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 48000, defaultStock: 3000, minThreshold: 500 },
  { key: 'shrimp_salt', name: 'Muối tôm', category: 'Ăn vặt & Đồ ăn', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 120000, defaultStock: 1000, minThreshold: 200 },
  { key: 'satay', name: 'Sate tỏi ớt', category: 'Ăn vặt & Đồ ăn', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 95000, defaultStock: 1000, minThreshold: 200 },
  { key: 'egg_butter', name: 'Bơ trứng gà', category: 'Ăn vặt & Đồ ăn', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 110000, defaultStock: 1000, minThreshold: 200 },
  { key: 'banh_mi', name: 'Bánh mì ổ', category: 'Ăn vặt & Đồ ăn', purchaseUnit: 'cái', baseUnit: 'cái', conversionRate: 1, defaultImportPrice: 4000, defaultStock: 30, minThreshold: 10 },
  { key: 'instant_noodle', name: 'Mì gói', category: 'Ăn vặt & Đồ ăn', purchaseUnit: 'thùng', baseUnit: 'gói', conversionRate: 30, defaultImportPrice: 115000, defaultStock: 30, minThreshold: 8 },
  { key: 'sausage', name: 'Xúc xích', category: 'Ăn vặt & Đồ ăn', purchaseUnit: 'bịch', baseUnit: 'cái', conversionRate: 10, defaultImportPrice: 45000, defaultStock: 30, minThreshold: 10 },
  { key: 'fish_ball', name: 'Cá viên chiên', category: 'Ăn vặt & Đồ ăn', purchaseUnit: 'kg', baseUnit: 'g', conversionRate: 1000, defaultImportPrice: 72000, defaultStock: 2000, minThreshold: 500 },
];

const CUP_PACK: SuggestedRecipeIngredient[] = [
  { name: 'Ly nhựa + nắp', quantity: 1, baseUnit: 'cái', purchaseUnit: 'cây', conversionRate: 50, estimatedImportPrice: 45000 },
  { name: 'Ống hút', quantity: 1, baseUnit: 'cái', purchaseUnit: 'bịch', conversionRate: 200, estimatedImportPrice: 20000 },
  { name: 'Đá bi', quantity: 150, baseUnit: 'g', purchaseUnit: 'bịch', conversionRate: 10000, estimatedImportPrice: 18000 },
];

export const RECIPE_SUGGESTIONS: RecipeSuggestion[] = [
  {
    id: 'cf_den',
    title: 'Cà phê đen đá',
    defaultUnit: 'Ly',
    category: 'Cà phê',
    keywords: ['ca phe den', 'cf den', 'cafe den', 'den da', 'coffee den'],
    ingredients: [
      { name: 'Cà phê bột', quantity: 20, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 220000 },
      { name: 'Đường cát', quantity: 15, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 26000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'cf_sua',
    title: 'Cà phê sữa đá',
    defaultUnit: 'Ly',
    category: 'Cà phê',
    keywords: ['ca phe sua', 'cf sua', 'cafe sua', 'nau da', 'sua da'],
    ingredients: [
      { name: 'Cà phê bột', quantity: 20, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 220000 },
      { name: 'Sữa đặc', quantity: 35, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'bac_xiu',
    title: 'Bạc xỉu',
    defaultUnit: 'Ly',
    category: 'Cà phê',
    keywords: ['bac xiu', 'bac siu', 'bạc xỉu'],
    ingredients: [
      { name: 'Cà phê bột', quantity: 14, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 220000 },
      { name: 'Sữa đặc', quantity: 30, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      { name: 'Sữa tươi không đường', quantity: 110, baseUnit: 'ml', purchaseUnit: 'lít', conversionRate: 1000, estimatedImportPrice: 36000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'cf_muoi',
    title: 'Cà phê muối',
    defaultUnit: 'Ly',
    category: 'Cà phê',
    keywords: ['ca phe muoi', 'cf muoi', 'cafe muoi', 'kem muoi'],
    ingredients: [
      { name: 'Cà phê bột', quantity: 20, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 220000 },
      { name: 'Sữa đặc', quantity: 25, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      { name: 'Kem béo Rich', quantity: 40, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 454, estimatedImportPrice: 35000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'cf_trung',
    title: 'Cà phê trứng',
    defaultUnit: 'Ly',
    category: 'Cà phê',
    keywords: ['ca phe trung', 'cf trung', 'cafe trung'],
    ingredients: [
      { name: 'Cà phê bột', quantity: 20, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 220000 },
      { name: 'Sữa đặc', quantity: 25, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      { name: 'Kem béo Rich', quantity: 30, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 454, estimatedImportPrice: 35000 },
      { name: 'Ly nhựa + nắp', quantity: 1, baseUnit: 'cái', purchaseUnit: 'cây', conversionRate: 50, estimatedImportPrice: 45000 },
    ],
  },
  {
    id: 'americano',
    title: 'Americano / Espresso',
    defaultUnit: 'Ly',
    category: 'Cà phê',
    keywords: ['americano', 'espresso', 'cold brew'],
    ingredients: [
      { name: 'Cà phê bột', quantity: 18, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 220000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'latte_cappuccino',
    title: 'Latte / Cappuccino',
    defaultUnit: 'Ly',
    category: 'Cà phê',
    keywords: ['latte', 'cappuccino', 'capuchino', 'mocha'],
    ingredients: [
      { name: 'Cà phê bột', quantity: 18, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 220000 },
      { name: 'Sữa tươi không đường', quantity: 160, baseUnit: 'ml', purchaseUnit: 'lít', conversionRate: 1000, estimatedImportPrice: 36000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'tra_dao',
    title: 'Trà đào cam sả',
    defaultUnit: 'Ly',
    category: 'Trà trái cây',
    keywords: ['tra dao', 'dao cam sa', 'tra dao cam sa'],
    ingredients: [
      { name: 'Trà đào túi lọc', quantity: 1, baseUnit: 'cái', purchaseUnit: 'hộp', conversionRate: 25, estimatedImportPrice: 55000 },
      { name: 'Đào ngâm', quantity: 60, baseUnit: 'g', purchaseUnit: 'hộp', conversionRate: 820, estimatedImportPrice: 52000 },
      { name: 'Syrup đường / trái cây', quantity: 25, baseUnit: 'ml', purchaseUnit: 'chai', conversionRate: 750, estimatedImportPrice: 120000 },
      { name: 'Đường cát', quantity: 15, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 26000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'tra_vai',
    title: 'Trà vải hoa hồng',
    defaultUnit: 'Ly',
    category: 'Trà trái cây',
    keywords: ['tra vai', 'vai thieu', 'tra vai hoa hong'],
    ingredients: [
      { name: 'Trà đen', quantity: 6, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 240000 },
      { name: 'Syrup đường / trái cây', quantity: 35, baseUnit: 'ml', purchaseUnit: 'chai', conversionRate: 750, estimatedImportPrice: 120000 },
      { name: 'Đường cát', quantity: 15, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 26000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'tra_tac',
    title: 'Trà tắc',
    defaultUnit: 'Ly',
    category: 'Trà trái cây',
    keywords: ['tra tac', 'tra quat', 'tac mat ong'],
    ingredients: [
      { name: 'Trà đen', quantity: 6, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 240000 },
      { name: 'Tắc / Chanh tươi', quantity: 40, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 28000 },
      { name: 'Đường cát', quantity: 30, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 26000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'tra_chanh',
    title: 'Trà chanh',
    defaultUnit: 'Ly',
    category: 'Trà trái cây',
    keywords: ['tra chanh', 'chanh giay', 'chanh day'],
    ingredients: [
      { name: 'Trà đen', quantity: 5, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 240000 },
      { name: 'Tắc / Chanh tươi', quantity: 35, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 28000 },
      { name: 'Đường cát', quantity: 25, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 26000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'tra_dau_mang_cau',
    title: 'Trà dâu / Trà mãng cầu / Trà trái cây',
    defaultUnit: 'Ly',
    category: 'Trà trái cây',
    keywords: ['tra dau', 'tra mang cau', 'tra trai cay', 'tra oi', 'tra xoai', 'tra duong'],
    ingredients: [
      { name: 'Trà đen', quantity: 7, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 240000 },
      { name: 'Syrup đường / trái cây', quantity: 35, baseUnit: 'ml', purchaseUnit: 'chai', conversionRate: 750, estimatedImportPrice: 120000 },
      { name: 'Đường cát', quantity: 20, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 26000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'tra_sua_truyen_thong',
    title: 'Trà sữa truyền thống',
    defaultUnit: 'Ly',
    category: 'Trà sữa',
    keywords: ['tra sua truyen thong', 'tra sua', 'hong tra sua', 'tra sua thai', 'tra sua o long'],
    ingredients: [
      { name: 'Trà đen', quantity: 8, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 240000 },
      { name: 'Sữa đặc', quantity: 25, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      { name: 'Kem béo Rich', quantity: 30, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 454, estimatedImportPrice: 35000 },
      { name: 'Trân châu đen', quantity: 50, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 55000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'sua_tuoi_tcdd',
    title: 'Sữa tươi trân châu đường đen',
    defaultUnit: 'Ly',
    category: 'Trà sữa',
    keywords: ['sua tuoi tran chau', 'tran chau duong den', 'sttcdd', 'duong den'],
    ingredients: [
      { name: 'Sữa tươi không đường', quantity: 160, baseUnit: 'ml', purchaseUnit: 'lít', conversionRate: 1000, estimatedImportPrice: 36000 },
      { name: 'Trân châu đen', quantity: 70, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 55000 },
      { name: 'Syrup đường / trái cây', quantity: 25, baseUnit: 'ml', purchaseUnit: 'chai', conversionRate: 750, estimatedImportPrice: 120000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'matcha_latte',
    title: 'Matcha Latte',
    defaultUnit: 'Ly',
    category: 'Trà sữa',
    keywords: ['matcha', 'tra xanh', 'matcha latte', 'matcha da xay'],
    ingredients: [
      { name: 'Bột Matcha', quantity: 5, baseUnit: 'g', purchaseUnit: 'gói', conversionRate: 500, estimatedImportPrice: 380000 },
      { name: 'Sữa tươi không đường', quantity: 150, baseUnit: 'ml', purchaseUnit: 'lít', conversionRate: 1000, estimatedImportPrice: 36000 },
      { name: 'Sữa đặc', quantity: 25, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'cacao_sua',
    title: 'Cacao sữa đá / Milo dầm',
    defaultUnit: 'Ly',
    category: 'Đồ uống',
    keywords: ['cacao', 'ca cao', 'milo', 'socola', 'chocolate'],
    ingredients: [
      { name: 'Bột Cacao', quantity: 15, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 260000 },
      { name: 'Sữa đặc', quantity: 30, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      { name: 'Sữa tươi không đường', quantity: 100, baseUnit: 'ml', purchaseUnit: 'lít', conversionRate: 1000, estimatedImportPrice: 36000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'nuoc_cam',
    title: 'Nước cam ép',
    defaultUnit: 'Ly',
    category: 'Nước ép',
    keywords: ['nuoc cam', 'cam ep', 'cam vat', 'cam tuoi'],
    ingredients: [
      { name: 'Cam tươi', quantity: 350, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 30000 },
      { name: 'Đường cát', quantity: 15, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 26000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'nuoc_chanh',
    title: 'Nước chanh tươi / Đá chanh',
    defaultUnit: 'Ly',
    category: 'Nước ép',
    keywords: ['nuoc chanh', 'da chanh', 'chanh tuoi', 'chanh muoi', 'soda chanh'],
    ingredients: [
      { name: 'Tắc / Chanh tươi', quantity: 50, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 28000 },
      { name: 'Đường cát', quantity: 30, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 26000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'sinh_to_bo',
    title: 'Sinh tố bơ',
    defaultUnit: 'Ly',
    category: 'Sinh tố',
    keywords: ['sinh to bo', 'bo dam', 'bo xay'],
    ingredients: [
      { name: 'Bơ sáp', quantity: 150, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 55000 },
      { name: 'Sữa đặc', quantity: 40, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      { name: 'Sữa tươi không đường', quantity: 60, baseUnit: 'ml', purchaseUnit: 'lít', conversionRate: 1000, estimatedImportPrice: 36000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'sinh_to_xoai',
    title: 'Sinh tố xoài',
    defaultUnit: 'Ly',
    category: 'Sinh tố',
    keywords: ['sinh to xoai', 'xoai xay', 'xoai dam'],
    ingredients: [
      { name: 'Xoài chín', quantity: 160, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 35000 },
      { name: 'Sữa đặc', quantity: 30, baseUnit: 'ml', purchaseUnit: 'hộp', conversionRate: 380, estimatedImportPrice: 25000 },
      { name: 'Sữa tươi không đường', quantity: 50, baseUnit: 'ml', purchaseUnit: 'lít', conversionRate: 1000, estimatedImportPrice: 36000 },
      ...CUP_PACK,
    ],
  },
  {
    id: 'banh_mi',
    title: 'Bánh mì thịt / ốp la / chảo',
    defaultUnit: 'Ổ',
    category: 'Đồ ăn',
    keywords: ['banh mi', 'banh my', 'pate', 'op la'],
    ingredients: [
      { name: 'Bánh mì ổ', quantity: 1, baseUnit: 'cái', purchaseUnit: 'cái', conversionRate: 1, estimatedImportPrice: 4000 },
      { name: 'Xúc xích', quantity: 1, baseUnit: 'cái', purchaseUnit: 'bịch', conversionRate: 10, estimatedImportPrice: 45000 },
      { name: 'Bơ trứng gà', quantity: 20, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 110000 },
    ],
  },
  {
    id: 'mi_tron',
    title: 'Mì trộn thập cẩm / Mì xào',
    defaultUnit: 'Phần',
    category: 'Đồ ăn',
    keywords: ['mi tron', 'my tron', 'mi xao', 'mi cay', 'indomie'],
    ingredients: [
      { name: 'Mì gói', quantity: 1, baseUnit: 'gói', purchaseUnit: 'thùng', conversionRate: 30, estimatedImportPrice: 115000 },
      { name: 'Xúc xích', quantity: 1, baseUnit: 'cái', purchaseUnit: 'bịch', conversionRate: 10, estimatedImportPrice: 45000 },
      { name: 'Cá viên chiên', quantity: 60, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 72000 },
      { name: 'Sate tỏi ớt', quantity: 15, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 95000 },
    ],
  },
  {
    id: 'banh_trang_tron',
    title: 'Bánh tráng trộn',
    defaultUnit: 'Bịch',
    category: 'Ăn vặt',
    keywords: ['banh trang tron', 'banh trang cuon', 'banh trang cham'],
    ingredients: [
      { name: 'Bánh tráng', quantity: 80, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 48000 },
      { name: 'Muối tôm', quantity: 10, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 120000 },
      { name: 'Sate tỏi ớt', quantity: 15, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 95000 },
      { name: 'Tắc / Chanh tươi', quantity: 20, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 28000 },
    ],
  },
  {
    id: 'banh_trang_bo',
    title: 'Bánh tráng bơ',
    defaultUnit: 'Bịch',
    category: 'Ăn vặt',
    keywords: ['banh trang bo', 'banh trang cuon bo'],
    ingredients: [
      { name: 'Bánh tráng', quantity: 80, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 48000 },
      { name: 'Bơ trứng gà', quantity: 35, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 110000 },
      { name: 'Muối tôm', quantity: 10, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 120000 },
    ],
  },
  {
    id: 'banh_trang_toi',
    title: 'Bánh tráng tỏi / sate / xì ke',
    defaultUnit: 'Bịch',
    category: 'Ăn vặt',
    keywords: ['banh trang toi', 'banh trang sate', 'banh trang sa te', 'banh trang xi ke', 'banh trang muoi'],
    ingredients: [
      { name: 'Bánh tráng', quantity: 90, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 48000 },
      { name: 'Muối tôm', quantity: 12, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 120000 },
      { name: 'Sate tỏi ớt', quantity: 20, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 95000 },
    ],
  },
  {
    id: 'xuc_xich_chien',
    title: 'Xúc xích chiên / nướng',
    defaultUnit: 'Cây',
    category: 'Ăn vặt',
    keywords: ['xuc xich', 'lap xuong'],
    ingredients: [
      { name: 'Xúc xích', quantity: 1, baseUnit: 'cái', purchaseUnit: 'bịch', conversionRate: 10, estimatedImportPrice: 45000 },
    ],
  },
  {
    id: 'ca_vien_chien',
    title: 'Cá viên chiên / Xiên bẩn',
    defaultUnit: 'Phần',
    category: 'Ăn vặt',
    keywords: ['ca vien', 'bo vien', 'tom vien', 'xien que', 'xien ban', 'chien thap cam'],
    ingredients: [
      { name: 'Cá viên chiên', quantity: 150, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 72000 },
      { name: 'Sate tỏi ớt', quantity: 10, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 95000 },
    ],
  },
  {
    id: 'khoai_tay_chien',
    title: 'Khoai tây chiên',
    defaultUnit: 'Phần',
    category: 'Ăn vặt',
    keywords: ['khoai tay', 'khoai lac', 'khoai chien'],
    ingredients: [
      { name: 'Khoai tây đông lạnh', quantity: 180, baseUnit: 'g', purchaseUnit: 'kg', conversionRate: 1000, estimatedImportPrice: 75000 },
    ],
  },
];

export const DEFAULT_QUICK_REPLIES: QuickReply[] = [
  {
    id: 'qr_greeting',
    title: 'Chào khách & gửi menu',
    category: 'greeting',
    content:
      'Dạ em chào anh/chị ạ! Quán hôm nay có đầy đủ món mới làm nóng hổi. Anh/chị nhắn em món muốn dùng + SĐT và địa chỉ để em lên đơn giao ngay nhé!',
    createdAt: 1700000000001,
  },
  {
    id: 'qr_shipping',
    title: 'Báo phí ship & thời gian giao',
    category: 'shipping',
    content:
      'Dạ đơn của anh/chị phí ship dự kiến 15.000đ - 25.000đ tùy khu vực, thời gian giao khoảng 25-35 phút ạ. Anh/chị xác nhận giúp em để bếp làm ngay nhé!',
    createdAt: 1700000000002,
  },
  {
    id: 'qr_confirm',
    title: 'Xác nhận lên đơn thành công',
    category: 'confirm',
    content:
      'Dạ em đã xác nhận đơn hàng của anh/chị rồi ạ! Quán đang chuẩn bị món và sẽ gửi ảnh hóa đơn kèm thông tin shipper ngay khi giao đi ạ.',
    createdAt: 1700000000003,
  },
  {
    id: 'qr_review',
    title: 'Cảm ơn & xin đánh giá',
    category: 'review',
    content:
      'Cảm ơn anh/chị đã ủng hộ quán ạ! Nếu món vừa miệng, anh/chị cho quán xin 1 lời nhận xét để lần sau quán phục vụ chu đáo hơn nữa nhé!',
    createdAt: 1700000000004,
  },
];

export function stripVietnameseAccents(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchRecipeSuggestion(itemName: string): RecipeSuggestion | null {
  const normalized = stripVietnameseAccents(itemName);
  if (normalized.length < 2) return null;

  let best: RecipeSuggestion | null = null;
  let bestScore = 0;

  for (const suggestion of RECIPE_SUGGESTIONS) {
    for (const kw of suggestion.keywords) {
      const cleanKw = stripVietnameseAccents(kw);
      if (!cleanKw) continue;
      if (normalized === cleanKw) {
        return suggestion;
      }
      if (normalized.includes(cleanKw)) {
        const score = cleanKw.length * 2 + (normalized.startsWith(cleanKw) ? 5 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = suggestion;
        }
      } else if (cleanKw.includes(normalized) && normalized.length >= 4) {
        const score = normalized.length;
        if (score > bestScore) {
          bestScore = score;
          best = suggestion;
        }
      }
    }
  }

  return best;
}
